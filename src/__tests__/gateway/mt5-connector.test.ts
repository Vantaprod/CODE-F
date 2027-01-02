import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { MT5Connector } from '@/server/brokers/mt5-connector';
import { resetDb, seedAccount } from '../helpers/db';

function setupConnection(accountId: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare("INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)").run(accountId, now, now);
  const encPw = encryptSecret('demo-password');
  const encWs = encryptSecret('a'.repeat(64));
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, 'unconfigured', NULL, NULL, NULL, ?, ?)
  `).run(accountId, encPw, encWs, now, now);
}

function mockWorker(routes: Record<string, any>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const fullPath = url.replace('http://127.0.0.1:3105', '');
    const pathOnly = fullPath.split('?')[0];
    const resp = routes[pathOnly] ?? { ok: false, error: 'not mocked: ' + pathOnly };
    return { ok: true, json: async () => resp };
  }));
}

describe('MT5Connector (Phase 2 read-only)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    vi.unstubAllGlobals();
  });

  it('getAccountInfo reads from worker /account_info', async () => {
    setupConnection('mt5-demo-1');
    mockWorker({
      '/account_info': { ok: true, data: { login: 10014308580, server: 'MetaQuotes-Demo', broker: 'MetaQuotes Ltd.', currency: 'GBP', balance: 103512.52, equity: 103512.52, margin: 0, margin_free: 103512.52, leverage: 100, hedging_mode: 'hedging' } },
    });
    const c = new MT5Connector('mt5-demo-1');
    const info = await c.getAccountInfo('mt5-demo-1');
    expect(info).toBeTruthy();
    expect(info!.currency).toBe('GBP');
    expect(info!.cash).toBeCloseTo(103512.52, 2);
  });

  it('getAccountInfo returns optional broker extras when present', async () => {
    setupConnection('mt5-demo-1');
    mockWorker({
      '/account_info': { ok: true, data: {
        login: 10014308580, server: 'MetaQuotes-Demo', broker: 'MetaQuotes Ltd.',
        currency: 'GBP', balance: 103512.52, equity: 103512.52,
        margin: 1000, margin_free: 102512.52, leverage: 100, hedging_mode: 'hedging',
      } },
    });
    const c = new MT5Connector('mt5-demo-1');
    const info = await c.getAccountInfo('mt5-demo-1');
    expect(info).toBeTruthy();
    expect(info!.margin).toBe(1000);
    expect(info!.margin_free).toBeCloseTo(102512.52, 2);
    expect(info!.leverage).toBe(100);
    expect(info!.hedging_mode).toBe('hedging');
    expect(info!.broker_login).toBe('10014308580');
    expect(info!.broker_server).toBe('MetaQuotes-Demo');
  });
  it('getQuote reads bid/ask/last from worker /quote', async () => {
    setupConnection('mt5-demo-1');
    mockWorker({ '/quote': { ok: true, data: { symbol: 'EURUSDm', bid: 1.08, ask: 1.0802, last: 1.0801 } } });
    const c = new MT5Connector('mt5-demo-1');
    const q = await c.getQuote('mt5-demo-1', 'EURUSD');
    expect(q).toEqual({ last: 1.0801, bid: 1.08, ask: 1.0802 });
  });

  it('getPositions maps worker positions to ConnectorPosition', async () => {
    setupConnection('mt5-demo-1');
    mockWorker({
      '/positions': { ok: true, data: [{ ticket: 111222, symbol: 'EURUSDm', side: 'long', qty: 0.5, avgPrice: 1.078, stopLoss: 1.07, takeProfit: 1.09, profit: 45.2, openedAt: '2026-01-01T10:00:00Z' }] },
    });
    const c = new MT5Connector('mt5-demo-1');
    const pos = await c.getPositions('mt5-demo-1');
    expect(pos.length).toBe(1);
    expect(pos[0].symbol).toBe('EURUSDm');
    expect(pos[0].brokerPositionId).toBe('111222');
    expect(pos[0].side).toBe('long');
  });

  it('placeOrder returns "not enabled" and does NOT hit worker', async () => {
    setupConnection('mt5-demo-1');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'x', symbol: 'EURUSD', side: 'BUY', type: 'MARKET', qty: 0.1 }, null as any);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('not enabled');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('getHealth returns connected when worker /health says connected', async () => {
    setupConnection('mt5-demo-1');
    mockWorker({ '/health': { ok: true, connected: true, login: 10014308580, server: 'MetaQuotes-Demo' } });
    const c = new MT5Connector('mt5-demo-1');
    const h = await c.getHealth('mt5-demo-1');
    expect(h.status).toBe('connected');
  });

  it('getHealth returns disconnected when worker unreachable', async () => {
    setupConnection('mt5-demo-1');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
    const c = new MT5Connector('mt5-demo-1');
    const h = await c.getHealth('mt5-demo-1');
    expect(h.status).toBe('disconnected');
  });

  it('getAccountInfo returns null when worker unreachable', async () => {
    setupConnection('mt5-demo-1');
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('ECONNREFUSED'); }));
    const c = new MT5Connector('mt5-demo-1');
    const info = await c.getAccountInfo('mt5-demo-1');
    expect(info).toBeNull();
  });

  it('no connection configured -> getAccountInfo returns null', async () => {
    const c = new MT5Connector('mt5-nonexistent');
    const info = await c.getAccountInfo('mt5-nonexistent');
    expect(info).toBeNull();
  });
});