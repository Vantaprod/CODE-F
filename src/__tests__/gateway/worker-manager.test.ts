import { describe, it, expect, beforeEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { startWorker, stopWorker } from '@/server/brokers/worker-manager';
import { resetDb, seedAccount } from '../helpers/db';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

import { spawn } from 'node:child_process';
const spawnMock = spawn as unknown as ReturnType<typeof vi.fn>;

function setupBrokerConnection(accountId: string, secret: string, pid?: number) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)"
  ).run(accountId, now, now);
  const encPw = encryptSecret('demo-password');
  const encWs = encryptSecret(secret);
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at, worker_pid, worker_started_at)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, 'unconfigured', NULL, NULL, NULL, ?, ?, ?, ?)
  `).run(accountId, encPw, encWs, now, now, pid ?? null, pid ? now : null);
}

describe('worker-manager (Phase 2b)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    spawnMock.mockReset();
    const fakeChild: any = new EventEmitter();
    fakeChild.pid = 4242;
    fakeChild.unref = vi.fn();
    spawnMock.mockReturnValue(fakeChild);
  });

  it('startWorker spawns python with decrypted secret and stores PID', () => {
    const secret = 'b'.repeat(64);
    setupBrokerConnection('mt5-demo-1', secret);

    const r = startWorker('mt5-demo-1', 'local-user');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pid).toBe(4242);

    expect(spawnMock).toHaveBeenCalledTimes(1);
    const [cmd, args] = spawnMock.mock.calls[0];
    expect(cmd).toBe('python');
    expect(args).toContain('--port');
    expect(args[args.indexOf('--port') + 1]).toBe('3105');
    expect(args).toContain('--secret');
    expect(args[args.indexOf('--secret') + 1]).toBe(secret);

    const db = getDb();
    const row = db.prepare('SELECT worker_pid, worker_status FROM account_connections WHERE account_id = ?').get('mt5-demo-1') as any;
    expect(row.worker_pid).toBe(4242);
    expect(row.worker_status).toBe('starting');
  });

  it('startWorker returns alreadyRunning when PID is alive', () => {
    setupBrokerConnection('mt5-demo-1', 'b'.repeat(64), 4242);
    const killSpy = vi.spyOn(process, 'kill').mockImplementation((() => true) as any);
    try {
      const r = startWorker('mt5-demo-1', 'local-user');
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.alreadyRunning).toBe(true);
      expect(spawnMock).not.toHaveBeenCalled();
    } finally {
      killSpy.mockRestore();
    }
  });

  it('stopWorker clears PID and marks disconnected', () => {
    setupBrokerConnection('mt5-demo-1', 'b'.repeat(64), 4242);
    const killSpy = vi.spyOn(process, 'kill').mockImplementation((() => true) as any);
    try {
      const r = stopWorker('mt5-demo-1', 'local-user');
      expect(r.ok).toBe(true);
      const db = getDb();
      const row = db.prepare('SELECT worker_pid, worker_status FROM account_connections WHERE account_id = ?').get('mt5-demo-1') as any;
      expect(row.worker_pid).toBeNull();
      expect(row.worker_status).toBe('disconnected');
    } finally {
      killSpy.mockRestore();
    }
  });
});