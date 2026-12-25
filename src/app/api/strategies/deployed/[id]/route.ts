import { NextRequest, NextResponse } from 'next/server';
import { requireRoleOrApiKey } from '@/server/auth';
import { logAudit } from '@/server/audit';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  ctx: { params: { id: string } },
) {
  const auth = requireRoleOrApiKey(req, ['trader', 'admin']);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json();
    const action = String(body.action ?? '');
    const id = ctx.params.id;
    const db = getDb();
    const existing = db.prepare('SELECT * FROM deployed_strategies WHERE id = ?').get(id) as any;
    if (!existing) return NextResponse.json({ ok: false, error: 'Deployment not found' }, { status: 404 });

    if (action === 'pause') {
      if (existing.status !== 'active') {
        return NextResponse.json({ ok: false, error: 'Can only pause active deployments' }, { status: 400 });
      }
      db.prepare('UPDATE deployed_strategies SET status = ?, paused_at = ? WHERE id = ?')
        .run('paused', new Date().toISOString(), id);
      logAudit({ category: 'STRATEGY', actor: auth.actor, action: 'STRATEGY_PAUSED', target: id.slice(0, 8), outcome: 'OK' });
    } else if (action === 'resume') {
      if (existing.status !== 'paused') {
        return NextResponse.json({ ok: false, error: 'Can only resume paused deployments' }, { status: 400 });
      }
      db.prepare('UPDATE deployed_strategies SET status = ?, paused_at = NULL, consecutive_rejections = 0 WHERE id = ?')
        .run('active', id);
      logAudit({ category: 'STRATEGY', actor: auth.actor, action: 'STRATEGY_RESUMED', target: id.slice(0, 8), outcome: 'OK' });
    } else {
      return NextResponse.json({ ok: false, error: 'action must be pause or resume' }, { status: 400 });
    }

    const updated = db.prepare('SELECT * FROM deployed_strategies WHERE id = ?').get(id);
    return NextResponse.json({ ok: true, data: { deployment: updated } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  ctx: { params: { id: string } },
) {
  const auth = requireRoleOrApiKey(req, ['trader', 'admin']);
  if (!auth.ok) return auth.error;
  try {
    const id = ctx.params.id;
    const db = getDb();
    const existing = db.prepare('SELECT * FROM deployed_strategies WHERE id = ?').get(id) as any;
    if (!existing) return NextResponse.json({ ok: false, error: 'Deployment not found' }, { status: 404 });
    db.prepare('UPDATE deployed_strategies SET status = ?, undeployed_at = ? WHERE id = ?')
      .run('undeployed', new Date().toISOString(), id);
    logAudit({ category: 'STRATEGY', actor: auth.actor, action: 'STRATEGY_UNDEPLOYED', target: id.slice(0, 8), outcome: 'OK' });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}