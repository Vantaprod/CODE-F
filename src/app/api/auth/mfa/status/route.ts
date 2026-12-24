import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import {
  isMfaEnabledForScope,
  getMfaSecretForScope,
  getMfaEnabledAtForScope,
} from '@/server/mfa';
import { resolveActorUserId } from '@/server/users';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const userId = resolveActorUserId(auth.actor);
  if (userId === undefined) {
    return NextResponse.json({ ok: false, error: 'User not found' }, { status: 401 });
  }
  return NextResponse.json({
    ok: true,
    data: {
      enabled: isMfaEnabledForScope(userId),
      hasSecret: !!getMfaSecretForScope(userId),
      enabledAt: getMfaEnabledAtForScope(userId),
    },
  });
}