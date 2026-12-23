import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE_NAME, isAuthRequired, verifySessionToken } from '@/server/auth';
import { revokeSession } from '@/server/sessions';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const token = req.cookies.get(AUTH_COOKIE_NAME)?.value ?? null;
  const check = verifySessionToken(token);
  let actor = 'local-user';
  if (check.valid) {
    actor = check.user;
    revokeSession(check.jti);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set({ name: AUTH_COOKIE_NAME, value: '', path: '/', maxAge: 0 });
  if (isAuthRequired()) {
    logAudit({ category: 'SYSTEM', actor, action: 'LOGOUT', outcome: 'OK' });
  }
  return res;
}