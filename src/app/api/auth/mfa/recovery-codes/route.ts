import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getMfaEnabled } from '@/server/mfa';
import {
  generateRecoveryCodes,
  getRecoveryCodeStatus,
} from '@/server/recovery-codes';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  return NextResponse.json({ ok: true, data: getRecoveryCodeStatus() });
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    if (!getMfaEnabled()) {
      return NextResponse.json(
        { ok: false, error: 'Enable MFA before generating recovery codes' },
        { status: 400 },
      );
    }
    const { codes, status } = generateRecoveryCodes();
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'MFA_RECOVERY_CODES_GENERATED',
      target: 'mfa',
      detail: { count: codes.length },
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