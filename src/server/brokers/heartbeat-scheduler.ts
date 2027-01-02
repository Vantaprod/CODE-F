import { getDb } from '../db';
import { getConnector } from './registry';
import { syncBrokerPositions } from './position-sync';
import { reconcileBrokerOrders } from './order-reconcile';

let intervalId: ReturnType<typeof setInterval> | null = null;
const DEFAULT_INTERVAL_MS = 30_000;

export interface HeartbeatTickResult {
  polled: number;
  updated: number;
  errors: number;
  synced: number;
}

/**
 * One tick: for each connection with a worker_pid, probe /health and persist
 * worker_status / last_heartbeat_at / last_error. Skips connections without
 * a live worker PID.
 */
export async function runHeartbeatTick(): Promise<HeartbeatTickResult> {
  const db = getDb();
  const rows = db.prepare(
    'SELECT account_id FROM account_connections WHERE worker_pid IS NOT NULL'
  ).all() as Array<{ account_id: string }>;
  const autoSync = process.env.CODEF_AUTO_SYNC_POSITIONS === 'true';
  let polled = 0, updated = 0, errors = 0, synced = 0;
  for (const r of rows) {
    polled++;
    try {
      const connector = getConnector(r.account_id);
      const h = await connector.getHealth(r.account_id);
      const now = new Date().toISOString();
      db.prepare(
        'UPDATE account_connections SET worker_status = ?, last_heartbeat_at = ?, last_error = ?, updated_at = ? WHERE account_id = ?'
      ).run(h.status, now, h.detail ?? null, now, r.account_id);
      updated++;

      // Phase 3d: opt-in position auto-sync. Fires only when the worker is
      // connected and CODEF_AUTO_SYNC_POSITIONS=true. Degraded / disconnected
      // states never trigger sync (safety: vanished positions must not be
      // marked CLOSED because the worker is unreachable).
      if (autoSync && h.status === 'connected') {
        try {
          const sync = await syncBrokerPositions(r.account_id, 'heartbeat');
          if (sync.ok) synced++;
          try { await reconcileBrokerOrders(r.account_id, 'heartbeat'); } catch {}
        } catch (e) {
          console.error('[heartbeat] auto-sync failed for ' + r.account_id + ':', e);
        }
      }
    } catch (e) {
      errors++;
      try {
        const now = new Date().toISOString();
        db.prepare(
          'UPDATE account_connections SET last_error = ?, updated_at = ? WHERE account_id = ?'
        ).run('heartbeat error: ' + String(e), now, r.account_id);
      } catch {}
    }
  }
  return { polled, updated, errors, synced };
}

/**
 * Start the background heartbeat scheduler. Idempotent — safe to call repeatedly.
 * Skipped under Vitest (process.env.VITEST) and when CODEF_DISABLE_HEARTBEAT=true.
 */
export function startHeartbeatScheduler(intervalMs = DEFAULT_INTERVAL_MS): void {
  if (intervalId) return;
  if (process.env.VITEST) return;
  if (process.env.CODEF_DISABLE_HEARTBEAT === 'true') return;
  intervalId = setInterval(() => { void runHeartbeatTick(); }, intervalMs);
  if (typeof intervalId.unref === 'function') intervalId.unref();
  console.log('[heartbeat] scheduler started (' + Math.round(intervalMs / 1000) + 's interval)');
}

export function stopHeartbeatScheduler(): void {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
}