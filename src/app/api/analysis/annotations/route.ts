import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { requireAuth } from '@/server/auth';
import { ensureAuxTables } from '@/server/aux-tables';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const url = new URL(req.url);
  const symbol = url.searchParams.get('symbol');
  const tf = url.searchParams.get('tf');
  const db = getDb();
    ensureAuxTables(db);
  let rows: any[];
  if (symbol && tf) {
    rows = db.prepare('SELECT * FROM chart_annotations WHERE symbol = ? AND tf = ? ORDER BY created_at DESC LIMIT 200').all(symbol.toUpperCase(), tf);
  } else if (symbol) {
    rows = db.prepare('SELECT * FROM chart_annotations WHERE symbol = ? ORDER BY created_at DESC LIMIT 200').all(symbol.toUpperCase());
  } else {
    rows = db.prepare('SELECT * FROM chart_annotations ORDER BY created_at DESC LIMIT 200').all();
  }
  return NextResponse.json({ ok: true, data: { annotations: rows } });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const symbol = String((body as any).symbol ?? '').toUpperCase();
    const tf = String((body as any).tf ?? '1h');
    const kind = String((body as any).kind ?? 'note');
    const label = String((body as any).label ?? 'Annotation');
    const price1 = Number((body as any).price1 ?? 0);
    const price2 = (body as any).price2 != null ? Number((body as any).price2) : null;
    if (!symbol) return NextResponse.json({ ok: false, error: 'symbol is required' }, { status: 400 });
    const db = getDb();
    ensureAuxTables(db);
    const id = 'cn-' + crypto.randomBytes(6).toString('hex');
    db.prepare(
      'INSERT INTO chart_annotations (id, symbol, tf, kind, label, price1, price2, time1, time2, color, confidence, strategy, meta_json, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      id, symbol, tf, kind, label, price1, price2,
      (body as any).time1 != null ? String((body as any).time1) : null,
      (body as any).time2 != null ? String((body as any).time2) : null,
      (body as any).color ?? '#38bdf8',
      (body as any).confidence != null ? Number((body as any).confidence) : null,
      (body as any).strategy ?? 'manual',
      JSON.stringify({}), new Date().toISOString(), auth.actor,
    );
    return NextResponse.json({ ok: true, data: { id } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}