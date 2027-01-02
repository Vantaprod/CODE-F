import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { startWorker, getWorkerLogPath } from '@/server/brokers/worker-manager';
import { resetDb, seedAccount } from '../helpers/db';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

import { spawn } from 'node:child_process';
const spawnMock = spawn as unknown as ReturnType<typeof vi.fn>;

function setupConnection(accountId: string, endpoint = 'http://127.0.0.1:3105') {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)"
  ).run(accountId, now, now);
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at, worker_pid, worker_started_at, worker_port)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, ?, ?, NULL, 'unconfigured', NULL, NULL, NULL, ?, ?, NULL, NULL, NULL)
  `).run(accountId, encryptSecret('pw'), endpoint, encryptSecret('f'.repeat(64)), now, now);
}

describe('worker-manager port allocation (Phase 3a)', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    spawnMock.mockReset();
    const fakeChild: any = new EventEmitter();
    fakeChild.pid = 4242;
    fakeChild.unref = vi.fn();
    spawnMock.mockReturnValue(fakeChild);
    try { fs.unlinkSync(getWorkerLogPath('acct-a')); } catch {}
    try { fs.unlinkSync(getWorkerLogPath('acct-b')); } catch {}
  });
  afterEach(() => {
    try { fs.unlinkSync(getWorkerLogPath('acct-a')); } catch {}
    try { fs.unlinkSync(getWorkerLogPath('acct-b')); } catch {}
    vi.restoreAllMocks();
  });

  it('first startWorker takes port 3105 as configured', () => {
    setupConnection('acct-a');
    vi.spyOn(process, 'kill').mockImplementation((() => true) as any);
    const r = startWorker('acct-a', 'local-user');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.endpoint).toBe('http://127.0.0.1:3105');
    const args = spawnMock.mock.calls[0][1] as string[];
    expect(args[args.indexOf('--port') + 1]).toBe('3105');
    const row = getDb().prepare('SELECT worker_port, worker_endpoint FROM account_connections WHERE account_id = ?').get('acct-a') as any;
    expect(row.worker_port).toBe(3105);
  });

  it('second startWorker on a conflicting port auto-allocates next free port', () => {
    setupConnection('acct-a');
    setupConnection('acct-b');
    // Both point to 3105; no live PIDs yet
    vi.spyOn(process, 'kill').mockImplementation((() => true) as any);

    // Start A first -> gets 3105
    const rA = startWorker('acct-a', 'local-user');
    expect(rA.ok).toBe(true);
    if (!rA.ok) return;
    expect(rA.endpoint).toBe('http://127.0.0.1:3105');

    // Start B -> sees A claiming 3105 with live PID 4242 -> allocates 3106
    const rB = startWorker('acct-b', 'local-user');
    expect(rB.ok).toBe(true);
    if (!rB.ok) return;
    expect(rB.endpoint).toBe('http://127.0.0.1:3106');
    const argsB = spawnMock.mock.calls[1][1] as string[];
    expect(argsB[argsB.indexOf('--port') + 1]).toBe('3106');

    const rowB = getDb().prepare('SELECT worker_port, worker_endpoint FROM account_connections WHERE account_id = ?').get('acct-b') as any;
    expect(rowB.worker_port).toBe(3106);
    expect(rowB.worker_endpoint).toBe('http://127.0.0.1:3106');
  });
});