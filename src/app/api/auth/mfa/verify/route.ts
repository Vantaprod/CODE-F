import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getMfaSecretForScope, enableMfaForScope } from '@/server/mfa';
import { resolveActorUserId } from '@/server/users';
import { verifyTotp } from '@/server/totp';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const userId = resolveActorUserId(auth.actor);
  if (userId === undefined) {
    return NextResponse.json({ ok: false, error: 'User not found' }, { status: 401 });
  }
  try {
    const body = await req.json().catch(() => ({}));
    const code = String((body as any).code ?? '').trim();
    if (!code) {
      return NextResponse.json({ ok: false, error: 'Code required' }, { status: 400 });
    }
    const secret = getMfaSecretForScope(userId);
    if (!secret) {
      return NextResponse.json({ ok: false, error: 'MFA not set up - run setup first' }, { status: 400 });
    }
    if (!verifyTotp(secret, code)) {
      logAudit({
        category: 'SYSTEM',
        actor: auth.actor,
        action: 'MFA_VERIFY_FAILED',
        target: userId ? userId.slice(0, 8) : 'legacy',
        outcome: 'REJECTED',
      });
      return NextResponse.json(
        { ok: false, error: 'Invalid code - check the time on your authenticator device' },
        { status: 401 },
      );
    }
    enableMfaForScope(userId);
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'MFA_ENABLED',
      target: userId ? userId.slice(0, 8) : 'legacy',
      detail: { scope: userId ? 'user' : 'legacy' },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}