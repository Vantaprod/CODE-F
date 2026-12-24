import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import {
  resolveActorUserId, verifyUserPassword, updateUserPassword,
} from '@/server/users';
import { revokeAllExcept } from '@/server/sessions';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  if (auth.actor === 'local-user') {
    return NextResponse.json(
      { ok: false, error: 'Password change is not available in env single-user mode. Set CODEF_AUTH_PASSWORD_HASH instead.' },
      { status: 400 },
    );
  }
  const userId = resolveActorUserId(auth.actor);
  if (userId === undefined) {
    return NextResponse.json({ ok: false, error: 'User not found' }, { status: 401 });
  }
  if (!userId) {
    return NextResponse.json({ ok: false, error: 'Password change not applicable' }, { status: 400 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const currentPassword = String((body as any).currentPassword ?? '');
    const newPassword = String((body as any).newPassword ?? '');

    if (!currentPassword || !newPassword) {
      return NextResponse.json({ ok: false, error: 'currentPassword and newPassword required' }, { status: 400 });
    }
    if (newPassword.length < 8) {
      return NextResponse.json({ ok: false, error: 'New password must be at least 8 characters' }, { status: 400 });
    }
    if (currentPassword === newPassword) {
      return NextResponse.json({ ok: false, error: 'New password must differ from current password' }, { status: 400 });
    }

    const ok = verifyUserPassword(auth.actor, currentPassword);
    if (!ok) {
      logAudit({ category: 'SYSTEM', actor: auth.actor, action: 'PASSWORD_CHANGE_FAILED', outcome: 'REJECTED' });
      return NextResponse.json({ ok: false, error: 'Current password is incorrect' }, { status: 401 });
    }

    updateUserPassword(userId, newPassword);

    // Revoke every other session for this user (defensive: password changed)
    let revoked = 0;
    try {
      if (auth.jti) revoked = revokeAllExcept(auth.actor, auth.jti);
    } catch {}

    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'PASSWORD_CHANGED',
      target: userId.slice(0, 8),
      detail: { revokedOtherSessions: revoked },
      outcome: 'OK',
    });

    return NextResponse.json({ ok: true, data: { revokedOtherSessions: revoked } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}