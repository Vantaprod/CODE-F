import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { requireAuth } from '@/server/auth';
import { generateSecret, totpUri } from '@/server/totp';
import { setMfaSecretForScope } from '@/server/mfa';
import { resolveActorUserId } from '@/server/users';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const userId = resolveActorUserId(auth.actor);
  if (userId === undefined) {
    return NextResponse.json({ ok: false, error: 'User not found' }, { status: 401 });
  }
  try {
    const secret = generateSecret();
    const label = auth.actor === 'local-user' ? 'local-user' : auth.actor;
    const uri = totpUri(secret, label);
    const qr = await QRCode.toDataURL(uri, { width: 240, margin: 1 });
    setMfaSecretForScope(userId, secret);
    logAudit({
      category: 'SYSTEM',
      actor: auth.actor,
      action: 'MFA_SETUP',
      target: userId ? userId.slice(0, 8) : 'legacy',
      detail: { scope: userId ? 'user' : 'legacy' },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true, data: { secret, uri, qr } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}