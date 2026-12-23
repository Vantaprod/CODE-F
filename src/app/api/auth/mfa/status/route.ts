import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getMfaEnabled, getMfaEnabledAt, getMfaSecret } from '@/server/mfa';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  return NextResponse.json({
    ok: true,
    data: {
      enabled: getMfaEnabled(),
      hasSecret: !!getMfaSecret(),
      enabledAt: getMfaEnabledAt(),
    },
  });
}