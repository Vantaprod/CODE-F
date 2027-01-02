import { getDb } from '../db';
import { getConnector } from './registry';
import { logAudit } from '../audit';

export interface PositionSyncResult {
  ok: boolean;
  error?: string;
  detail?: string | null;
  account_id: string;
  fetched?: number;
  inserted?: number;
  updated?: number;
  closed?: number;
}

function resolveCanonicalSymbol(accountId: string, brokerSymbol: string): string {
  try {
    const db = getDb();
    const row = db.prepare(
      'SELECT canonical_symbol FROM symbol_mappings WHERE account_id = ? AND broker_symbol = ?'
    ).get(accountId, brokerSymbol) as any;
    if (row?.canonical_symbol) return String(row.canonical_symbol);
  } catch {}
  return brokerSymbol;
}

/**
 * Mirror MT5 open positions into the local positions table (source='mt5').
 * Safety: only runs when worker health is 'connected' — an unreachable worker
 * returns an empty position list and must never mark local rows CLOSED.
 * Positions are never deleted; vanished broker tickets become CLOSED / broker_closed.
 */
export async function syncBrokerPositions(accountId: string, actor: string): Promise<PositionSyncResult> {
  const db = getDb();
  const connRow = db.prepare('SELECT account_id FROM account_connections WHERE account_id = ?').get(accountId) as any;
  if (!connRow) {
    return { ok: false, error: 'No broker connection for account ' + accountId, account_id: accountId };
  }

  const connector: any = getConnector(accountId);
  const health = typeof connector.getHealth === 'function' ? await connector.getHealth(accountId) : { status: 'disconnected' };
  if (health.status !== 'connected') {
    return {
      ok: false,
      error: 'broker worker not connected',
      detail: health.detail ?? null,
      account_id: accountId,
    };
  }

  const brokerPositions = await connector.getPositions(accountId);
  const now = new Date().toISOString();

  const existingRows = db.prepare(
    "SELECT id, broker_position_id, qty, avg_price FROM positions WHERE account_id = ? AND source = 'mt5' AND state IN ('OPEN', 'PARTIALLY_CLOSED')"
  ).all(accountId) as Array<{ id: string; broker_position_id: string | null; qty: number; avg_price: number }>;

  const byBrokerId = new Map<string, { id: string; broker_position_id: string | null; qty: number; avg_price: number }>();
  for (const r of existingRows) {
    if (r.broker_position_id) byBrokerId.set(String(r.broker_position_id), r);
  }

  let inserted = 0;
  let updated = 0;
  let closed = 0;
  const seenBrokerIds = new Set<string>();

  for (const p of brokerPositions) {
    const ticket = p.brokerPositionId ? String(p.brokerPositionId) : null;
    if (!ticket) continue;
    seenBrokerIds.add(ticket);

    const canonical = resolveCanonicalSymbol(accountId, p.symbol);
    const existing = byBrokerId.get(ticket);

    if (existing) {
      const qtyChanged = Math.abs(Number(existing.qty) - Number(p.qty)) > 1e-9;
      const priceChanged = Math.abs(Number(existing.avg_price) - Number(p.avgPrice)) > 1e-9;
      if (qtyChanged || priceChanged) {
        db.prepare('UPDATE positions SET qty = ?, avg_price = ?, updated_at = ? WHERE id = ?')
          .run(Number(p.qty), Number(p.avgPrice), now, existing.id);
        updated++;
      }
    } else {
      const id = 'pos-' + accountId + '-' + ticket;
      const openedAt = String((p as any).openedAt ?? now);
      db.prepare(`
        INSERT INTO positions
        (id, account_id, symbol, side, qty, qty_initial, avg_price, stop_loss, take_profit, state, broker_position_id, source, strategy_id, opened_at, updated_at, closed_at, close_reason)
        VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 'OPEN', ?, 'mt5', NULL, ?, ?, NULL, NULL)
      `).run(id, accountId, canonical, p.side === 'short' ? 'short' : 'long', Number(p.qty), Number(p.qty), Number(p.avgPrice), ticket, openedAt, now);
      inserted++;
    }
  }

  for (const r of existingRows) {
    const ticket = r.broker_position_id ? String(r.broker_position_id) : null;
    if (!ticket) continue;
    if (!seenBrokerIds.has(ticket)) {
      db.prepare(
        "UPDATE positions SET state = 'CLOSED', closed_at = ?, close_reason = 'broker_closed', updated_at = ? WHERE id = ?"
      ).run(now, now, r.id);
      closed++;
    }
  }

  try {
    logAudit({
      category: 'BROKER',
      actor,
      action: 'POSITIONS_SYNCED',
      target: accountId,
      detail: { fetched: brokerPositions.length, inserted, updated, closed },
      outcome: 'OK',
    });
  } catch {}

  return { ok: true, account_id: accountId, fetched: brokerPositions.length, inserted, updated, closed };
}