import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { requireAuth, requireRole } from '@/server/auth';
import { getDb } from '@/server/db';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const db = getDb();
  const rows = db.prepare(
    'SELECT id, account_id, canonical_symbol, broker_symbol, created_at, updated_at FROM symbol_mappings WHERE account_id = ? ORDER BY canonical_symbol'
  ).all(params.id);
  return NextResponse.json({ ok: true, data: rows });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json();
    const canonical = String(body.canonical_symbol ?? '').trim().toUpperCase();
    const broker = String(body.broker_symbol ?? '').trim();
    if (!canonical || !broker) {
      return NextResponse.json({ ok: false, error: 'canonical_symbol and broker_symbol required' }, { status: 400 });
    }
    const db = getDb();
    const now = new Date().toISOString();
    const existing = db.prepare('SELECT id FROM symbol_mappings WHERE account_id = ? AND canonical_symbol = ?').get(params.id, canonical) as any;
    if (existing) {
      db.prepare('UPDATE symbol_mappings SET broker_symbol = ?, updated_at = ? WHERE id = ?').run(broker, now, existing.id);
    } else {
      db.prepare(
        'INSERT INTO symbol_mappings (id, account_id, canonical_symbol, broker_symbol, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
      ).run('sm-' + crypto.randomUUID(), params.id, canonical, broker, now, now);
    }
    logAudit({
      category: 'BROKER',
      actor: auth.actor,
      action: 'SYMBOL_MAPPING_SAVED',
      target: params.id,
      detail: { canonical, broker },
      outcome: 'OK',
    });
    const rows = db.prepare(
      'SELECT id, account_id, canonical_symbol, broker_symbol, created_at, updated_at FROM symbol_mappings WHERE account_id = ? ORDER BY canonical_symbol'
    ).all(params.id);
    return NextResponse.json({ ok: true, data: rows });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const canonical = String(req.nextUrl.searchParams.get('canonical') ?? '').trim().toUpperCase();
    if (!canonical) return NextResponse.json({ ok: false, error: 'canonical query param required' }, { status: 400 });
    const db = getDb();
    db.prepare('DELETE FROM symbol_mappings WHERE account_id = ? AND canonical_symbol = ?').run(params.id, canonical);
    logAudit({
      category: 'BROKER',
      actor: auth.actor,
      action: 'SYMBOL_MAPPING_DELETED',
      target: params.id,
      detail: { canonical },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}