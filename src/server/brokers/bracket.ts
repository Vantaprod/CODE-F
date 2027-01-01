import { getDb } from '../db';

export function createBracketExits(params: {
  ocoGroupId: string; accountId: string; symbol: string; side: 'BUY' | 'SELL';
  qty: number; stopLoss?: number; takeProfit?: number; entryStatus: 'FILLED' | 'OPEN';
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
    try { db.prepare('UPDATE orders SET original_type = ?, oco_group_id = ?, oco_role = ? WHERE id = ?').run('STOP', params.ocoGroupId, 'stop_loss', slId); } catch {}
  }

  if (hasTP) {
    const tpId = 'tp-' + params.ocoGroupId;
    db.prepare('INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, trigger_price, status, submitted_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(tpId, params.accountId, params.symbol, exitSide, 'LIMIT', params.qty, params.takeProfit, null, exitStatus, now, now);
    try { db.prepare('UPDATE orders SET original_type = ?, oco_group_id = ?, oco_role = ? WHERE id = ?').run('LIMIT', params.ocoGroupId, 'take_profit', tpId); } catch {}
  }
}