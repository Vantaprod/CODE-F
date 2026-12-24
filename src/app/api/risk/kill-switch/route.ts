import { NextRequest, NextResponse } from 'next/server';
import { getSetting, setSetting } from '@/server/db';
import { logAudit } from '@/server/audit';
import { requireAuth, requireRole } from '@/server/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const state = getSetting('kill_switch_state') ?? 'ARMED';
  return NextResponse.json({ ok: true, data: { state } });
}

export async function POST(req: NextRequest) {
  const auth = requireRole(req, ['risk_officer', 'admin']);
  if (!auth.ok) return auth.error;
  const actor = auth.actor;
  try {
    const body = await req.json();
    const action = String(body.action ?? '');
    if (action !== 'trigger' && action !== 'clear') {
      return NextResponse.json({ ok: false, error: 'action must be "trigger" or "clear"' }, { status: 400 });
    }
    const prev = getSetting('kill_switch_state') ?? 'ARMED';
    const next = action === 'trigger' ? 'TRIGGERED' : 'ARMED';
    setSetting('kill_switch_state', next);
    logAudit({
      category: 'RISK',
      actor,
      action: action === 'trigger' ? 'KILL_SWITCH_TRIGGERED' : 'KILL_SWITCH_CLEARED',
      target: next,
      detail: { from: prev, to: next },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true, data: { state: next } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}