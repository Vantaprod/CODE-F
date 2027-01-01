import { getDb } from '../db';

export type AccountRow = {
  id: string; name: string; currency: string; initial_balance: number;
  cash: number; peak_equity: number; realized_pnl: number;
  created_at: string; updated_at: string; account_type?: string;
};

export function listAccounts(): AccountRow[] {
  const db = getDb();
  return db.prepare('SELECT * FROM accounts ORDER BY id').all() as AccountRow[];
}

export function getAccount(id: string): AccountRow | null {
  const db = getDb();
  return (db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined) ?? null;
}

export function getAccountType(id: string): string {
  const a = getAccount(id);
  return a?.account_type ?? 'paper';
}