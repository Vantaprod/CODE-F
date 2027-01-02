import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { MT5Connector } from '@/server/brokers/mt5-connector';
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

function stubWorker(opts: { connected: boolean; error?: string; orderSend?: any }) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
    const u = String(url);
    if (u.includes('/health')) {
      return { ok: true, json: async () => (opts.connected
        ? { ok: true, connected: true }
        : { ok: true, connected: false, error: opts.error ?? 'degraded' }) };
    }
    if (u.includes('/order_send')) {
      return { ok: true, json: async () => (opts.orderSend ?? { ok: false, error: 'not mocked' }) };
    }
    return { ok: true, json: async () => ({ ok: false, error: 'not mocked: ' + u }) };
  }));
}

describe('MT5Connector.placeOrder (Phase 4a)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    vi.unstubAllGlobals();
  });

  it('MARKET BUY with mapping -> POST /order_send with broker symbol, returns ticket', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');

    let capturedBody: any = null;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
      const u = String(url);
      if (u.includes('/health')) return { ok: true, json: async () => ({ ok: true, connected: true }) };
      if (u.includes('/order_send')) {
        capturedBody = JSON.parse(init.body);
        return { ok: true, json: async () => ({ ok: true, data: { ticket: 999888, price: 1.0802, volume: 0.1, retcode: 10009 } }) };
      }
      return { ok: true, json: async () => ({ ok: false, error: 'not mocked' }) };
    }));

    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-1', symbol: 'EURUSD', side: 'BUY', type: 'MARKET', qty: 0.1 } as any, null);
    expect(r.ok).toBe(true);
    expect(r.orderId).toBe('999888');
    expect(r.filledQty).toBeCloseTo(0.1, 6);
    expect(capturedBody.symbol).toBe('EURUSDm');
    expect(capturedBody.side).toBe('BUY');
    expect(capturedBody.qty).toBe(0.1);
    expect(capturedBody.clientOrderId).toBe('co-1');
  });

  it('degraded worker -> placeOrder returns ok:false with detail', async () => {
    setupConnection('mt5-demo-1');
    stubWorker({ connected: false, error: 'mt5.initialize failed: (-10003, IPC)' });

    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-2', symbol: 'EURUSD', side: 'BUY', type: 'MARKET', qty: 0.1 } as any, null);
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain('degraded');
    expect(String(r.error)).toContain('mt5.initialize failed');
  });

  it('worker returns broker retcode error -> placeOrder ok:false', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    stubWorker({ connected: true, orderSend: { ok: false, error: 'broker retcode 10030: invalid volume' } });

    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-3', symbol: 'EURUSD', side: 'BUY', type: 'MARKET', qty: 0.1 } as any, null);
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain('10030');
  });

  it('LIMIT rejected in Phase 4a (MARKET only)', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    stubWorker({ connected: true });

    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-4', symbol: 'EURUSD', side: 'BUY', type: 'LIMIT', qty: 0.1, limitPrice: 1.05 } as any, null);
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain('LIMIT/STOP');
  });

  it('no mapping -> worker receives canonical symbol as-is', async () => {
    setupConnection('mt5-demo-1');
    let capturedBody: any = null;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
      const u = String(url);
      if (u.includes('/health')) return { ok: true, json: async () => ({ ok: true, connected: true }) };
      if (u.includes('/order_send')) {
        capturedBody = JSON.parse(init.body);
        return { ok: true, json: async () => ({ ok: true, data: { ticket: 111, price: 1.08, volume: 0.1 } }) };
      }
      return { ok: true, json: async () => ({ ok: false }) };
    }));

    const c = new MT5Connector('mt5-demo-1');
    await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-5', symbol: 'GBPUSD', side: 'SELL', type: 'MARKET', qty: 0.2 } as any, null);
    expect(capturedBody.symbol).toBe('GBPUSD');
    expect(capturedBody.side).toBe('SELL');
  });

  it('worker responds 501 (CODEF_ALLOW_EXECUTION not set) -> placeOrder ok:false', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    stubWorker({ connected: true, orderSend: { ok: false, error: 'execution disabled (set CODEF_ALLOW_EXECUTION=true)' } });

    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-6', symbol: 'EURUSD', side: 'BUY', type: 'MARKET', qty: 0.1 } as any, null);
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain('execution disabled');
  });
});