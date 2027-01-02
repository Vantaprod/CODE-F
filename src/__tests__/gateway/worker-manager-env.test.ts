import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { startWorker, getWorkerLogPath } from '@/server/brokers/worker-manager';
import { resetDb, seedAccount } from '../helpers/db';

process.env.CODEF_DISABLE_AUTO_RESTART = 'true';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

import { spawn } from 'node:child_process';
const spawnMock = spawn as unknown as ReturnType<typeof vi.fn>;

function setupConnection(accountId: string, terminalPath: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)"
  ).run(accountId, now, now);
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, terminal_path, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at, worker_pid, worker_started_at, worker_port)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, ?, 'unconfigured', NULL, NULL, NULL, ?, ?, NULL, NULL, NULL)
  `).run(accountId, encryptSecret('demo-pw'), encryptSecret('h'.repeat(64)), terminalPath, now, now);
}

describe('worker-manager env vars (Phase 3b)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    spawnMock.mockReset();
    const fakeChild: any = new EventEmitter();
    fakeChild.pid = 6363;
    fakeChild.unref = vi.fn();
    spawnMock.mockReturnValue(fakeChild);
    try { fs.unlinkSync(getWorkerLogPath('env-acct')); } catch {}
  });
  afterEach(() => {
    try { fs.unlinkSync(getWorkerLogPath('env-acct')); } catch {}
  });

  it('passes MT5 credentials + terminal_path via env, not argv', () => {
    setupConnection('env-acct', 'C:\\MT5\\terminal64.exe');
    const r = startWorker('env-acct', 'local-user');
    expect(r.ok).toBe(true);

    const call = spawnMock.mock.calls.find((c: any[]) => c[0] === 'python');
    expect(call).toBeTruthy();
    const env = call![2].env as NodeJS.ProcessEnv;
    expect(env.MT5_LOGIN).toBe('10014308580');
    expect(env.MT5_PASSWORD).toBe('demo-pw');
    expect(env.MT5_SERVER).toBe('MetaQuotes-Demo');
    expect(env.MT5_TERMINAL_PATH).toBe('C:\\MT5\\terminal64.exe');

    const args = (call![1] as string[]).join(' ');
    expect(args).not.toContain('demo-pw');
  });

  it('empty terminal_path passes empty string', () => {
    setupConnection('env-acct', '');
    startWorker('env-acct', 'local-user');
    const call = spawnMock.mock.calls.find((c: any[]) => c[0] === 'python');
    const env = call![2].env as NodeJS.ProcessEnv;
    expect(env.MT5_TERMINAL_PATH).toBe('');
  });
});