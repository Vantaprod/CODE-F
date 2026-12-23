import { getDb } from './db';

export type ClosedTradeRow = {
  id: string;
  account_id: string;
  symbol: string;
  side: string;
  qty: number;
  entry_price: number;
  exit_price: number;
  realized_pnl: number;
  fee: number;
  opened_at: string | null;
  closed_at: string;
  order_id: string | null;
  execution_id: string | null;
};

export type EquitySnapshotRow = {
  id: number;
  account_id: string;
  timestamp: string;
  cash: number;
  positions_value: number;
  equity: number;
  peak_equity: number;
  realized_pnl: number;
};

export function getClosedTrades(accountId = 'paper-1', limit = 500): ClosedTradeRow[] {
  const db = getDb();
  return db.prepare('SELECT * FROM closed_trades WHERE account_id = ? ORDER BY closed_at DESC LIMIT ?').all(accountId, limit) as unknown as ClosedTradeRow[];
}

export function getEquitySnapshots(accountId = 'paper-1', limit = 2000): EquitySnapshotRow[] {
  const db = getDb();
  return db.prepare('SELECT * FROM equity_snapshots WHERE account_id = ? ORDER BY timestamp ASC, id ASC LIMIT ?').all(accountId, limit) as unknown as EquitySnapshotRow[];
}