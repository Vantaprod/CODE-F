import { getDb, setSetting } from '@/server/db';

export function resetDb(): void {
  const db = getDb();
  const tables = [
    'broker_orders',
    'symbol_mappings',
    'accounts', 'positions', 'orders', 'executions', 'closed_trades',
    'equity_snapshots', 'audit_log', 'risk_limits', 'risk_limit_history',
    'strategy_signals', 'deployed_strategies', 'position_events',
  ];
  for (const t of tables) {
    try { db.exec('DELETE FROM ' + t); } catch {}
  }
  try {
    db.exec("DELETE FROM sqlite_sequence WHERE name IN ('" + tables.join("','") + "')");
  } catch {}
  setSetting('trading_mode', 'paper');
  setSetting('kill_switch_state', 'ARMED');
}

export function seedAccount(opts: { id?: string; initialBalance?: number } = {}): string {
  const db = getDb();
  const id = opts.id ?? 'paper-1';
  const now = new Date().toISOString();
  const initial = opts.initialBalance ?? 100000;
  db.prepare(
    'INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, 'Paper Account', 'USD', initial, initial, initial, 0, now, now);
  return id;
}

export function nowIso(): string {
  return new Date().toISOString();
}