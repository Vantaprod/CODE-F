import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getDb } from '@/server/db';
import { getConnector } from '@/server/brokers/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const db = getDb();
    const row = db.prepare('SELECT * FROM account_connections WHERE account_id = ?').get(params.id) as any;
    if (!row) return NextResponse.json({ ok: true, data: { status: 'unconfigured' } });
    const connector = getConnector(params.id);
    const health = await connector.getHealth(params.id);
    const now = new Date().toISOString();
    db.prepare(
      'UPDATE account_connections SET worker_status = ?, last_heartbeat_at = ?, last_error = ?, updated_at = ? WHERE account_id = ?'
    ).run(health.status, now, health.detail ?? null, now, params.id);
    return NextResponse.json({
      ok: true,
      data: {
        status: health.status,
        lastHeartbeat: health.lastHeartbeat ?? now,
        detail: health.detail ?? null,
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}