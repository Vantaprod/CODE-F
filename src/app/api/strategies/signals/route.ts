import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/server/db';
import { requireAuth } from '@/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.error }, { status: 401 });

  try {
    const db = getDb();
    const url = new URL(req.url);
    const deploymentId = url.searchParams.get('deploymentId');
    const limitRaw = Number(url.searchParams.get('limit') ?? '200');
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 1000) : 200;

    let rows: unknown[];
    if (deploymentId) {
      rows = db
        .prepare('SELECT * FROM strategy_signals WHERE deployment_id = ? ORDER BY at DESC LIMIT ?')
        .all(deploymentId, limit);
    } else {
      rows = db.prepare('SELECT * FROM strategy_signals ORDER BY at DESC LIMIT ?').all(limit);
    }

    return NextResponse.json({ ok: true, data: { signals: rows } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}