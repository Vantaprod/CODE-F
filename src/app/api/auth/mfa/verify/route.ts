import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getMfaSecret, enableMfa } from '@/server/mfa';
import { verifyTotp } from '@/server/totp';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const code = String((body as any).code ?? '').trim();
    if (!code) {
      return NextResponse.json({ ok: false, error: 'Code required' }, { status: 400 });
    }
    const secret = getMfaSecret();
    if (!secret) {
      return NextResponse.json({ ok: false, error: 'MFA not set up — run setup first' }, { status: 400 });
    }
    if (!verifyTotp(secret, code)) {
      logAudit({ category: 'SYSTEM', actor: auth.actor, action: 'MFA_VERIFY_FAILED', outcome: 'REJECTED' });
      return NextResponse.json({ ok: false, error: 'Invalid code — check the time on your authenticator device' }, { status: 401 });
    }
    enableMfa();
    logAudit({ category: 'SYSTEM', actor: auth.actor, action: 'MFA_ENABLED', outcome: 'OK' });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}