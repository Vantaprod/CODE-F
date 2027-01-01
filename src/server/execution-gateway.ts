import crypto from 'node:crypto';
import { getDb, getSetting } from './db';
import { evaluateOrder, type RiskDecision } from './risk-engine';
import { logAudit } from './audit';
import { getConnector } from './brokers/registry';
import { createGatewayContext } from './brokers/gateway-context';
import { createBracketExits } from './brokers/bracket';
import type { PlaceOrderInput } from './brokers/types';
import type { AccountRow, PositionRow, RiskLimitRow, OrderRow } from './db';
import { ensureOrdersSchema } from './orders';

export type SubmitResult =
  | { ok: true; order: OrderRow; decision: RiskDecision; fill?: { executionId: string; price: number; qty: number; fee: number } }
  | { ok: false; error: string; decision?: RiskDecision; order?: OrderRow };

export async function submitBrokerOrder(params: {
  clientOrderId: string; accountId?: string; symbol: string;
  side: 'BUY' | 'SELL'; type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
  qty: number; limitPrice?: number; triggerPrice?: number;
  stopLoss?: number; takeProfit?: number; strategyId?: string;
  source?: 'manual' | 'strategy' | 'ai' | 'mcp' | 'scanner'; actor?: string;
}): Promise<SubmitResult> {
  ensureOrdersSchema();
  const db = getDb();
  const accountId = params.accountId ?? 'paper-1';
  const actor = params.actor ?? 'local-user';
  const source = params.source ?? 'manual';

  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow | undefined;
  if (existing) return { ok: false, error: 'Duplicate order id - already processed.', order: existing };

  const now = new Date().toISOString();
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId) as AccountRow | undefined;
  if (!account) return { ok: false, error: 'Account not found: ' + accountId };

  const connector = getConnector(accountId);

  const hasSL = params.stopLoss != null && Number.isFinite(params.stopLoss);
  const hasTP = params.takeProfit != null && Number.isFinite(params.takeProfit);
  const hasBracket = hasSL || hasTP;
  const ocoGroupId = hasBracket ? ('oco-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)) : null;

  db.prepare('INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, trigger_price, status, submitted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(params.clientOrderId, account.id, params.symbol, params.side, params.type, params.qty, params.limitPrice ?? null, params.triggerPrice ?? null, 'PENDING', now, now);

  logAudit({
    category: 'ORDER', actor, action: 'ORDER_SUBMITTED', target: params.clientOrderId,
    detail: { symbol: params.symbol, side: params.side, type: params.type, qty: params.qty, limitPrice: params.limitPrice, triggerPrice: params.triggerPrice, stopLoss: params.stopLoss, takeProfit: params.takeProfit, source },
    outcome: 'OK',
  });

  const quote = await connector.getQuote(accountId, params.symbol);
  if (!quote) {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?').run('REJECTED', 'Quote unavailable', now, params.clientOrderId);
    return { ok: false, error: 'Quote unavailable for ' + params.symbol };
  }

  const positions = db.prepare("SELECT * FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED')").all(account.id) as unknown as PositionRow[];
  const limits = db.prepare('SELECT * FROM risk_limits').all() as unknown as RiskLimitRow[];

  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const todayExecs = db.prepare('SELECT fee FROM executions WHERE executed_at >= ?').all(dayStart.toISOString()) as unknown as Array<{ fee: number }>;
  let dailyPnl = 0;
  for (const e of todayExecs) dailyPnl -= e.fee;

  const mode = getSetting('trading_mode') ?? 'observe';
  const killSwitch = getSetting('kill_switch_state') ?? 'ARMED';

  const evalType: 'MARKET' | 'LIMIT' = params.type === 'STOP' ? 'MARKET' : params.type === 'STOP_LIMIT' ? 'LIMIT' : params.type;

  const decision = evaluateOrder({
    mode, killSwitch,
    order: { symbol: params.symbol, side: params.side, type: evalType, qty: params.qty, limitPrice: params.limitPrice },
    quote, account, positions, limits, dailyPnl,
  });

  const decisionId = 'gwd-' + crypto.randomBytes(8).toString('hex');
  db.prepare('INSERT INTO gateway_decisions (id, created_at, client_order_id, account_id, actor, source, allow, code, reason, checks_json, consumed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
    .run(decisionId, now, params.clientOrderId, accountId, actor, source, decision.allow ? 1 : 0, decision.code, decision.reason, JSON.stringify(decision));

  if (!decision.allow) {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, risk_decision_json = ?, updated_at = ? WHERE id = ?')
      .run('RISK_REJECTED', decision.reason, JSON.stringify(decision), now, params.clientOrderId);
    logAudit({ category: 'RISK', actor, action: 'RISK_REJECTED', target: params.clientOrderId, detail: { code: decision.code, reason: decision.reason }, outcome: 'REJECTED' });
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
    return { ok: false, error: decision.reason, decision, order: updated };
  }

  db.prepare('UPDATE orders SET status = ?, status_reason = ?, risk_decision_json = ?, updated_at = ? WHERE id = ?')
    .run('RISK_APPROVED', decision.reason, JSON.stringify(decision), now, params.clientOrderId);
  logAudit({ category: 'RISK', actor, action: 'RISK_APPROVED', target: params.clientOrderId, detail: { code: decision.code }, outcome: 'OK' });

  try { db.prepare('UPDATE orders SET original_type = ? WHERE id = ?').run(params.type, params.clientOrderId); } catch {}
  if (ocoGroupId) {
    try { db.prepare('UPDATE orders SET oco_group_id = ?, oco_role = ? WHERE id = ?').run(ocoGroupId, 'entry', params.clientOrderId); } catch {}
  }

  let effectiveType: 'MARKET' | 'LIMIT' = evalType;
  if (params.type === 'STOP' || params.type === 'STOP_LIMIT') {
    const triggerPrice = params.triggerPrice ?? 0;
    const quotePrice = quote.last;
    const isBuy = params.side === 'BUY';
    const triggered = isBuy ? quotePrice >= triggerPrice : quotePrice <= triggerPrice;
    if (!triggered) {
      db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
        .run('OPEN', 'Waiting for trigger at ' + triggerPrice + ' (last=' + quotePrice + ')', now, params.clientOrderId);
      logAudit({ category: 'ORDER', actor, action: 'STOP_PENDING', target: params.clientOrderId, detail: { type: params.type, triggerPrice, last: quotePrice }, outcome: 'OK' });
      if (ocoGroupId) {
        try { createBracketExits({ ocoGroupId, accountId: account.id, symbol: params.symbol, side: params.side, qty: params.qty, stopLoss: params.stopLoss, takeProfit: params.takeProfit, entryStatus: 'OPEN' }); } catch {}
      }
      const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
      return { ok: true, order: updated, decision };
    }
    effectiveType = params.type === 'STOP' ? 'MARKET' : 'LIMIT';
    db.prepare('UPDATE orders SET type = ?, updated_at = ? WHERE id = ?').run(effectiveType, now, params.clientOrderId);
  }

  const gatewayContext = createGatewayContext({ decisionId, accountId, source, actor });
  const placeInput: PlaceOrderInput = { clientOrderId: params.clientOrderId, symbol: params.symbol, side: params.side, type: effectiveType, qty: params.qty, limitPrice: params.limitPrice, stopLoss: params.stopLoss, takeProfit: params.takeProfit };

  let placeResult;
  try {
    placeResult = await connector.placeOrder(accountId, placeInput, gatewayContext);
  } catch (e: any) {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
      .run('REJECTED', 'Gateway error: ' + String(e?.message ?? e), now, params.clientOrderId);
    logAudit({ category: 'ORDER', actor, action: 'GATEWAY_ERROR', target: params.clientOrderId, detail: { error: String(e?.message ?? e) }, outcome: 'REJECTED' });
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
    return { ok: false, error: 'Gateway error: ' + String(e?.message ?? e), decision, order: updated };
  }

  if (!placeResult.ok) {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
      .run('REJECTED', placeResult.error ?? 'Broker rejection', now, params.clientOrderId);
    logAudit({ category: 'ORDER', actor, action: 'BROKER_REJECTED', target: params.clientOrderId, detail: { reason: placeResult.error }, outcome: 'REJECTED' });
    const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
    return { ok: false, error: placeResult.error ?? 'Broker rejection', decision, order: updated };
  }

  logAudit({ category: 'ORDER', actor, action: placeResult.newOrderStatus === 'OPEN' ? 'ORDER_OPEN' : 'ORDER_FILLED', target: params.clientOrderId, detail: { executionId: placeResult.executionId, price: placeResult.fillPrice, qty: placeResult.fillQty, fee: placeResult.fee }, outcome: 'OK' });

  const updated = db.prepare('SELECT * FROM orders WHERE id = ?').get(params.clientOrderId) as OrderRow;
  if (ocoGroupId && (updated.status === 'FILLED' || updated.status === 'OPEN')) {
    try { createBracketExits({ ocoGroupId, accountId: account.id, symbol: params.symbol, side: params.side, qty: params.qty, stopLoss: params.stopLoss, takeProfit: params.takeProfit, entryStatus: updated.status === 'FILLED' ? 'FILLED' : 'OPEN' }); } catch {}
  }

  return { ok: true, order: updated, decision, fill: placeResult.executionId ? { executionId: placeResult.executionId, price: placeResult.fillPrice!, qty: placeResult.fillQty!, fee: placeResult.fee! } : undefined };
}