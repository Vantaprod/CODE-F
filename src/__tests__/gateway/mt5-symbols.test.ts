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
  `).run(accountId, encryptSecret('pw'), encryptSecret('e'.repeat(64)), now, now);
}

describe('MT5Connector.listSymbols (Phase 2d)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    vi.unstubAllGlobals();
  });

  it('queries worker /symbols with q filter', async () => {
    setupConnection('mt5-demo-1');
    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      json: async () => ({ ok: true, data: { count: 2, symbols: ['EURUSDm', 'GBPUSDm'] } }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const c = new MT5Connector('mt5-demo-1');
    const res = await c.listSymbols('mt5-demo-1', 'EUR');
    expect(res).toEqual({ count: 2, symbols: ['EURUSDm', 'GBPUSDm'] });
    expect(String(fetchMock.mock.calls[0][0])).toContain('/symbols?q=EUR');
  });

  it('returns null when worker reports degraded', async () => {
    setupConnection('mt5-demo-1');
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({ ok: false, error: 'mt5 not initialized' }),
    })));
    const c = new MT5Connector('mt5-demo-1');
    const res = await c.listSymbols('mt5-demo-1');
    expect(res).toBeNull();
  });
});