// @ts-ignore -- node:sqlite is built into Node 22.5+ and stable in Node 26
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = process.env.CODEF_DB_PATH || path.join(dataDir, 'codef.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  migratePositionV2(db);
  migrateAccountsV2(db);
  migrateBrokerWorkers(db);
  dbInstance = db;
  return db;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      initial_balance REAL NOT NULL,
      cash REAL NOT NULL,
      peak_equity REAL NOT NULL,
      realized_pnl REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

        CREATE TABLE IF NOT EXISTS positions (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL DEFAULT 'long',
      qty REAL NOT NULL,
      qty_initial REAL NOT NULL,
      avg_price REAL NOT NULL,
      stop_loss REAL,
      take_profit REAL,
      state TEXT NOT NULL DEFAULT 'OPEN',
      broker_position_id TEXT,
      source TEXT NOT NULL DEFAULT 'paper',
      strategy_id TEXT,
      opened_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      closed_at TEXT,
      close_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_positions_account_symbol_state ON positions(account_id, symbol, state);
    CREATE INDEX IF NOT EXISTS idx_positions_source_state ON positions(source, state);

    CREATE TABLE IF NOT EXISTS position_events (
      id TEXT PRIMARY KEY,
      position_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      qty_delta REAL,
      price REAL,
      broker_position_id TEXT,
      source TEXT NOT NULL,
      detail_json TEXT,
      created_at TEXT NOT NULL,
      created_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_position_events_position ON position_events(position_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_position_events_account ON position_events(account_id, created_at);
    CREATE TABLE IF NOT EXISTS brokers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      class TEXT NOT NULL,
      supported_asset_classes TEXT,
      is_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    INSERT OR IGNORE INTO brokers (id, name, class, supported_asset_classes, is_enabled, created_at)
      VALUES ('paper', 'Paper Trading', 'paper', '["crypto","fx","equity","commodity","index"]', 1, '2026-01-01T00:00:00Z');
    INSERT OR IGNORE INTO brokers (id, name, class, supported_asset_classes, is_enabled, created_at)
      VALUES ('mt5', 'MetaTrader 5', 'forex', '["fx","commodity","index","equity"]', 0, '2026-01-01T00:00:00Z');

    CREATE TABLE IF NOT EXISTS account_connections (
      account_id TEXT PRIMARY KEY,
      broker_id TEXT NOT NULL,
      broker_login TEXT NOT NULL,
      broker_server TEXT NOT NULL,
      encrypted_password_ref TEXT NOT NULL,
      account_mode TEXT NOT NULL,
      hedging_mode TEXT,
      worker_endpoint TEXT NOT NULL,
      worker_secret_ref TEXT NOT NULL,
      symbol_mapping_profile TEXT,
      worker_status TEXT NOT NULL DEFAULT 'unconfigured',
      last_heartbeat_at TEXT,
      last_connected_at TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS gateway_decisions (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      client_order_id TEXT NOT NULL,
      account_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      source TEXT NOT NULL,
      allow INTEGER NOT NULL,
      code TEXT,
      reason TEXT,
      checks_json TEXT,
      consumed INTEGER NOT NULL DEFAULT 0,
      consumed_at TEXT,
      consumed_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_gateway_decisions_client_order ON gateway_decisions(client_order_id);
    CREATE INDEX IF NOT EXISTS idx_gateway_decisions_account ON gateway_decisions(account_id);    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      type TEXT NOT NULL,
      qty REAL NOT NULL,
      limit_price REAL,
      status TEXT NOT NULL,
      status_reason TEXT,
      risk_decision_json TEXT,
      submitted_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS executions (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      qty REAL NOT NULL,
      price REAL NOT NULL,
      fee REAL NOT NULL,
      venue TEXT NOT NULL,
      executed_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS risk_limits (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      value REAL NOT NULL,
      unit TEXT NOT NULL,
      hard_limit INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS risk_limit_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      limit_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      old_value REAL,
      new_value REAL NOT NULL,
      user TEXT NOT NULL,
      timestamp TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      category TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT,
      detail_json TEXT,
      outcome TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_account ON orders(account_id, submitted_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_time ON audit_log(timestamp DESC);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      timestamp TEXT NOT NULL,
      category TEXT NOT NULL,
      severity TEXT NOT NULL,
      headline TEXT NOT NULL,
      detail TEXT,
      source TEXT NOT NULL,
      acknowledged INTEGER NOT NULL DEFAULT 0,
      acknowledged_at TEXT,
      dedup_key TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notification_delivery_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      notification_id TEXT NOT NULL,
      channel TEXT NOT NULL,
      at TEXT NOT NULL,
      status TEXT NOT NULL,
      reason TEXT
    );
    CREATE TABLE IF NOT EXISTS closed_trades (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      side TEXT NOT NULL,
      qty REAL NOT NULL,
      entry_price REAL NOT NULL,
      exit_price REAL NOT NULL,
      realized_pnl REAL NOT NULL,
      fee REAL NOT NULL,
      opened_at TEXT,
      closed_at TEXT NOT NULL,
      order_id TEXT,
      execution_id TEXT
    );
    CREATE TABLE IF NOT EXISTS equity_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      cash REAL NOT NULL,
      positions_value REAL NOT NULL,
      equity REAL NOT NULL,
      peak_equity REAL NOT NULL,
      realized_pnl REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_snapshots_account_time ON equity_snapshots(account_id, timestamp ASC);
    CREATE INDEX IF NOT EXISTS idx_closed_account_time ON closed_trades(account_id, closed_at DESC);
  `);

  const now = new Date().toISOString();
  const defaults: Array<[string, string, string, number, string, number, string]> = [
    ['max-portfolio-exposure', 'Max portfolio exposure', 'exposure', 100, '% of equity', 1, 'Total notional exposure across all positions.'],
    ['max-single-instrument', 'Max single instrument exposure', 'concentration', 20, '% of equity', 1, 'Largest single-instrument notional.'],
    ['max-asset-class', 'Max asset-class exposure', 'concentration', 40, '% of equity', 1, 'Largest asset-class group.'],
    ['max-correlated', 'Max correlated exposure', 'concentration', 50, '% of equity', 0, 'Sum of positions with pairwise correlation > 0.7.'],
    ['daily-loss', 'Daily loss limit', 'loss', 2, '% of equity', 1, 'Hard stop for the trading session.'],
    ['max-drawdown', 'Maximum drawdown', 'loss', 15, '% of peak equity', 1, 'Triggers kill switch when breached.'],
    ['max-leverage', 'Maximum leverage', 'leverage', 1.0, 'x equity', 1, '1.0 = no leverage; over 1.0 requires explicit authorisation.'],
    ['max-order-notional', 'Max single-order notional', 'liquidity', 25000, 'USD', 1, 'Per-order notional ceiling regardless of equity.'],
    ['max-position-count', 'Max open positions', 'concentration', 20, 'positions', 0, 'Diversification control.'],
  ];
  const ins = db.prepare(`INSERT OR IGNORE INTO risk_limits (id, name, category, value, unit, hard_limit, notes, version, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`);
  for (const [id, name, cat, val, unit, hard, notes] of defaults) {
    ins.run(id, name, cat, val, unit, hard, notes, now);
  }

  db.prepare(`
    INSERT OR IGNORE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, created_at, updated_at)
    VALUES ('paper-1', 'Paper Trading Account', 'USD', 100000, 100000, 100000, 0, ?, ?)
  `).run(now, now);

  const snapCount = db.prepare('SELECT COUNT(*) AS c FROM equity_snapshots WHERE account_id = ?').get('paper-1') as { c: number };
  if (!snapCount || snapCount.c === 0) {
    db.prepare(`INSERT INTO equity_snapshots (account_id, timestamp, cash, positions_value, equity, peak_equity, realized_pnl) VALUES ('paper-1', ?, 100000, 0, 100000, 100000, 0)`).run(now);
  }

  db.prepare(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('trading_mode', 'observe', ?)`).run(now);
  db.prepare(`INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('kill_switch_state', 'ARMED', ?)`).run(now);

  // Phase 6C ÃƒÆ’Ã†â€™Ãƒâ€ Ã¢â‚¬â„¢ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã‚Â¡ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã†â€™Ãƒâ€šÃ‚Â¢ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬Ã…Â¡Ãƒâ€šÃ‚Â¬ÃƒÆ’Ã¢â‚¬Å¡Ãƒâ€šÃ‚Â sessions table for revocation tracking
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      user_agent TEXT,
      ip TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS briefings (
      id TEXT PRIMARY KEY,
      generated_at TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      content_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_briefings_time ON briefings(generated_at DESC);

    CREATE TABLE IF NOT EXISTS briefings (
      id TEXT PRIMARY KEY,
      generated_at TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      content_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_briefings_time ON briefings(generated_at DESC);

    CREATE TABLE IF NOT EXISTS deployed_strategies (
      id TEXT PRIMARY KEY,
      library_id TEXT NOT NULL,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      tf TEXT NOT NULL,
      strategy_type TEXT NOT NULL,
      params_json TEXT NOT NULL,
      size_usd REAL NOT NULL DEFAULT 1000,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      deployed_at TEXT NOT NULL,
      paused_at TEXT,
      undeployed_at TEXT,
      last_evaluated_at TEXT,
      last_signal TEXT,
      last_signal_at TEXT,
      last_order_id TEXT,
      last_order_status TEXT,
      last_eval_summary TEXT,
      eval_count INTEGER NOT NULL DEFAULT 0,
      signal_count INTEGER NOT NULL DEFAULT 0,
      order_count INTEGER NOT NULL DEFAULT 0,
      rejection_count INTEGER NOT NULL DEFAULT 0,
      consecutive_rejections INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_deployed_status ON deployed_strategies(status);
  `);

  // Phase 6H: add stop_loss_pct and take_profit_pct via ALTER (idempotent: duplicate column throws and is caught)
  try { db.exec('ALTER TABLE deployed_strategies ADD COLUMN stop_loss_pct REAL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE deployed_strategies ADD COLUMN take_profit_pct REAL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE deployed_strategies ADD COLUMN backtest_stats_json TEXT'); } catch {}
  // Phase 6K: trailing stop-loss
  try { db.exec('ALTER TABLE deployed_strategies ADD COLUMN trailing_stop_pct REAL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE deployed_strategies ADD COLUMN trailing_peak_price REAL'); } catch {}

  // Phase 6I: strategy signal history
  db.exec(`
    CREATE TABLE IF NOT EXISTS strategy_signals (
      id TEXT PRIMARY KEY,
      deployment_id TEXT NOT NULL,
      symbol TEXT NOT NULL,
      tf TEXT NOT NULL,
      strategy_type TEXT NOT NULL,
      signal TEXT NOT NULL,
      price REAL,
      at TEXT NOT NULL,
      order_id TEXT,
      order_status TEXT,
      summary TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_signals_dep_at ON strategy_signals(deployment_id, at DESC);
    CREATE INDEX IF NOT EXISTS idx_signals_at ON strategy_signals(at DESC);
  `);

  // Phase 6L: MFA recovery codes (single-use, hashed)
  db.exec(`
    CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
      id TEXT PRIMARY KEY,
      code_hash TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_recovery_unused ON mfa_recovery_codes(used_at);
  `);

  // Phase 6M: multi-user auth
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      disabled_at TEXT,
      last_login_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
  `);

  // Phase 6N: per-user MFA + recovery code scoping
  try { db.exec('ALTER TABLE users ADD COLUMN mfa_secret TEXT'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN mfa_enabled INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN mfa_enabled_at TEXT'); } catch {}
  try { db.exec('ALTER TABLE mfa_recovery_codes ADD COLUMN user_id TEXT'); } catch {}
  try { db.exec('CREATE INDEX IF NOT EXISTS idx_recovery_user ON mfa_recovery_codes(user_id, used_at)'); } catch {}

  // Phase 6P: login lockout
  try { db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0'); } catch {}
  try { db.exec('ALTER TABLE users ADD COLUMN locked_until TEXT'); } catch {}

  // Phase 6Q: API key vault (encrypted at rest)
  db.exec(`
    CREATE TABLE IF NOT EXISTS api_keys (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL,
      encrypted_key TEXT NOT NULL,
      created_at TEXT NOT NULL,
      created_by TEXT NOT NULL,
      last_used_at TEXT,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(key_prefix);
    CREATE INDEX IF NOT EXISTS idx_api_keys_revoked ON api_keys(revoked_at);
  `);

  // Phase 6R: role column on api_keys for role-based API key auth
  try { db.exec("ALTER TABLE api_keys ADD COLUMN role TEXT NOT NULL DEFAULT 'viewer'"); } catch {}
}


export function migrateAccountsV2(db: DatabaseSync): void {
  try {
    const cols = db.prepare('PRAGMA table_info(accounts)').all() as Array<{ name: string }>;
    if (cols.length === 0) return;
    if (!cols.some((c) => c.name === 'account_type')) {
      db.exec("ALTER TABLE accounts ADD COLUMN account_type TEXT NOT NULL DEFAULT 'paper'");
      // eslint-disable-next-line no-console
      console.log('[db] accounts v2: account_type column added');
    }
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[db] migrateAccountsV2 failed:', e);
  }
}

export function migratePositionV2(db: DatabaseSync): void {
  const cols = db.prepare('PRAGMA table_info(positions)').all() as Array<{ name: string }>;
  if (cols.length === 0) return;
  if (cols.some((c) => c.name === 'state')) return;

  // eslint-disable-next-line no-console
  console.log('[db] position v2 migration: starting...');
  db.exec('BEGIN');
  try {
    db.exec(`
      CREATE TABLE positions_v2_new (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        side TEXT NOT NULL DEFAULT 'long',
        qty REAL NOT NULL,
        qty_initial REAL NOT NULL,
        avg_price REAL NOT NULL,
        stop_loss REAL,
        take_profit REAL,
        state TEXT NOT NULL DEFAULT 'OPEN',
        broker_position_id TEXT,
        source TEXT NOT NULL DEFAULT 'paper',
        strategy_id TEXT,
        opened_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        closed_at TEXT,
        close_reason TEXT
      );
      INSERT INTO positions_v2_new (id, account_id, symbol, side, qty, qty_initial, avg_price, state, source, opened_at, updated_at)
      SELECT
        'pos-' || account_id || '-' || symbol,
        account_id,
        symbol,
        CASE WHEN qty >= 0 THEN 'long' ELSE 'short' END,
        ABS(qty),
        ABS(qty),
        avg_price,
        'OPEN',
        'paper',
        opened_at,
        updated_at
      FROM positions;
      DROP TABLE positions;
      ALTER TABLE positions_v2_new RENAME TO positions;
      CREATE INDEX IF NOT EXISTS idx_positions_account_symbol_state ON positions(account_id, symbol, state);
      CREATE INDEX IF NOT EXISTS idx_positions_source_state ON positions(source, state);
    `);
    db.exec('COMMIT');
    // eslint-disable-next-line no-console
    console.log('[db] position v2 migration: complete');
  } catch (e) {
    db.exec('ROLLBACK');
    // eslint-disable-next-line no-console
    console.error('[db] position v2 migration: FAILED', e);
    throw e;
  }
}

export function getSetting(key: string): string | null {
  const db = getDb();
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  const db = getDb();
  db.prepare(`INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(key, value, new Date().toISOString());
}

export type AccountRow = {
  id: string; name: string; currency: string; initial_balance: number;
  cash: number; peak_equity: number; realized_pnl: number;
  created_at: string; updated_at: string;
};

export type PositionRow = {
  account_id: string; symbol: string; qty: number; avg_price: number;
  opened_at: string; updated_at: string;
};

export type OrderRow = {
  id: string; account_id: string; symbol: string; side: string; type: string;
  qty: number; limit_price: number | null; status: string; status_reason: string | null;
  risk_decision_json: string | null; submitted_at: string; updated_at: string;
};

export type ExecutionRow = {
  id: string; order_id: string; symbol: string; side: string; qty: number;
  price: number; fee: number; venue: string; executed_at: string;
};

export type RiskLimitRow = {
  id: string; name: string; category: string; value: number; unit: string;
  hard_limit: number; notes: string | null; version: number; updated_at: string;
};

export type AuditRow = {
  id: number; timestamp: string; category: string; actor: string;
  action: string; target: string | null; detail_json: string | null; outcome: string;
};

export function migrateBrokerWorkers(db: DatabaseSync): void {
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='account_connections'").all();
    if (tables.length > 0) {
      const cols = db.prepare('PRAGMA table_info(account_connections)').all() as Array<{ name: string }>;
      if (!cols.some((c) => c.name === 'worker_pid')) {
        db.exec('ALTER TABLE account_connections ADD COLUMN worker_pid INTEGER');
      }
      if (!cols.some((c) => c.name === 'worker_port')) {
        db.exec('ALTER TABLE account_connections ADD COLUMN worker_port INTEGER');
      }
      if (!cols.some((c) => c.name === 'terminal_path')) {
        db.exec('ALTER TABLE account_connections ADD COLUMN terminal_path TEXT');
      }
      if (!cols.some((c) => c.name === 'worker_started_at')) {
        db.exec('ALTER TABLE account_connections ADD COLUMN worker_started_at TEXT');
      }
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS symbol_mappings (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        canonical_symbol TEXT NOT NULL,
        broker_symbol TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE(account_id, canonical_symbol)
      );
      CREATE INDEX IF NOT EXISTS idx_symbol_mappings_account ON symbol_mappings(account_id);
            CREATE INDEX IF NOT EXISTS idx_symbol_mappings_broker ON symbol_mappings(account_id, broker_symbol);
      CREATE TABLE IF NOT EXISTS broker_orders (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        client_order_id TEXT,
        broker_ticket TEXT,
        symbol TEXT NOT NULL,
        side TEXT NOT NULL,
        order_type TEXT NOT NULL,
        qty REAL NOT NULL,
        price REAL,
        status TEXT NOT NULL DEFAULT 'SUBMITTED',
        status_reason TEXT,
        raw_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_broker_orders_account ON broker_orders(account_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_broker_orders_ticket ON broker_orders(broker_ticket);
    `);
  } catch (e) {
    console.error('[db] migrateBrokerWorkers failed:', e);
    throw e;
  }
}