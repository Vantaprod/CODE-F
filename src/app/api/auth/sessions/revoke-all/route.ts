import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, isAuthRequired, AUTH_COOKIE_NAME } from '@/server/auth';
import { revokeAllExcept } from '@/server/sessions';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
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
  const count = revokeAllExcept(check.user, check.jti);
  logAudit({
    category: 'SYSTEM',
    actor: check.user,
    action: 'SESSIONS_REVOKE_ALL',
    detail: { count },
    outcome: 'OK',
  });
  return NextResponse.json({ ok: true, data: { revoked: count } });
}