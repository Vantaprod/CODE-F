import { NextRequest, NextResponse } from 'next/server';
import { getSetting, setSetting } from '@/server/db';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ ok: true, data: { mode: getSetting('trading_mode') ?? 'observe' } });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const mode = String(body.mode ?? '');
    if (!['observe', 'paper', 'supervised', 'autonomous'].includes(mode)) {
      return NextResponse.json({ ok: false, error: 'Invalid mode' }, { status: 400 });
    }
    const prev = getSetting('trading_mode') ?? 'observe';
    setSetting('trading_mode', mode);
    logAudit({ category: 'MODE', actor: 'local-user', action: 'MODE_CHANGED', target: mode, detail: { from: prev, to: mode }, outcome: 'OK' });
    return NextResponse.json({ ok: true, data: { mode } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}