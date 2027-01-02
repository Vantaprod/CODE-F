import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { runHeartbeatTick } from '@/server/brokers/heartbeat-scheduler';
import { resetDb, seedAccount } from '../helpers/db';

function setupConnection(accountId: string, pid: number | null) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)"
  ).run(accountId, now, now);
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at, worker_pid, worker_started_at, worker_port)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, 'starting', NULL, NULL, NULL, ?, ?, ?, ?, 3105)
  `).run(accountId, encryptSecret('pw'), encryptSecret('g'.repeat(64)), now, now, pid, pid ? now : null);
}

describe('heartbeat scheduler (Phase 3a)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    vi.unstubAllGlobals();
  });

  it('runHeartbeatTick polls only connections with worker_pid and persists status', async () => {
    setupConnection('with-pid', 4242);
    setupConnection('no-pid', null);

    const fetchMock = vi.fn(async (_url: string) => ({
      ok: true,
      json: async () => ({ ok: true, connected: true, login: 10014308580, server: 'MetaQuotes-Demo' }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await runHeartbeatTick();
    expect(res.polled).toBe(1);
    expect(res.updated).toBe(1);
    expect(res.errors).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const row = getDb().prepare('SELECT worker_status, last_heartbeat_at, last_error FROM account_connections WHERE account_id = ?').get('with-pid') as any;
    expect(row.worker_status).toBe('connected');
    expect(row.last_heartbeat_at).toBeTruthy();
    expect(row.last_error).toBeNull();

    const untouched = getDb().prepare('SELECT worker_status, last_heartbeat_at FROM account_connections WHERE account_id = ?').get('no-pid') as any;
    expect(untouched.worker_status).toBe('starting');
    expect(untouched.last_heartbeat_at).toBeNull();
  });

  it('runHeartbeatTick records degraded detail when worker reports not connected', async () => {
    setupConnection('with-pid', 4242);
    vi.stubGlobal('fetch', vi.fn(async (_url: string) => ({
      ok: true,
      json: async () => ({ ok: true, connected: false, error: 'mt5.initialize failed: test detail' }),
    })));
    await runHeartbeatTick();
    const row = getDb().prepare('SELECT worker_status, last_error FROM account_connections WHERE account_id = ?').get('with-pid') as any;
    expect(row.worker_status).toBe('degraded');
    expect(String(row.last_error)).toContain('mt5.initialize failed');
  });
});