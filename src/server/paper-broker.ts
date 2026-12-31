import { getDb } from './db';
import type { AccountRow, PositionRow } from './db';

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
        console.log('[paper-broker] cascaded cancel to ' + res.changes + ' sibling(s) in group ' + row.oco_group_id);
      }
    } catch (e) {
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
      } else {
        status = 'OPEN';
        fillPrice = 0;
      }
    } else {
      if (params.quote.bid >= limit) {
        fillPrice = Math.max(params.quote.bid, limit) * (1 - slipRate);
      } else {
        status = 'OPEN';
        fillPrice = 0;
      }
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

  const existingPos = db.prepare('SELECT * FROM positions WHERE account_id = ? AND symbol = ?').get(params.accountId, params.symbol) as PositionRow | undefined;

  const signedQty = params.side === 'BUY' ? fillQty : -fillQty;
  const oldQty = existingPos?.qty ?? 0;
  const oldAvg = existingPos?.avg_price ?? 0;
  const newQty = oldQty + signedQty;
  let newAvg = oldAvg;
  let realizedPnlDelta = 0;
  let closedQty = 0;

  if (oldQty === 0 || Math.sign(oldQty) === Math.sign(signedQty)) {
    const totalAbs = Math.abs(oldQty) + Math.abs(signedQty);
    newAvg = (Math.abs(oldQty) * oldAvg + Math.abs(signedQty) * fillPrice) / totalAbs;
  } else {
    closedQty = Math.min(Math.abs(oldQty), Math.abs(signedQty));
    realizedPnlDelta = oldQty > 0
      ? closedQty * (fillPrice - oldAvg)
      : closedQty * (oldAvg - fillPrice);
    if (Math.abs(signedQty) > Math.abs(oldQty)) newAvg = fillPrice;
  }

  const cashDelta = params.side === 'BUY' ? -(notional + fee) : (notional - fee);
  const newCash = account.cash + cashDelta;
  const newRealized = account.realized_pnl + realizedPnlDelta;

  const execId = 'exec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

  db.exec('BEGIN');
  try {
    db.prepare(`INSERT INTO executions (id, order_id, symbol, side, qty, price, fee, venue, executed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(execId, params.orderId, params.symbol, params.side, fillQty, fillPrice, fee, 'PAPER', now);

    if (closedQty > 0) {
      const closedFee = fee * (closedQty / fillQty);
      const closedId = 'ct-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      db.prepare(`
        INSERT INTO closed_trades (id, account_id, symbol, side, qty, entry_price, exit_price, realized_pnl, fee, opened_at, closed_at, order_id, execution_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        closedId, params.accountId, params.symbol, oldQty > 0 ? 'LONG' : 'SHORT',
        closedQty, oldAvg, fillPrice, realizedPnlDelta, closedFee,
        existingPos?.opened_at ?? null, now, params.orderId, execId,
      );
    }

    if (newQty === 0) {
      db.prepare('DELETE FROM positions WHERE account_id = ? AND symbol = ?').run(params.accountId, params.symbol);
    } else {
      db.prepare(`
        INSERT INTO positions (account_id, symbol, qty, avg_price, opened_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(account_id, symbol) DO UPDATE SET qty = excluded.qty, avg_price = excluded.avg_price, updated_at = excluded.updated_at
      `).run(params.accountId, params.symbol, newQty, newAvg, existingPos?.opened_at ?? now, now);
    }

    const allPos = db.prepare('SELECT qty, avg_price, symbol FROM positions WHERE account_id = ?').all(params.accountId) as unknown as PositionRow[];
    let equity = newCash;
    let positionsValue = 0;
    for (const p of allPos) {
      const mark = p.symbol === params.symbol ? fillPrice : p.avg_price;
      const mv = p.qty * mark;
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