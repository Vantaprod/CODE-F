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
    const row = db.prepare('SELECT account_id FROM account_connections WHERE account_id = ?').get(params.id) as any;
    if (!row) return NextResponse.json({ ok: false, error: 'no connection for account ' + params.id }, { status: 404 });
    const connector: any = getConnector(params.id);
    if (typeof connector.listSymbols !== 'function') {
      return NextResponse.json({ ok: false, error: 'connector does not support symbol listing' }, { status: 501 });
    }
    const q = req.nextUrl.searchParams.get('q') ?? undefined;
    const res = await connector.listSymbols(params.id, q);
    if (!res) {
      const h = typeof connector.getHealth === 'function' ? await connector.getHealth(params.id) : null;
      return NextResponse.json(
        { ok: false, error: 'worker degraded or unavailable', detail: h?.detail ?? null },
        { status: 503 }
      );
    }
    return NextResponse.json({ ok: true, data: res });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}