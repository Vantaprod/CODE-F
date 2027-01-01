import { getDb, getSetting } from './db';
import type { AccountRow, PositionRow, RiskLimitRow, OrderRow } from './db';
import { evaluateOrder, type RiskDecision } from './risk-engine';
import { fillOrder } from './paper-broker';
import { logAudit } from './audit';
import { getQuote } from '@/lib/adapters/registry';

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

function createBracketExits(params: {
  ocoGroupId: string;
  accountId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  stopLoss?: number;
  takeProfit?: number;
  entryStatus: 'FILLED' | 'OPEN';
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  const exitSide: 'BUY' | 'SELL' = params.side === 'BUY' ? 'SELL' : 'BUY';
  const exitStatus = params.entryStatus === 'FILLED' ? 'OPEN' : 'WAITING_FOR_ENTRY';
  const hasSL = params.stopLoss != null && Number.isFinite(params.stopLoss);
  const hasTP = params.takeProfit != null && Number.isFinite(params.takeProfit);

  if (hasSL) {
    const slId = 'sl-' + params.ocoGroupId;
    db.prepare('INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, trigger_price, status, submitted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(slId, params.accountId, params.symbol, exitSide, 'STOP', params.qty, null, params.stopLoss, exitStatus, now, now);
    try {
      db.prepare('UPDATE orders SET original_type = ?, oco_group_id = ?, oco_role = ? WHERE id = ?')
        .run('STOP', params.ocoGroupId, 'stop_loss', slId);
    } catch (e) { console.warn('[orders] could not set oco fields for SL:', e); }
  }

  if (hasTP) {
    const tpId = 'tp-' + params.ocoGroupId;
    db.prepare('INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, trigger_price, status, submitted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(tpId, params.accountId, params.symbol, exitSide, 'LIMIT', params.qty, params.takeProfit, null, exitStatus, now, now);
    try {
      db.prepare('UPDATE orders SET original_type = ?, oco_group_id = ?, oco_role = ? WHERE id = ?')
        .run('LIMIT', params.ocoGroupId, 'take_profit', tpId);
    } catch (e) { console.warn('[orders] could not set oco fields for TP:', e); }
  }
}

export async function submitOrder(params: {
  clientOrderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: OrderType;
  qty: number;
  limitPrice?: number;
  triggerPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  actor?: string;
}): Promise<SubmitResult> {
  ensureOrdersSchema();
  const db = getDb();
  const actor = params.actor ?? 'local-user';

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow | undefined;
  if (existing) return { ok: false, error: 'Duplicate order id - already processed.', order: existing };

  const now = new Date().toISOString();
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get('paper-1') as AccountRow | undefined;
  if (!account) return { ok: false, error: 'Paper account not found.' };

  const hasSL = params.stopLoss != null && Number.isFinite(params.stopLoss);
  const hasTP = params.takeProfit != null && Number.isFinite(params.takeProfit);
  const hasBracket = hasSL || hasTP;
  const ocoGroupId = hasBracket ? ('oco-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)) : null;

    db.prepare(
    'INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, trigger_price, status, submitted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    params.clientOrderId, account.id, params.symbol, params.side, params.type,
    params.qty, params.limitPrice ?? null, params.triggerPrice ?? null,
    'PENDING', now, now,
  );

  // Best-effort: record the pre-trigger type. If the column does not exist on
  // this DB (migration failed or DB predates the change), the order still
  // succeeds and original_type simply stays NULL.
  try {
    db.prepare('UPDATE orders SET original_type = ? WHERE id = ?').run(params.type, params.clientOrderId);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn('[orders] could not set original_type (column may be missing):', e);
  }
  if (ocoGroupId) {
    try {
      db.prepare('UPDATE orders SET oco_group_id = ?, oco_role = ? WHERE id = ?').run(ocoGroupId, 'entry', params.clientOrderId);
    } catch (e) {
      console.warn('[orders] could not set oco fields on entry:', e);
    }
  }

  logAudit({
    category: 'ORDER', actor, action: 'ORDER_SUBMITTED', target: params.clientOrderId,
    detail: { symbol: params.symbol, side: params.side, type: params.type, qty: params.qty, limitPrice: params.limitPrice, triggerPrice: params.triggerPrice },
    outcome: 'OK',
  });

  const qRes = await getQuote(params.symbol);
  const quote = qRes.ok && qRes.data
    ? { last: qRes.data.last, bid: qRes.data.bid ?? qRes.data.last, ask: qRes.data.ask ?? qRes.data.last }
    : null;

  const positions = db.prepare("SELECT * FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED')").all(account.id) as unknown as PositionRow[];
  const limits = db.prepare('SELECT * FROM risk_limits').all() as unknown as RiskLimitRow[];

  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const todayExecs = db.prepare('SELECT fee FROM executions WHERE executed_at >= ?').all(dayStart.toISOString()) as unknown as Array<{ fee: number }>;
  let dailyPnl = 0;
  for (const e of todayExecs) dailyPnl -= e.fee;

  const mode = getSetting('trading_mode') ?? 'observe';
  const killSwitch = getSetting('kill_switch_state') ?? 'ARMED';

  // Risk eval uses worst-case type mapping: STOP -> MARKET, STOP_LIMIT -> LIMIT
  const evalType: 'MARKET' | 'LIMIT' =
    params.type === 'STOP' ? 'MARKET' : params.type === 'STOP_LIMIT' ? 'LIMIT' : params.type;

  const decision = evaluateOrder({
    mode, killSwitch,
    order: { symbol: params.symbol, side: params.side, type: evalType, qty: params.qty, limitPrice: params.limitPrice },
    quote, account, positions, limits, dailyPnl,
  });

  if (!decision.allow) {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, risk_decision_json = ?, updated_at = ? WHERE id = ?')
      .run('RISK_REJECTED', decision.reason, JSON.stringify(decision), new Date().toISOString(), params.clientOrderId);
    logAudit({
      category: 'RISK', actor, action: 'RISK_REJECTED', target: params.clientOrderId,
      detail: { code: decision.code, reason: decision.reason }, outcome: 'REJECTED',
    });
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
    return { ok: false, error: decision.reason, decision, order: updated };
  }

  db.prepare('UPDATE orders SET status = ?, status_reason = ?, risk_decision_json = ?, updated_at = ? WHERE id = ?')
    .run('RISK_APPROVED', decision.reason, JSON.stringify(decision), new Date().toISOString(), params.clientOrderId);
  logAudit({
    category: 'RISK', actor, action: 'RISK_APPROVED', target: params.clientOrderId,
    detail: { code: decision.code }, outcome: 'OK',
  });

  // STOP / STOP_LIMIT: check trigger condition
  let effectiveType: 'MARKET' | 'LIMIT' = evalType;
  if (params.type === 'STOP' || params.type === 'STOP_LIMIT') {
    const triggerPrice = params.triggerPrice ?? 0;
    const quotePrice = quote?.last ?? 0;
    const isBuy = params.side === 'BUY';
    const triggered = isBuy ? quotePrice >= triggerPrice : quotePrice <= triggerPrice;

    if (!triggered) {
      db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
        .run('OPEN', 'Waiting for trigger at ' + triggerPrice + ' (last=' + quotePrice + ')', new Date().toISOString(), params.clientOrderId);
      logAudit({
        category: 'ORDER', actor, action: 'STOP_PENDING', target: params.clientOrderId,
        detail: { type: params.type, triggerPrice, last: quotePrice }, outcome: 'OK',
      });
      const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
      if (ocoGroupId) {
        try {
          createBracketExits({
            ocoGroupId, accountId: account.id, symbol: params.symbol, side: params.side, qty: params.qty,
            stopLoss: params.stopLoss, takeProfit: params.takeProfit, entryStatus: 'OPEN',
          });
        } catch (e) { console.warn('[orders] bracket exits creation failed (entry OPEN):', e); }
      }
      return { ok: true, order: updated, decision };
    }
    effectiveType = params.type === 'STOP' ? 'MARKET' : 'LIMIT';
    db.prepare('UPDATE orders SET type = ?, updated_at = ? WHERE id = ?')
      .run(effectiveType, new Date().toISOString(), params.clientOrderId);
  }

  const fill = fillOrder({
    orderId: params.clientOrderId, accountId: account.id, symbol: params.symbol,
    side: params.side, type: effectiveType, qty: params.qty, limitPrice: params.limitPrice, quote: quote!,
  });

  if (!fill.ok) {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
      .run('REJECTED', fill.reason ?? 'Broker rejection', new Date().toISOString(), params.clientOrderId);
    logAudit({
      category: 'ORDER', actor, action: 'BROKER_REJECTED', target: params.clientOrderId,
      detail: { reason: fill.reason }, outcome: 'REJECTED',
    });
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
    return { ok: false, error: fill.reason ?? 'Broker rejection', decision, order: updated };
  }

  logAudit({
    category: 'ORDER', actor,
    action: fill.newOrderStatus === 'OPEN' ? 'ORDER_OPEN' : 'ORDER_FILLED',
    target: params.clientOrderId,
    detail: { executionId: fill.executionId, price: fill.fillPrice, qty: fill.fillQty, fee: fill.fee },
    outcome: 'OK',
  });

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
  if (ocoGroupId && (updated.status === 'FILLED' || updated.status === 'OPEN')) {
    try {
      createBracketExits({
        ocoGroupId, accountId: account.id, symbol: params.symbol, side: params.side, qty: params.qty,
        stopLoss: params.stopLoss, takeProfit: params.takeProfit,
        entryStatus: updated.status === 'FILLED' ? 'FILLED' : 'OPEN',
      });
    } catch (e) { console.warn('[orders] bracket exits creation failed:', e); }
  }
  return {
    ok: true, order: updated, decision,
    fill: fill.executionId ? { executionId: fill.executionId, price: fill.fillPrice!, qty: fill.fillQty!, fee: fill.fee! } : undefined,
  };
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