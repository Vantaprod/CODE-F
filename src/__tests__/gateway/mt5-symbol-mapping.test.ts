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
  const encPw = encryptSecret('demo-password');
  const encWs = encryptSecret('c'.repeat(64));
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, 'unconfigured', NULL, NULL, NULL, ?, ?)
  `).run(accountId, encPw, encWs, now, now);
  return db;
}

describe('MT5Connector symbol mapping (Phase 2b)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    vi.unstubAllGlobals();
  });

  it('getQuote resolves canonical symbol to broker symbol when mapping exists', async () => {
    const db = setupConnection('mt5-demo-1');
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO symbol_mappings (id, account_id, canonical_symbol, broker_symbol, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('sm-1', 'mt5-demo-1', 'EURUSD', 'EURUSDm', now, now);

    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      json: async () => ({ ok: true, data: { bid: 1.08, ask: 1.0802, last: 1.0801 } }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const c = new MT5Connector('mt5-demo-1');
    const q = await c.getQuote('mt5-demo-1', 'EURUSD');
    expect(q).toEqual({ last: 1.0801, bid: 1.08, ask: 1.0802 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('symbol=EURUSDm');
  });

  it('getQuote falls back to input symbol when no mapping exists', async () => {
    setupConnection('mt5-demo-1');
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      json: async () => ({ ok: true, data: { bid: 1.08, ask: 1.0802, last: 1.0801 } }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const c = new MT5Connector('mt5-demo-1');
    await c.getQuote('mt5-demo-1', 'GBPUSD');
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('symbol=GBPUSD');
  });
});