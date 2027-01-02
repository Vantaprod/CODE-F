import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db';
import { decryptSecret } from '../vault';
import { logAudit } from '../audit';

export type WorkerStartResult =
  | { ok: true; pid: number; endpoint: string; alreadyRunning?: boolean }
  | { ok: false; error: string };

function getRow(accountId: string): any {
  const db = getDb();
  return db.prepare('SELECT * FROM account_connections WHERE account_id = ?').get(accountId) as any;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function parsePort(endpoint: string): { host: string; port: number } | null {
  try {
    const u = new URL(endpoint);
    const port = u.port ? Number(u.port) : (u.protocol === 'https:' ? 443 : 80);
    return { host: u.hostname, port };
  } catch {
    return null;
  }
}

function killPid(pid: number): void {
  if (!isPidAlive(pid)) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {
    // best effort
  }
}

export function startWorker(accountId: string, actor: string): WorkerStartResult {
  const db = getDb();
  const row = getRow(accountId);
  if (!row) return { ok: false, error: 'No broker connection configured for account ' + accountId };

  const existingPid = row.worker_pid ? Number(row.worker_pid) : null;
  if (existingPid && isPidAlive(existingPid)) {
    return { ok: true, pid: existingPid, endpoint: row.worker_endpoint, alreadyRunning: true };
  }

  const parsed = parsePort(String(row.worker_endpoint || ''));
  if (!parsed) return { ok: false, error: 'Invalid worker_endpoint: ' + row.worker_endpoint };
  if (parsed.host !== '127.0.0.1' && parsed.host !== 'localhost') {
    return { ok: false, error: 'Worker spawn only supported for localhost endpoints (got ' + parsed.host + ')' };
  }

  let secret: string;
  try {
    secret = decryptSecret(row.worker_secret_ref);
  } catch (e: any) {
    return { ok: false, error: 'Failed to decrypt worker secret: ' + String(e?.message ?? e) };
  }

  const scriptPath = process.env.CODEF_WORKER_SCRIPT || path.join(process.cwd(), 'src', 'workers', 'mt5_worker.py');
  if (!fs.existsSync(scriptPath)) {
    return { ok: false, error: 'Worker script not found: ' + scriptPath };
  }

  const python = process.env.CODEF_WORKER_PYTHON || 'python';
  const args = [scriptPath, '--port', String(parsed.port), '--secret', secret];

  let child: ChildProcess;
  try {
    child = spawn(python, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'ignore',
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
  } catch (e: any) {
    return { ok: false, error: 'Failed to spawn worker: ' + String(e?.message ?? e) };
  }

  const pid = child.pid ?? 0;
  if (!pid) return { ok: false, error: 'Worker process did not return a PID' };

  if (process.platform !== 'win32') child.unref();

  const now = new Date().toISOString();
  db.prepare(
    "UPDATE account_connections SET worker_pid = ?, worker_started_at = ?, worker_status = 'starting', last_error = NULL, updated_at = ? WHERE account_id = ?"
  ).run(pid, now, now, accountId);

  try {
    logAudit({
      category: 'BROKER',
      actor,
      action: 'WORKER_STARTED',
      target: accountId,
      detail: { pid, endpoint: row.worker_endpoint },
      outcome: 'OK',
    });
  } catch {}

  return { ok: true, pid, endpoint: row.worker_endpoint };
}

export function stopWorker(accountId: string, actor: string): { ok: boolean; error?: string; pid?: number } {
  const db = getDb();
  const row = getRow(accountId);
  if (!row) return { ok: false, error: 'No broker connection configured for account ' + accountId };

  const pid = row.worker_pid ? Number(row.worker_pid) : null;
  if (pid) {
    killPid(pid);
  }
  const now = new Date().toISOString();
  db.prepare(
    "UPDATE account_connections SET worker_pid = NULL, worker_status = 'disconnected', updated_at = ? WHERE account_id = ?"
  ).run(now, accountId);

  try {
    logAudit({
      category: 'BROKER',
      actor,
      action: 'WORKER_STOPPED',
      target: accountId,
      detail: { pid: pid ?? null },
      outcome: 'OK',
    });
  } catch {}

  return { ok: true, pid: pid ?? undefined };
}