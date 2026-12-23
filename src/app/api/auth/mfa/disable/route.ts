import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, checkPassword } from '@/server/auth';
import { disableMfa } from '@/server/mfa';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const password = String((body as any).password ?? '');
    if (!password) {
      return NextResponse.json({ ok: false, error: 'Password required' }, { status: 400 });
    }
    if (!checkPassword(password)) {
      logAudit({ category: 'SYSTEM', actor: auth.actor, action: 'MFA_DISABLE_FAILED', outcome: 'REJECTED' });
      return NextResponse.json({ ok: false, error: 'Invalid password' }, { status: 401 });
    }
    disableMfa();
    logAudit({ category: 'SYSTEM', actor: auth.actor, action: 'MFA_DISABLED', outcome: 'OK' });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}