import { getDb } from './db';
import type { OrderRow } from './db';
import { type RiskDecision } from './risk-engine';
import { fillOrder } from './paper-broker';
import { logAudit } from './audit';
import { getQuote } from '@/lib/adapters/registry';
import { createBracketExits } from './brokers/bracket';

export type OrderType = 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';

export type SubmitResult =
  | { ok: true; order: OrderRow; decision: RiskDecision; fill?: { executionId: string; price: number; qty: number; fee: number } }
  | { ok: false; error: string; decision?: RiskDecision; order?: OrderRow };

export function ensureOrdersSchema(): void {
  try {
    const db = getDb();
    const cols = db.prepare('PRAGMA table_info(orders)').all() as Array<{ name: string }>;
    const hasTrigger = cols.some((c) => c.name === 'trigger_price');
    if (!hasTrigger) {
      db.exec('ALTER TABLE orders ADD COLUMN trigger_price REAL');
    }
    const hasOriginal = cols.some((c) => c.name === 'original_type');
    if (!hasOriginal) {
      db.exec('ALTER TABLE orders ADD COLUMN original_type TEXT');
    }
    const hasOcoGroup = cols.some((c) => c.name === 'oco_group_id');
    if (!hasOcoGroup) {
      db.exec('ALTER TABLE orders ADD COLUMN oco_group_id TEXT');
    }
    const hasOcoRole = cols.some((c) => c.name === 'oco_role');
    if (!hasOcoRole) {
      db.exec('ALTER TABLE orders ADD COLUMN oco_role TEXT');
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[orders] ensureOrdersSchema error:', e);
  }
}


export async function submitOrder(params: {
  clientOrderId: string; accountId?: string; symbol: string;
  side: 'BUY' | 'SELL'; type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
  qty: number; limitPrice?: number; triggerPrice?: number;
  stopLoss?: number; takeProfit?: number; strategyId?: string;
  source?: 'manual' | 'strategy' | 'ai' | 'mcp' | 'scanner'; actor?: string;
}): Promise<SubmitResult> {
  const { submitBrokerOrder } = await import('./execution-gateway');
  return submitBrokerOrder(params);
}

let scanning = false;

export async function scanPendingOrders(): Promise<{
  scanned: number; triggered: number; filled: number; rejected: number; promoted: number; cancelled: number; errors: string[];
}> {
  const result = { scanned: 0, triggered: 0, filled: 0, rejected: 0, promoted: 0, cancelled: 0, errors: [] as string[] };
  if (scanning) { result.errors.push('scan in progress'); return result; }
  scanning = true;
  try {
    ensureOrdersSchema();
    const db = getDb();
    const now = new Date().toISOString();

    const pending = db.prepare(
      "SELECT * FROM orders WHERE status = 'OPEN' AND (type IN ('STOP','STOP_LIMIT') OR type = 'LIMIT')"
    ).all() as Array<OrderRow & { trigger_price?: number | null; oco_group_id?: string | null; oco_role?: string | null }>;

    for (const order of pending) {
      result.scanned++;
      try {
        const qRes = await getQuote(order.symbol);
        if (!qRes.ok || !qRes.data) { result.errors.push(order.id + ': no quote'); continue; }
        const q = qRes.data;
        const last = q.last;
        const isBuy = order.side === 'BUY';

        let shouldFill = false;
        let newType: 'MARKET' | 'LIMIT' = 'LIMIT';

        if (order.type === 'STOP' || order.type === 'STOP_LIMIT') {
          const triggerPrice = Number(order.trigger_price ?? 0);
          if (triggerPrice <= 0) continue;
          const triggered = isBuy ? last >= triggerPrice : last <= triggerPrice;
          if (!triggered) continue;
          newType = order.type === 'STOP' ? 'MARKET' : 'LIMIT';
          shouldFill = true;
        } else if (order.type === 'LIMIT') {
          const limit = Number(order.limit_price ?? 0);
          if (limit <= 0) continue;
          const crossed = isBuy ? (q.ask ?? last) <= limit : (q.bid ?? last) >= limit;
          if (!crossed) continue;
          newType = 'LIMIT';
          shouldFill = true;
        }

        if (!shouldFill) continue;
        result.triggered++;

        db.prepare('UPDATE orders SET type = ?, status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
          .run(newType, 'RISK_APPROVED', 'Filling via scanner at ' + last, now, order.id);

        const fill = fillOrder({
          orderId: order.id, accountId: order.account_id, symbol: order.symbol,
          side: order.side as 'BUY' | 'SELL', type: newType, qty: order.qty,
          limitPrice: order.limit_price ?? undefined,
          quote: { last: q.last, bid: q.bid ?? q.last, ask: q.ask ?? q.last },
        });

        if (fill.ok && fill.newOrderStatus === 'FILLED') {
          result.filled++;
          logAudit({
            category: 'ORDER', actor: 'scanner', action: 'SCANNER_FILLED', target: order.id,
            detail: { type: newType, fillPrice: fill.fillPrice, qty: fill.fillQty, oco_role: order.oco_role },
            outcome: 'OK',
          });
          if (order.oco_group_id && order.oco_role && order.oco_role !== 'entry') {
            const reason = 'OCO sibling filled (' + order.oco_role + ')';
            const cancelled = db.prepare(
              "UPDATE orders SET status = 'CANCELLED', status_reason = ?, updated_at = ? WHERE oco_group_id = ? AND id != ? AND status IN ('OPEN', 'WAITING_FOR_ENTRY')"
            ).run(reason, now, order.oco_group_id, order.id);
            if (cancelled.changes > 0) {
              result.cancelled += Number(cancelled.changes);
              logAudit({
                category: 'ORDER', actor: 'scanner', action: 'OCO_SIBLING_CANCELLED', target: order.oco_group_id,
                detail: { filledOrderId: order.id, filledRole: order.oco_role, cancelledCount: cancelled.changes },
                outcome: 'OK',
              });
            }
          }
          if (order.oco_group_id && order.oco_role === 'entry') {
            const promoted = db.prepare(
              "UPDATE orders SET status = 'OPEN', updated_at = ? WHERE oco_group_id = ? AND status = 'WAITING_FOR_ENTRY'"
            ).run(now, order.oco_group_id);
            if (promoted.changes > 0) {
              result.promoted += Number(promoted.changes);
              logAudit({
                category: 'ORDER', actor: 'scanner', action: 'OCO_EXITS_ACTIVATED', target: order.oco_group_id,
                detail: { entryOrderId: order.id, promotedCount: promoted.changes },
                outcome: 'OK',
              });
            }
          }
        } else if (fill.ok && fill.newOrderStatus === 'OPEN') {
          db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
            .run('OPEN', 'Crossed trigger but limit not filled', now, order.id);
        } else {
          result.rejected++;
          result.errors.push(order.id + ': ' + (fill.reason ?? 'rejected'));
        }
      } catch (e) {
        result.errors.push(order.id + ': ' + String(e));
      }
    }
    return result;
  } finally {
    scanning = false;
  }
}