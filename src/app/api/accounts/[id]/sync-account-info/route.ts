import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import { getDb } from '@/server/db';
import { getConnector } from '@/server/brokers/registry';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const connector: any = getConnector(params.id);
    const info = await connector.getAccountInfo(params.id);
    if (!info) {
      const h = typeof connector.getHealth === 'function' ? await connector.getHealth(params.id) : null;
      return NextResponse.json(
        { ok: false, error: 'account_info unavailable', detail: h?.detail ?? null },
        { status: 503 }
      );
    }
    const db = getDb();
    const existing = db.prepare('SELECT id, peak_equity FROM accounts WHERE id = ?').get(params.id) as any;
    if (!existing) {
      return NextResponse.json({ ok: false, error: 'account not found: ' + params.id }, { status: 404 });
    }
    const now = new Date().toISOString();
    const newPeak = Math.max(Number(existing.peak_equity ?? 0), Number(info.equity ?? info.cash ?? 0));
    db.prepare(
      'UPDATE accounts SET cash = ?, peak_equity = ?, updated_at = ? WHERE id = ?'
    ).run(Number(info.cash ?? 0), newPeak, now, params.id);

    try {
      logAudit({
        category: 'BROKER',
        actor: auth.actor,
        action: 'ACCOUNT_INFO_SYNCED',
        target: params.id,
        detail: {
          cash: info.cash,
          equity: info.equity,
          peak_equity: newPeak,
          margin: info.margin ?? null,
          leverage: info.leverage ?? null,
        },
        outcome: 'OK',
      });
    } catch {}

    return NextResponse.json({ ok: true, data: { ...info, peak_equity: newPeak } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}