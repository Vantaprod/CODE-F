import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db';
import { decryptSecret } from '../vault';
import { logAudit } from '../audit';
import { startHeartbeatScheduler } from './heartbeat-scheduler';

export type WorkerStartResult =
  | { ok: true; pid: number; endpoint: string; alreadyRunning?: boolean; logPath: string }
  | { ok: false; error: string };

function getRow(accountId: string): any {
  const db = getDb();
  return db.prepare('SELECT * FROM account_connections WHERE account_id = ?').get(accountId) as any;
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function parsePort(endpoint: string): { host: string; port: number } | null {
  try {
    const u = new URL(endpoint);
    const port = u.port ? Number(u.port) : (u.protocol === 'https:' ? 443 : 80);
    return { host: u.hostname, port };
  } catch { return null; }
}

function killPid(pid: number): void {
  if (!isPidAlive(pid)) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(pid, 'SIGTERM');
    }
  } catch {}
}

export function getWorkerLogPath(accountId: string): string {
  const dir = path.join(process.cwd(), 'data', 'workers');
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const safe = accountId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(dir, `${safe}.log`);
}

export function readWorkerLog(accountId: string, tailLines = 200): string {
  const p = getWorkerLogPath(accountId);
  if (!fs.existsSync(p)) return '';
  const raw = fs.readFileSync(p, 'utf8');
  const lines = raw.split(/\r?\n/);
  if (lines.length <= tailLines) return raw;
  return lines.slice(-tailLines).join('\n');
}

const restartState = new Map<string, { attempts: number; lastAt: number }>();
const MAX_RESTART_ATTEMPTS = 3;
const RESTART_BACKOFF_MS = [2000, 5000, 15000];
function allocatePortForNewWorker(excludeAccountId: string): number {
  const db = getDb();
  const rows = db.prepare(
    "SELECT worker_port, worker_pid FROM account_connections WHERE worker_port IS NOT NULL AND worker_pid IS NOT NULL AND account_id != ?"
  ).all(excludeAccountId) as Array<{ worker_port: number; worker_pid: number }>;
  const used = new Set<number>();
  for (const r of rows) {
    if (isPidAlive(Number(r.worker_pid))) used.add(Number(r.worker_port));
  }
  let p = 3105;
  while (used.has(p) && p < 3200) p++;
  return p;
}
export function startWorker(accountId: string, actor: string): WorkerStartResult {
  const db = getDb();
  const row = getRow(accountId);
  if (!row) return { ok: false, error: 'No broker connection configured for account ' + accountId };
  if (actor !== 'auto-restart') restartState.delete(accountId);

  const existingPid = row.worker_pid ? Number(row.worker_pid) : null;
  if (existingPid && isPidAlive(existingPid)) {
    return { ok: true, pid: existingPid, endpoint: row.worker_endpoint, alreadyRunning: true, logPath: getWorkerLogPath(accountId) };
  }

  const parsed = parsePort(String(row.worker_endpoint || ''));
  if (!parsed) return { ok: false, error: 'Invalid worker_endpoint: ' + row.worker_endpoint };
  if (parsed.host !== '127.0.0.1' && parsed.host !== 'localhost') {
    return { ok: false, error: 'Worker spawn only supported for localhost endpoints (got ' + parsed.host + ')' };
  }

  // Auto port allocation: if the requested port is claimed by another
  // connection with a live worker_pid, allocate the next free port from 3105.
  let finalPort = parsed.port;
  const conflict = db.prepare(
    "SELECT account_id, worker_pid FROM account_connections WHERE worker_port = ? AND account_id != ? AND worker_pid IS NOT NULL"
  ).get(finalPort, accountId) as any;
  if (conflict && isPidAlive(Number(conflict.worker_pid))) {
    const nextPort = allocatePortForNewWorker(accountId);
    console.log('[worker-manager] port ' + finalPort + ' claimed by ' + conflict.account_id + ' (pid ' + conflict.worker_pid + '); allocating ' + nextPort + ' for ' + accountId);
    finalPort = nextPort;
  }

  let secret: string;
  try { secret = decryptSecret(row.worker_secret_ref); }
  catch (e: any) { return { ok: false, error: 'Failed to decrypt worker secret: ' + String(e?.message ?? e) }; }

  const scriptPath = process.env.CODEF_WORKER_SCRIPT || path.join(process.cwd(), 'src', 'workers', 'mt5_worker.py');
  if (!fs.existsSync(scriptPath)) return { ok: false, error: 'Worker script not found: ' + scriptPath };

  const python = process.env.CODEF_WORKER_PYTHON || 'python';
  const args = [scriptPath, '--port', String(finalPort), '--secret', secret];

  // Phase 3b: MT5 credentials go via env (not argv) so each worker can log
  // into its own account via mt5.initialize(path, login, password, server).
  let brokerPassword = '';
  try { brokerPassword = decryptSecret(row.encrypted_password_ref); } catch {}
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    MT5_LOGIN: String(row.broker_login ?? ''),
    MT5_PASSWORD: brokerPassword,
    MT5_SERVER: String(row.broker_server ?? ''),
    MT5_TERMINAL_PATH: String(row.terminal_path ?? ''),
  };

  const logPath = getWorkerLogPath(accountId);
  let logFd: number;
  try { logFd = fs.openSync(logPath, 'w'); }
  catch (e: any) { return { ok: false, error: 'Failed to open worker log file: ' + String(e?.message ?? e) }; }

  let child: ChildProcess;
  try {
    child = spawn(python, args, {
      cwd: process.cwd(),
      env: childEnv,
      stdio: ['ignore', logFd, logFd],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
  } catch (e: any) {
    try { fs.closeSync(logFd); } catch {}
    return { ok: false, error: 'Failed to spawn worker: ' + String(e?.message ?? e) };
  }

  try { fs.closeSync(logFd); } catch {}

  const pid = child.pid ?? 0;
  if (!pid) return { ok: false, error: 'Worker process did not return a PID' };

  if (process.platform !== 'win32') child.unref();

  child.on('error', (err: any) => {
    try {
      const now = new Date().toISOString();
      getDb().prepare(
        "UPDATE account_connections SET worker_status = 'disconnected', worker_pid = NULL, last_error = ?, updated_at = ? WHERE account_id = ? AND worker_pid = ?"
      ).run('spawn error: ' + String(err?.message ?? err), now, accountId, pid);
    } catch {}
  });

  child.on('exit', (code, signal) => {
    try {
      const db2 = getDb();
      const cur = db2.prepare('SELECT worker_pid FROM account_connections WHERE account_id = ?').get(accountId) as any;
      if (cur && Number(cur.worker_pid) === pid) {
        const now = new Date().toISOString();
        const err = code !== 0 ? ('worker exited with code ' + code + (signal ? ' signal ' + signal : '')) : null;
        db2.prepare(
          "UPDATE account_connections SET worker_status = 'disconnected', worker_pid = NULL, last_error = COALESCE(?, last_error), updated_at = ? WHERE account_id = ?"
        ).run(err, now, accountId);

        // Phase 3b: auto-restart on crash (nonzero exit) with backoff, unless
        // stopped manually (stopWorker clears restartState before killing).
        if (code !== 0 && process.env.CODEF_DISABLE_AUTO_RESTART !== 'true') {
          const st = restartState.get(accountId) ?? { attempts: 0, lastAt: 0 };
          if (Date.now() - st.lastAt > 60_000) st.attempts = 0;
          if (st.attempts < MAX_RESTART_ATTEMPTS) {
            const delay = RESTART_BACKOFF_MS[st.attempts] ?? 15000;
            st.attempts++;
            st.lastAt = Date.now();
            restartState.set(accountId, st);
            console.log('[worker-manager] auto-restart scheduled for ' + accountId + ' in ' + delay + 'ms (attempt ' + st.attempts + '/' + MAX_RESTART_ATTEMPTS + ')');
            setTimeout(() => {
              try {
                const r = startWorker(accountId, 'auto-restart');
                if (!r.ok) console.error('[worker-manager] auto-restart failed: ' + r.error);
              } catch (e) { console.error('[worker-manager] auto-restart error:', e); }
            }, delay).unref?.();
          } else {
            console.error('[worker-manager] auto-restart exhausted for ' + accountId + '; manual start required');
            restartState.delete(accountId);
          }
        }
      }
    } catch {}
  });

  const now = new Date().toISOString();
  const endpointFinal = 'http://127.0.0.1:' + finalPort;
  db.prepare(
    "UPDATE account_connections SET worker_pid = ?, worker_started_at = ?, worker_status = 'starting', worker_port = ?, worker_endpoint = ?, last_error = NULL, updated_at = ? WHERE account_id = ?"
  ).run(pid, now, finalPort, endpointFinal, now, accountId);

  try {
    logAudit({
      category: 'BROKER',
      actor,
      action: 'WORKER_STARTED',
      target: accountId,
      detail: { pid, endpoint: row.worker_endpoint, logPath },
      outcome: 'OK',
    });
  } catch {}

  try { startHeartbeatScheduler(); } catch {}
  return { ok: true, pid, endpoint: endpointFinal, logPath };
}

export function stopWorker(accountId: string, actor: string): { ok: boolean; error?: string; pid?: number } {
  const db = getDb();
  const row = getRow(accountId);
  if (!row) return { ok: false, error: 'No broker connection configured for account ' + accountId };

  restartState.delete(accountId);
  const pid = row.worker_pid ? Number(row.worker_pid) : null;
  if (pid) killPid(pid);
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