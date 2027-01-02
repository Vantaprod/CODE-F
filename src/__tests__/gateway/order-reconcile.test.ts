import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { reconcileBrokerOrders } from '@/server/brokers/order-reconcile';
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

function insertOrder(accountId: string, ticket: string, opts: { status?: string; order_type?: string; ageMs?: number } = {}) {
  const db = getDb();
  const created = new Date(Date.now() - (opts.ageMs ?? 0)).toISOString();
  db.prepare(`
    INSERT OR REPLACE INTO broker_orders
    (id, account_id, client_order_id, broker_ticket, symbol, side, order_type, qty, price, status, status_reason, raw_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, 'EURUSD', 'BUY', ?, 0.1, 1.08, ?, NULL, NULL, ?, ?)
  `).run('bo-' + ticket, accountId, 'co-' + ticket, ticket, opts.order_type ?? 'MARKET', opts.status ?? 'SUBMITTED', created, created);
}

function stubWorker(opts: { connected?: boolean; positions?: any[]; pending?: any[] }) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = String(url);
    if (u.includes('/health')) {
      return { ok: true, json: async () => (opts.connected === false ? { ok: true, connected: false, error: 'degraded' } : { ok: true, connected: true }) };
    }
    if (u.includes('/positions')) return { ok: true, json: async () => ({ ok: true, data: opts.positions ?? [] }) };
    if (u.includes('/orders')) return { ok: true, json: async () => ({ ok: true, data: opts.pending ?? [] }) };
    return { ok: true, json: async () => ({ ok: false }) };
  }));
}

describe('order reconcile (Phase 4b)', () => {
  beforeEach(() => { resetDb(); seedAccount(); vi.unstubAllGlobals(); });

  it('ticket in positions -> FILLED', async () => {
    setupConnection('mt5-demo-1');
    insertOrder('mt5-demo-1', '777', { order_type: 'MARKET', ageMs: 5_000 });
    stubWorker({ connected: true, positions: [{ ticket: 777, symbol: 'EURUSDm', side: 'long', qty: 0.1, avgPrice: 1.08, openedAt: '2026-01-01T00:00:00Z' }] });
    const r = await reconcileBrokerOrders('mt5-demo-1', 'test');
    expect(r.ok).toBe(true);
    expect(r.updated).toBe(1);
    const row = getDb().prepare("SELECT status FROM broker_orders WHERE broker_ticket = '777'").get() as any;
    expect(row.status).toBe('FILLED');
  });

  it('ticket in pending orders -> PENDING', async () => {
    setupConnection('mt5-demo-1');
    insertOrder('mt5-demo-1', '888', { order_type: 'LIMIT', ageMs: 5_000 });
    stubWorker({ connected: true, pending: [{ ticket: 888, symbol: 'EURUSDm', type: 'BUY', qty: 0.1, price: 1.05 }] });
    const r = await reconcileBrokerOrders('mt5-demo-1', 'test');
    expect(r.ok).toBe(true);
    const row = getDb().prepare("SELECT status FROM broker_orders WHERE broker_ticket = '888'").get() as any;
    expect(row.status).toBe('PENDING');
  });

  it('old MARKET order not found anywhere -> FAILED', async () => {
    setupConnection('mt5-demo-1');
    insertOrder('mt5-demo-1', '999', { order_type: 'MARKET', ageMs: 60_000 });
    stubWorker({ connected: true, positions: [], pending: [] });
    const r = await reconcileBrokerOrders('mt5-demo-1', 'test');
    expect(r.ok).toBe(true);
    const row = getDb().prepare("SELECT status, status_reason FROM broker_orders WHERE broker_ticket = '999'").get() as any;
    expect(row.status).toBe('FAILED');
    expect(String(row.status_reason)).toContain('timeout');
  });

  it('degraded worker -> ok:false, no status change', async () => {
    setupConnection('mt5-demo-1');
    insertOrder('mt5-demo-1', '777', { order_type: 'MARKET', ageMs: 60_000 });
    stubWorker({ connected: false });
    const r = await reconcileBrokerOrders('mt5-demo-1', 'test');
    expect(r.ok).toBe(false);
    const row = getDb().prepare("SELECT status FROM broker_orders WHERE broker_ticket = '777'").get() as any;
    expect(row.status).toBe('SUBMITTED');
  });
});