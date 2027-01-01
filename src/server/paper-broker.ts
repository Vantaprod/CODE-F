import { getDb } from './db';
import type { AccountRow } from './db';

export type BrokerFill = {
  ok: boolean;
  reason?: string;
  executionId?: string;
  fillPrice?: number;
  fillQty?: number;
  fee?: number;
  newOrderStatus?: 'FILLED' | 'OPEN' | 'REJECTED';
};

const FEE_BPS = 5;
const SLIPPAGE_BPS = 2;

export function cancelOrder(orderId: string, accountId = 'paper-1'): { ok: boolean; reason?: string } {
  const db = getDb();
  const row = db.prepare('SELECT * FROM orders WHERE id = ? AND account_id = ?').get(orderId, accountId) as any;
  if (!row) return { ok: false, reason: 'Order not found' };
  if (row.status !== 'OPEN' && row.status !== 'WAITING_FOR_ENTRY') {
    return { ok: false, reason: 'Cannot cancel: order status is ' + row.status };
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
    .run('CANCELLED', 'Cancelled by user', now, orderId);
  if (row.oco_role === 'entry' && row.oco_group_id) {
    try {
      const res = db.prepare(
        "UPDATE orders SET status = 'CANCELLED', status_reason = 'Parent entry cancelled', updated_at = ? WHERE oco_group_id = ? AND id != ? AND status IN ('WAITING_FOR_ENTRY', 'OPEN')"
      ).run(now, row.oco_group_id, orderId);
      if (res.changes > 0) {
        // eslint-disable-next-line no-console
        console.log('[paper-broker] cascaded cancel to ' + res.changes + ' sibling(s) in group ' + row.oco_group_id);
      }
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[paper-broker] cascade cancel failed:', e);
    }
  }
  return { ok: true };
}

export function checkRiskApproval(orderId: string): boolean {
  const db = getDb();
  const row = db.prepare('SELECT status FROM orders WHERE id = ?').get(orderId) as { status: string } | undefined;
  return row?.status === 'RISK_APPROVED';
}

function genId(prefix: string): string {
  return prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}

export function fillOrder(params: {
  orderId: string;
  accountId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT';
  qty: number;
  limitPrice?: number;
  quote: { last: number; bid: number; ask: number };
}): BrokerFill {
  if (!checkRiskApproval(params.orderId)) {
    return { ok: false, reason: 'Broker refused: order is not in RISK_APPROVED state.' };
  }

  const db = getDb();
  const now = new Date().toISOString();
  const feeRate = FEE_BPS / 10000;
  const slipRate = SLIPPAGE_BPS / 10000;

  let fillPrice: number;
  let status: 'FILLED' | 'OPEN' = 'FILLED';

  if (params.type === 'MARKET') {
    fillPrice = params.side === 'BUY'
      ? params.quote.ask * (1 + slipRate)
      : params.quote.bid * (1 - slipRate);
  } else {
    const limit = params.limitPrice!;
    if (params.side === 'BUY') {
      if (params.quote.ask <= limit) {
        fillPrice = Math.min(params.quote.ask, limit) * (1 + slipRate);
      } else { status = 'OPEN'; fillPrice = 0; }
    } else {
      if (params.quote.bid >= limit) {
        fillPrice = Math.max(params.quote.bid, limit) * (1 - slipRate);
      } else { status = 'OPEN'; fillPrice = 0; }
    }
  }

  if (status === 'OPEN') {
    db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
      .run('OPEN', 'Limit not crossed at submission — order is OPEN', now, params.orderId);
    return { ok: true, newOrderStatus: 'OPEN', reason: 'Limit price not crossed. Order left OPEN.' };
  }

  const fillQty = params.qty;
  const notional = fillQty * fillPrice;
  const fee = notional * feeRate;

  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(params.accountId) as AccountRow | undefined;
  if (!account) return { ok: false, reason: 'Account not found' };

  // Position v2: select OPEN or PARTIALLY_CLOSED position for paper netting (one row per symbol)
  const existingPos = db.prepare(
    "SELECT * FROM positions WHERE account_id = ? AND symbol = ? AND source = 'paper' AND state IN ('OPEN', 'PARTIALLY_CLOSED')"
  ).get(params.accountId, params.symbol) as any;

  const newSide: 'long' | 'short' = params.side === 'BUY' ? 'long' : 'short';
  const execId = genId('exec');
  let realizedPnlDelta = 0;
  let closedQty = 0;

  db.exec('BEGIN');
  try {
    db.prepare(`INSERT INTO executions (id, order_id, symbol, side, qty, price, fee, venue, executed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(execId, params.orderId, params.symbol, params.side, fillQty, fillPrice, fee, 'PAPER', now);

    if (!existingPos) {
      const newId = genId('pos');
      db.prepare(`INSERT INTO positions (id, account_id, symbol, side, qty, qty_initial, avg_price, state, source, opened_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', 'paper', ?, ?)`)
        .run(newId, params.accountId, params.symbol, newSide, fillQty, fillQty, fillPrice, now, now);
      db.prepare(`INSERT INTO position_events (id, position_id, account_id, event_type, qty_delta, price, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(genId('pe'), newId, params.accountId, 'opened', fillQty, fillPrice, 'paper', now, 'paper-broker');
    } else if (existingPos.side === newSide) {
      const totalAbs = existingPos.qty + fillQty;
      const newAvg = (existingPos.qty * existingPos.avg_price + fillQty * fillPrice) / totalAbs;
      db.prepare(`UPDATE positions SET qty = ?, avg_price = ?, updated_at = ? WHERE id = ?`)
        .run(totalAbs, newAvg, now, existingPos.id);
      db.prepare(`INSERT INTO position_events (id, position_id, account_id, event_type, qty_delta, price, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(genId('pe'), existingPos.id, params.accountId, 'opened', fillQty, fillPrice, 'paper', now, 'paper-broker');
    } else {
      // Opposite side — closing or reversal
      closedQty = Math.min(existingPos.qty, fillQty);
      realizedPnlDelta = existingPos.side === 'long'
        ? closedQty * (fillPrice - existingPos.avg_price)
        : closedQty * (existingPos.avg_price - fillPrice);

      const closedFee = fee * (closedQty / fillQty);
      const closedId = genId('ct');
      db.prepare(`INSERT INTO closed_trades (id, account_id, symbol, side, qty, entry_price, exit_price, realized_pnl, fee, opened_at, closed_at, order_id, execution_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(closedId, params.accountId, params.symbol, existingPos.side === 'long' ? 'LONG' : 'SHORT', closedQty, existingPos.avg_price, fillPrice, realizedPnlDelta, closedFee, existingPos.opened_at, now, params.orderId, execId);

      if (fillQty < existingPos.qty) {
        // Partial close
        const remaining = existingPos.qty - fillQty;
        db.prepare(`UPDATE positions SET qty = ?, state = 'PARTIALLY_CLOSED', updated_at = ? WHERE id = ?`)
          .run(remaining, now, existingPos.id);
        db.prepare(`INSERT INTO position_events (id, position_id, account_id, event_type, qty_delta, price, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(genId('pe'), existingPos.id, params.accountId, 'partial_close', -fillQty, fillPrice, 'paper', now, 'paper-broker');
      } else if (fillQty === existingPos.qty) {
        // Full close
        db.prepare(`UPDATE positions SET qty = 0, state = 'CLOSED', closed_at = ?, close_reason = 'full_close', updated_at = ? WHERE id = ?`)
          .run(now, now, existingPos.id);
        db.prepare(`INSERT INTO position_events (id, position_id, account_id, event_type, qty_delta, price, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(genId('pe'), existingPos.id, params.accountId, 'closed', -fillQty, fillPrice, 'paper', now, 'paper-broker');
      } else {
        // Reversal — close old, open opposite
        db.prepare(`UPDATE positions SET qty = 0, state = 'CLOSED', closed_at = ?, close_reason = 'reversal', updated_at = ? WHERE id = ?`)
          .run(now, now, existingPos.id);
        db.prepare(`INSERT INTO position_events (id, position_id, account_id, event_type, qty_delta, price, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(genId('pe'), existingPos.id, params.accountId, 'closed', -existingPos.qty, fillPrice, 'paper', now, 'paper-broker');
        const residual = fillQty - existingPos.qty;
        const newId = genId('pos');
        db.prepare(`INSERT INTO positions (id, account_id, symbol, side, qty, qty_initial, avg_price, state, source, opened_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', 'paper', ?, ?)`)
          .run(newId, params.accountId, params.symbol, newSide, residual, residual, fillPrice, now, now);
        db.prepare(`INSERT INTO position_events (id, position_id, account_id, event_type, qty_delta, price, source, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(genId('pe'), newId, params.accountId, 'opened', residual, fillPrice, 'paper', now, 'paper-broker');
      }
    }

    // Account cash / equity / realized updates
    const cashDelta = params.side === 'BUY' ? -(notional + fee) : (notional - fee);
    const newCash = account.cash + cashDelta;
    const newRealized = account.realized_pnl + realizedPnlDelta;

    const allPos = db.prepare(
      "SELECT qty, avg_price, side, symbol FROM positions WHERE account_id = ? AND state IN ('OPEN', 'PARTIALLY_CLOSED')"
    ).all(params.accountId) as any[];
    let equity = newCash;
    let positionsValue = 0;
    for (const p of allPos) {
      const mark = p.symbol === params.symbol ? fillPrice : p.avg_price;
      const signedQty = p.side === 'long' ? p.qty : -p.qty;
      const mv = signedQty * mark;
      positionsValue += mv;
      equity += mv;
    }
    const newPeak = Math.max(account.peak_equity, equity);

    db.prepare('UPDATE accounts SET cash = ?, peak_equity = ?, realized_pnl = ?, updated_at = ? WHERE id = ?')
      .run(newCash, newPeak, newRealized, now, params.accountId);

    db.prepare(`INSERT INTO equity_snapshots (account_id, timestamp, cash, positions_value, equity, peak_equity, realized_pnl) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(params.accountId, now, newCash, positionsValue, equity, newPeak, newRealized);

    db.prepare('UPDATE orders SET status = ?, status_reason = ?, updated_at = ? WHERE id = ?')
      .run('FILLED', 'Filled at ' + fillPrice.toFixed(2), now, params.orderId);

    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    return { ok: false, reason: 'DB error: ' + String(e) };
  }

  return { ok: true, executionId: execId, fillPrice, fillQty, fee, newOrderStatus: 'FILLED' };
}