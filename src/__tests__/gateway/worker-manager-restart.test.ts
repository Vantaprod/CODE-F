import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { startWorker, stopWorker, getWorkerLogPath } from '@/server/brokers/worker-manager';
import { resetDb, seedAccount } from '../helpers/db';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

import { spawn } from 'node:child_process';
const spawnMock = spawn as unknown as ReturnType<typeof vi.fn>;

function makeChild(pid: number) {
  const c: any = new EventEmitter();
  c.pid = pid;
  c.unref = vi.fn();
  return c;
}

function setupConnection(accountId: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)"
  ).run(accountId, now, now);
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at, worker_pid, worker_started_at, worker_port)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, 'unconfigured', NULL, NULL, NULL, ?, ?, NULL, NULL, NULL)
  `).run(accountId, encryptSecret('pw'), encryptSecret('k'.repeat(64)), now, now);
}

describe('worker-manager auto-restart (Phase 3b)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    spawnMock.mockReset();
    delete process.env.CODEF_DISABLE_AUTO_RESTART;
    try { fs.unlinkSync(getWorkerLogPath('rs-acct')); } catch {}
  });
  afterEach(() => {
    vi.useRealTimers();
    process.env.CODEF_DISABLE_AUTO_RESTART = 'true';
    try { fs.unlinkSync(getWorkerLogPath('rs-acct')); } catch {}
  });

  it('crash (exit code != 0) schedules auto-restart and spawns a second worker', () => {
    vi.useFakeTimers();
    setupConnection('rs-acct');
    const first = makeChild(7001);
    const second = makeChild(7002);
    spawnMock.mockReturnValueOnce(first).mockReturnValueOnce(second);

    const r1 = startWorker('rs-acct', 'local-user');
    expect(r1.ok).toBe(true);
    expect(spawnMock.mock.calls.filter((c: any[]) => c[0] === 'python').length).toBe(1);

    first.emit('exit', 1, null);
    expect(spawnMock.mock.calls.filter((c: any[]) => c[0] === 'python').length).toBe(1);

    vi.advanceTimersByTime(2000);
    expect(spawnMock.mock.calls.filter((c: any[]) => c[0] === 'python').length).toBe(2);

    const row = getDb().prepare('SELECT worker_pid, worker_status FROM account_connections WHERE account_id = ?').get('rs-acct') as any;
    expect(row.worker_pid).toBe(7002);
    expect(row.worker_status).toBe('starting');
  });

  it('manual stop clears restart state — exit does not spawn another worker', () => {
    vi.useFakeTimers();
    setupConnection('rs-acct');
    const first = makeChild(7001);
    spawnMock.mockReturnValue(first);

    startWorker('rs-acct', 'local-user');
    expect(spawnMock.mock.calls.filter((c: any[]) => c[0] === 'python').length).toBe(1);

    stopWorker('rs-acct', 'local-user');
    first.emit('exit', 1, null);
    vi.advanceTimersByTime(30_000);

    expect(spawnMock.mock.calls.filter((c: any[]) => c[0] === 'python').length).toBe(1);
  });
});