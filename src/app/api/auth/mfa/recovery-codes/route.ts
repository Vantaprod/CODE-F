import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { isMfaEnabledForScope } from '@/server/mfa';
import {
  generateRecoveryCodes,
  getRecoveryCodeStatus,
} from '@/server/recovery-codes';
import { resolveActorUserId } from '@/server/users';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const userId = resolveActorUserId(auth.actor);
  if (userId === undefined) {
    return NextResponse.json({ ok: false, error: 'User not found' }, { status: 401 });
  }
  return NextResponse.json({ ok: true, data: getRecoveryCodeStatus(userId) });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const userId = resolveActorUserId(auth.actor);
  if (userId === undefined) {
    return NextResponse.json({ ok: false, error: 'User not found' }, { status: 401 });
  }
  try {
    if (!isMfaEnabledForScope(userId)) {
      return NextResponse.json(
        { ok: false, error: 'Enable MFA before generating recovery codes' },
        { status: 400 },
      );
    }
    const { codes, status } = generateRecoveryCodes(userId);
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'MFA_RECOVERY_CODES_GENERATED',
      target: userId ? userId.slice(0, 8) : 'legacy',
      detail: { count: codes.length, scope: userId ? 'user' : 'legacy' },
      outcome: 'OK',
    });
    return NextResponse.json({
      ok: true,
      data: {
        codes,
        total: status.total,
        remaining: status.remaining,
        generatedAt: status.generatedAt,
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}