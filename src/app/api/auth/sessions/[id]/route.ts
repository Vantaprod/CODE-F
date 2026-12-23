import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, isAuthRequired, AUTH_COOKIE_NAME } from '@/server/auth';
import { revokeSession } from '@/server/sessions';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function DELETE(
  req: NextRequest,
  ctx: { params: { id: string } },
) {
  if (!isAuthRequired()) {
    return NextResponse.json({ ok: false, error: 'Auth not required' }, { status: 400 });
  }
  const token = req.cookies.get(AUTH_COOKIE_NAME)?.value ?? null;
  const check = verifySessionToken(token);
  if (!check.valid) {
    return NextResponse.json(
      { ok: false, error: 'Authentication required', code: 'AUTH_REQUIRED' },
      { status: 401 },
    );
  }
  const targetId = ctx.params.id;
  if (targetId === check.jti) {
    return NextResponse.json(
      { ok: false, error: 'Cannot revoke current session — use Sign Out' },
      { status: 400 },
    );
  }
  const revoked = revokeSession(targetId);
  if (revoked) {
    logAudit({
      category: 'SYSTEM',
      actor: check.user,
      action: 'SESSION_REVOKED',
      target: targetId.slice(0, 8),
      outcome: 'OK',
    });
  }
  return NextResponse.json({ ok: true, data: { revoked } });
}