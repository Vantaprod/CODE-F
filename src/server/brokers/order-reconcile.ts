import { getDb } from '../db';
import { getConnector } from './registry';
import { logAudit } from '../audit';

export interface ReconcileResult {
  ok: boolean;
  checked: number;
  updated: number;
  error?: string;
  detail?: string | null;
}

/**
 * Reconcile broker_orders SUBMITTED/PENDING rows against the broker worker:
 * - ticket in positions -> FILLED
 * - ticket in pending orders -> PENDING
 * - not found after timeout -> FAILED for MARKET, EXPIRED for LIMIT/STOP
 * Only runs when the worker health is connected.
 */
export async function reconcileBrokerOrders(
  accountId: string,
  actor = 'system',
  opts?: { maxAgeMs?: number }
): Promise<ReconcileResult> {
  const db = getDb();
  const rows = db.prepare(
    "SELECT * FROM broker_orders WHERE account_id = ? AND status IN ('SUBMITTED','PENDING') ORDER BY created_at ASC"
  ).all(accountId) as any[];
  if (rows.length === 0) return { ok: true, checked: 0, updated: 0 };

  const connector: any = getConnector(accountId);
  const h = typeof connector.getHealth === 'function' ? await connector.getHealth(accountId) : { status: 'disconnected' };
  if (h.status !== 'connected') {
    return { ok: false, checked: rows.length, updated: 0, error: 'worker not connected', detail: h.detail ?? null };
  }

  const positions = await connector.getPositions(accountId);
  const pending = await connector.getPendingOrders(accountId);
  const posTickets = new Set((positions ?? []).map((p: any) => String(p.brokerPositionId)));
  const pendTickets = new Set((pending ?? []).map((o: any) => String(o.ticket)));

  const now = Date.now();
  const nowIso = new Date().toISOString();
  const maxAge = opts?.maxAgeMs ?? 30_000;
  let updated = 0;

  for (const r of rows) {
    const ticket = r.broker_ticket ? String(r.broker_ticket) : '';
    const ageMs = now - new Date(r.created_at).getTime();
    let newStatus: string | null = null;
    let reason: string | null = null;
    if (ticket && posTickets.has(ticket)) {
      newStatus = 'FILLED';
    } else if (ticket && pendTickets.has(ticket)) {
      newStatus = 'PENDING';
    } else if (ageMs > maxAge) {
      newStatus = r.order_type === 'MARKET' ? 'FAILED' : 'EXPIRED';
      reason = 'not found in broker positions or pending orders after timeout';
    }
    if (newStatus && newStatus !== r.status) {
      db.prepare(
        'UPDATE broker_orders SET status = ?, status_reason = COALESCE(?, status_reason), updated_at = ? WHERE id = ?'
      ).run(newStatus, reason, nowIso, r.id);
      updated++;
    }
  }

  try {
    logAudit({
      category: 'BROKER',
      actor,
      action: 'BROKER_ORDERS_RECONCILED',
      target: accountId,
      detail: { checked: rows.length, updated },
      outcome: 'OK',
    });
  } catch {}

  return { ok: true, checked: rows.length, updated };
}