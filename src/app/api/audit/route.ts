import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const limitRaw = Number(req.nextUrl.searchParams.get('limit') ?? '200');
    const limit = Math.min(500, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 200));
    const category = req.nextUrl.searchParams.get('category');
    const db = getDb();
    let rows: unknown[];
    if (category && category !== 'ALL') {
      rows = db.prepare('SELECT * FROM audit_log WHERE category = ? ORDER BY timestamp DESC LIMIT ?').all(category, limit);
    } else {
      rows = db.prepare('SELECT * FROM audit_log ORDER BY timestamp DESC LIMIT ?').all(limit);
    }
    return NextResponse.json({ ok: true, data: { entries: rows } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}