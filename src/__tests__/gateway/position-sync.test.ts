import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { syncBrokerPositions } from '@/server/brokers/position-sync';
import { resetDb, seedAccount } from '../helpers/db';

function setupConnection(accountId: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)"
  ).run(accountId, now, now);
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, 'unconfigured', NULL, NULL, NULL, ?, ?)
  `).run(accountId, encryptSecret('pw'), encryptSecret('s'.repeat(64)), now, now);
  return db;
}

function addMapping(accountId: string, canonical: string, broker: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT OR REPLACE INTO symbol_mappings (id, account_id, canonical_symbol, broker_symbol, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('sm-' + accountId + '-' + canonical, accountId, canonical, broker, now, now);
}

function stubWorker(opts: { connected: boolean; error?: string; positions?: any[] }) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = String(url);
    if (u.includes('/health')) {
      return {
        ok: true,
        json: async () => (opts.connected
          ? { ok: true, connected: true }
          : { ok: true, connected: false, error: opts.error ?? 'degraded' }),
      };
    }
    if (u.includes('/positions')) {
      return { ok: true, json: async () => ({ ok: true, data: opts.positions ?? [] }) };
    }
    return { ok: true, json: async () => ({ ok: false, error: 'not mocked: ' + u }) };
  }));
}

function mt5Row(ticket: number, qty: number, avgPrice = 1.078) {
  // Real mt5_worker.py /positions shape: uses `ticket` (number), not brokerPositionId.
  return { ticket, symbol: 'EURUSDm', side: 'long', qty, avgPrice, stopLoss: null, takeProfit: null, profit: 0, openedAt: '2026-01-01T10:00:00Z' };
}

describe('position-sync (Phase 3c)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    vi.unstubAllGlobals();
  });

  it('degraded worker -> ok:false with detail, no rows touched', async () => {
    setupConnection('mt5-demo-1');
    stubWorker({ connected: false, error: 'mt5.initialize failed: X' });
    const r = await syncBrokerPositions('mt5-demo-1', 'local-user');
    expect(r.ok).toBe(false);
    expect(r.detail).toBe('mt5.initialize failed: X');
    const count = (getDb().prepare('SELECT COUNT(*) as c FROM positions WHERE account_id = ?').get('mt5-demo-1') as any).c;
    expect(count).toBe(0);
  });

  it('connected -> inserts broker position with canonical symbol + source mt5', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    stubWorker({ connected: true, positions: [mt5Row(111222, 0.5)] });

    const r = await syncBrokerPositions('mt5-demo-1', 'local-user');
    expect(r.ok).toBe(true);
    expect(r.inserted).toBe(1);

    const row = getDb().prepare('SELECT * FROM positions WHERE account_id = ? AND source = ?').get('mt5-demo-1', 'mt5') as any;
    expect(row.symbol).toBe('EURUSD');
    expect(row.broker_position_id).toBe('111222');
    expect(row.side).toBe('long');
    expect(row.qty).toBeCloseTo(0.5, 6);
    expect(row.qty_initial).toBeCloseTo(0.5, 6);
    expect(row.state).toBe('OPEN');
  });

  it('second sync with changed qty updates the row, does not insert a duplicate', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    stubWorker({ connected: true, positions: [mt5Row(111222, 0.5)] });
    await syncBrokerPositions('mt5-demo-1', 'local-user');

    stubWorker({ connected: true, positions: [mt5Row(111222, 0.3)] });
    const r = await syncBrokerPositions('mt5-demo-1', 'local-user');
    expect(r.ok).toBe(true);
    expect(r.inserted).toBe(0);
    expect(r.updated).toBe(1);

    const count = (getDb().prepare("SELECT COUNT(*) as c FROM positions WHERE account_id = ? AND source = 'mt5'").get('mt5-demo-1') as any).c;
    expect(count).toBe(1);
    const row = getDb().prepare("SELECT qty FROM positions WHERE account_id = ? AND source = 'mt5'").get('mt5-demo-1') as any;
    expect(row.qty).toBeCloseTo(0.3, 6);
  });

  it('position vanished from broker (connected, empty list) -> marked CLOSED broker_closed', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    stubWorker({ connected: true, positions: [mt5Row(111222, 0.5)] });
    await syncBrokerPositions('mt5-demo-1', 'local-user');

    stubWorker({ connected: true, positions: [] });
    const r = await syncBrokerPositions('mt5-demo-1', 'local-user');
    expect(r.ok).toBe(true);
    expect(r.closed).toBe(1);

    const row = getDb().prepare("SELECT state, close_reason, closed_at FROM positions WHERE account_id = ? AND broker_position_id = '111222'").get('mt5-demo-1') as any;
    expect(row.state).toBe('CLOSED');
    expect(row.close_reason).toBe('broker_closed');
    expect(row.closed_at).toBeTruthy();
  });

  it('no symbol mapping -> stores broker symbol as-is', async () => {
    setupConnection('mt5-demo-1');
    stubWorker({ connected: true, positions: [{ ...mt5Row(333444, 1.0), symbol: 'XAUUSDm' }] });
    const r = await syncBrokerPositions('mt5-demo-1', 'local-user');
    expect(r.ok).toBe(true);
    const row = getDb().prepare("SELECT symbol FROM positions WHERE account_id = ? AND source = 'mt5'").get('mt5-demo-1') as any;
    expect(row.symbol).toBe('XAUUSDm');
  });
});