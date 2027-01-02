import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { startWorker, getWorkerLogPath, readWorkerLog } from '@/server/brokers/worker-manager';
import { resetDb, seedAccount } from '../helpers/db';

process.env.CODEF_DISABLE_AUTO_RESTART = 'true';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

import { spawn } from 'node:child_process';
const spawnMock = spawn as unknown as ReturnType<typeof vi.fn>;

function setupBrokerConnection(accountId: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)"
  ).run(accountId, now, now);
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at, worker_pid, worker_started_at)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, 'unconfigured', NULL, NULL, NULL, ?, ?, NULL, NULL)
  `).run(accountId, encryptSecret('pw'), encryptSecret('d'.repeat(64)), now, now);
  return db;
}

describe('worker-manager logs (Phase 2c)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    spawnMock.mockReset();
    try { fs.unlinkSync(getWorkerLogPath('mt5-demo-1')); } catch {}
  });
  afterEach(() => {
    try { fs.unlinkSync(getWorkerLogPath('mt5-demo-1')); } catch {}
  });

  it('startWorker creates the log file and returns its path', () => {
    setupBrokerConnection('mt5-demo-1');
    const fakeChild: any = new EventEmitter();
    fakeChild.pid = 5151;
    fakeChild.unref = vi.fn();
    spawnMock.mockReturnValue(fakeChild);

    const r = startWorker('mt5-demo-1', 'local-user');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.logPath).toMatch(/mt5-demo-1\.log$/);
    expect(fs.existsSync(r.logPath)).toBe(true);
  });

  it('readWorkerLog returns empty when no log exists', () => {
    expect(readWorkerLog('nonexistent-account')).toBe('');
  });

  it('child exit code != 0 sets last_error and clears pid', async () => {
    setupBrokerConnection('mt5-demo-1');
    const fakeChild: any = new EventEmitter();
    fakeChild.pid = 5151;
    fakeChild.unref = vi.fn();
    spawnMock.mockReturnValue(fakeChild);

    startWorker('mt5-demo-1', 'local-user');
    fakeChild.emit('exit', 1, null);
    await new Promise((r) => setTimeout(r, 10));

    const row = getDb().prepare('SELECT worker_pid, worker_status, last_error FROM account_connections WHERE account_id = ?').get('mt5-demo-1') as any;
    expect(row.worker_pid).toBeNull();
    expect(row.worker_status).toBe('disconnected');
    expect(String(row.last_error)).toContain('code 1');
  });

  it('child exit code 0 clears pid but leaves last_error null', async () => {
    setupBrokerConnection('mt5-demo-1');
    const fakeChild: any = new EventEmitter();
    fakeChild.pid = 5151;
    fakeChild.unref = vi.fn();
    spawnMock.mockReturnValue(fakeChild);

    startWorker('mt5-demo-1', 'local-user');
    fakeChild.emit('exit', 0, null);
    await new Promise((r) => setTimeout(r, 10));

    const row = getDb().prepare('SELECT worker_pid, worker_status, last_error FROM account_connections WHERE account_id = ?').get('mt5-demo-1') as any;
    expect(row.worker_pid).toBeNull();
    expect(row.worker_status).toBe('disconnected');
    expect(row.last_error).toBeNull();
  });

  it('spawn error event sets last_error', async () => {
    setupBrokerConnection('mt5-demo-1');
    const fakeChild: any = new EventEmitter();
    fakeChild.pid = 5151;
    fakeChild.unref = vi.fn();
    spawnMock.mockReturnValue(fakeChild);

    startWorker('mt5-demo-1', 'local-user');
    fakeChild.emit('error', new Error('spawn python ENOENT'));
    await new Promise((r) => setTimeout(r, 10));

    const row = getDb().prepare('SELECT worker_pid, last_error FROM account_connections WHERE account_id = ?').get('mt5-demo-1') as any;
    expect(row.worker_pid).toBeNull();
    expect(String(row.last_error)).toContain('ENOENT');
  });
});