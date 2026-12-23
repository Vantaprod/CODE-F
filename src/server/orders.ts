import { getDb, getSetting } from './db';
import type { AccountRow, PositionRow, RiskLimitRow, OrderRow } from './db';
import { evaluateOrder, type RiskDecision } from './risk-engine';
import { fillOrder } from './paper-broker';
import { logAudit } from './audit';
import { getQuote } from '@/lib/adapters/registry';

export type SubmitResult =
  | { ok: true; order: OrderRow; decision: RiskDecision; fill?: { executionId: string; price: number; qty: number; fee: number } }
  | { ok: false; error: string; decision?: RiskDecision; order?: OrderRow };

export async function submitOrder(params: {
  clientOrderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT';
  qty: number;
  limitPrice?: number;
  actor?: string;
}): Promise<SubmitResult> {
  const db = getDb();
  const actor = params.actor ?? 'local-user';

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow | undefined;
  if (existing) return { ok: false, error: 'Duplicate order id — already processed.', order: existing };

  const now = new Date().toISOString();
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get('paper-1') as AccountRow | undefined;
  if (!account) return { ok: false, error: 'Paper account not found.' };

  db.prepare(`
    INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, status, submitted_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
  `).run(params.clientOrderId, account.id, params.symbol, params.side, params.type, params.qty, params.limitPrice ?? null, now, now);

  logAudit({ category: 'ORDER', actor, action: 'ORDER_SUBMITTED', target: params.clientOrderId,
    detail: { symbol: params.symbol, side: params.side, type: params.type, qty: params.qty, limitPrice: params.limitPrice }, outcome: 'OK' });

  const qRes = await getQuote(params.symbol);
  const quote = qRes.ok && qRes.data
    ? { last: qRes.data.last, bid: qRes.data.bid ?? qRes.data.last, ask: qRes.data.ask ?? qRes.data.last }
    : null;

  const positions = db.prepare('SELECT * FROM positions WHERE account_id = ?').all(account.id) as unknown as PositionRow[];
  const limits = db.prepare('SELECT * FROM risk_limits').all() as unknown as RiskLimitRow[];

  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const todayExecs = db.prepare('SELECT fee FROM executions WHERE executed_at >= ?').all(dayStart.toISOString()) as unknown as Array<{ fee: number }>;
  let dailyPnl = 0;
  for (const e of todayExecs) dailyPnl -= e.fee;

  const mode = getSetting('trading_mode') ?? 'observe';
  const killSwitch = getSetting('kill_switch_state') ?? 'ARMED';

  const decision = evaluateOrder({
    mode,
    killSwitch,
    order: { symbol: params.symbol, side: params.side, type: params.type, qty: params.qty, limitPrice: params.limitPrice },
    quote, account, positions, limits, dailyPnl,
  });

  if (!decision.allow) {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, risk_decision_json = ?, updated_at = ? WHERE id = ?')
      .run('RISK_REJECTED', decision.reason, JSON.stringify(decision), new Date().toISOString(), params.clientOrderId);
    logAudit({ category: 'RISK', actor, action: 'RISK_REJECTED', target: params.clientOrderId,
      detail: { code: decision.code, reason: decision.reason }, outcome: 'REJECTED' });
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
    return { ok: false, error: decision.reason, decision, order: updated };
  }

  db.prepare('UPDATE orders SET status = ?, status_reason = ?, risk_decision_json = ?, updated_at = ? WHERE id = ?')
    .run('RISK_APPROVED', decision.reason, JSON.stringify(decision), new Date().toISOString(), params.clientOrderId);
  logAudit({ category: 'RISK', actor, action: 'RISK_APPROVED', target: params.clientOrderId,
    detail: { code: decision.code }, outcome: 'OK' });

  const fill = fillOrder({
    orderId: params.clientOrderId, accountId: account.id, symbol: params.symbol,
    side: params.side, type: params.type, qty: params.qty, limitPrice: params.limitPrice, quote: quote!,
  });

  if (!fill.ok) {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
      .run('REJECTED', fill.reason ?? 'Broker rejection', new Date().toISOString(), params.clientOrderId);
    logAudit({ category: 'ORDER', actor, action: 'BROKER_REJECTED', target: params.clientOrderId,
      detail: { reason: fill.reason }, outcome: 'REJECTED' });
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
    return { ok: false, error: fill.reason ?? 'Broker rejection', decision, order: updated };
  }

  logAudit({ category: 'ORDER', actor,
    action: fill.newOrderStatus === 'OPEN' ? 'ORDER_OPEN' : 'ORDER_FILLED',
    target: params.clientOrderId,
    detail: { executionId: fill.executionId, price: fill.fillPrice, qty: fill.fillQty, fee: fill.fee },
    outcome: 'OK' });

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
  return {
    ok: true, order: updated, decision,
    fill: fill.executionId ? { executionId: fill.executionId, price: fill.fillPrice!, qty: fill.fillQty!, fee: fill.fee! } : undefined,
  };
}