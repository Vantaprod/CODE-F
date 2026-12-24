import { NextRequest, NextResponse } from 'next/server';
import { requireAuth, checkPassword } from '@/server/auth';
import { disableMfaForScope } from '@/server/mfa';
import { resolveActorUserId, verifyUserPassword } from '@/server/users';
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
    const password = String((body as any).password ?? '');
    if (!password) {
      return NextResponse.json({ ok: false, error: 'Password required' }, { status: 400 });
    }
    let passwordOk = false;
    if (auth.actor === 'local-user') {
      passwordOk = checkPassword(password);
    } else {
      passwordOk = !!verifyUserPassword(auth.actor, password);
    }
    if (!passwordOk) {
      logAudit({
        category: 'SYSTEM',
        actor: auth.actor,
        action: 'MFA_DISABLE_FAILED',
        target: userId ? userId.slice(0, 8) : 'legacy',
        outcome: 'REJECTED',
      });
      return NextResponse.json({ ok: false, error: 'Invalid password' }, { status: 401 });
    }
    disableMfaForScope(userId);
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'MFA_DISABLED',
      target: userId ? userId.slice(0, 8) : 'legacy',
      detail: { scope: userId ? 'user' : 'legacy' },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}