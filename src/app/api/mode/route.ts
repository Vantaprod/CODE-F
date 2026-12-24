import { NextRequest, NextResponse } from 'next/server';
import { getSetting, setSetting } from '@/server/db';
import { logAudit } from '@/server/audit';
import { requireAuth, requireRole } from '@/server/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  return NextResponse.json({ ok: true, data: { mode: getSetting('trading_mode') ?? 'observe' } });
}

export async function POST(req: NextRequest) {
  const auth = requireRole(req, ['risk_officer', 'admin']);
  if (!auth.ok) return auth.error;
  const actor = auth.actor;
  try {
    const body = await req.json();
    const mode = String(body.mode ?? '');
    if (!['observe', 'paper', 'supervised', 'autonomous'].includes(mode)) {
      return NextResponse.json({ ok: false, error: 'Invalid mode' }, { status: 400 });
    }
    const prev = getSetting('trading_mode') ?? 'observe';
    setSetting('trading_mode', mode);
    logAudit({ category: 'MODE', actor, action: 'MODE_CHANGED', target: mode, detail: { from: prev, to: mode }, outcome: 'OK' });
    return NextResponse.json({ ok: true, data: { mode } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}