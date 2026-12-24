import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, requireRole } from '@/server/auth';
import { getDb } from '@/server/db';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const db = getDb();
    const limits = db.prepare('SELECT * FROM risk_limits ORDER BY id').all();
    const history = db.prepare('SELECT * FROM risk_limit_history ORDER BY id DESC LIMIT 100').all();
    return NextResponse.json({ ok: true, data: { limits, history } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = requireRole(req, ['risk_officer', 'admin']);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json();
    const { id, value } = body;
    if (!id || !Number.isFinite(value)) return NextResponse.json({ ok: false, error: 'id and finite value required' }, { status: 400 });
    if (value < 0) return NextResponse.json({ ok: false, error: 'value must be non-negative' }, { status: 400 });

    const db = getDb();
    const existing = db.prepare('SELECT * FROM risk_limits WHERE id = ?').get(id) as any;
    if (!existing) return NextResponse.json({ ok: false, error: 'Unknown limit' }, { status: 404 });

    const nextVersion = existing.version + 1;
    const now = new Date().toISOString();

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE risk_limits SET value = ?, version = ?, updated_at = ? WHERE id = ?').run(value, nextVersion, now, id);
      db.prepare('INSERT INTO risk_limit_history (limit_id, version, old_value, new_value, user, timestamp) VALUES (?, ?, ?, ?, ?, ?)').run(id, nextVersion, existing.value, value, auth.actor, now);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }

    logAudit({ category: 'LIMIT', actor: auth.actor, action: 'LIMIT_UPDATED', target: id, detail: { oldValue: existing.value, newValue: value, version: nextVersion }, outcome: 'OK' });
    return NextResponse.json({ ok: true, data: { id, value, version: nextVersion } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}