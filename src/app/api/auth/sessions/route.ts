import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken, isAuthRequired, AUTH_COOKIE_NAME } from '@/server/auth';
import { listSessions } from '@/server/sessions';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!isAuthRequired()) {
    return NextResponse.json({ ok: true, data: { sessions: [], currentId: null, authRequired: false } });
  }
  const token = req.cookies.get(AUTH_COOKIE_NAME)?.value ?? null;
  const check = verifySessionToken(token);
  if (!check.valid) {
    return NextResponse.json(
      { ok: false, error: 'Authentication required', code: 'AUTH_REQUIRED' },
      { status: 401 },
    );
  }
  const sessions = listSessions(check.user, 50);
  return NextResponse.json({
    ok: true,
    data: {
      sessions: sessions.map((s) => ({
        id: s.id,
        idPrefix: s.id.slice(0, 8),
        user: s.user,
        createdAt: s.created_at,
        lastSeenAt: s.last_seen_at,
        expiresAt: s.expires_at,
        revokedAt: s.revoked_at,
        userAgent: s.user_agent,
        ip: s.ip,
        current: s.id === check.jti,
      })),
      currentId: check.jti,
      authRequired: true,
    },
  });
}