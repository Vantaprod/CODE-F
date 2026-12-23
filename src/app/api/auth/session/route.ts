import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, isAuthRequired, AUTH_COOKIE_NAME } from '@/server/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isAuthRequired()) {
    return NextResponse.json({
      ok: true,
      data: { authRequired: false, authenticated: true, user: 'local-user', exp: null, mode: 'open', sessionId: null },
    });
  }
  const token = req.cookies.get(AUTH_COOKIE_NAME)?.value ?? null;
  const check = verifySessionToken(token);
  return NextResponse.json({
    ok: true,
    data: {
      authRequired: true,
      authenticated: check.valid,
      user: check.valid ? check.user : null,
      exp: check.valid ? check.exp : null,
      mode: 'protected',
      sessionId: check.valid ? check.jti : null,
    },
  });
}