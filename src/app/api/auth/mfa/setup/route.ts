import { NextRequest, NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { requireAuth } from '@/server/auth';
import { generateSecret, totpUri } from '@/server/totp';
import { setMfaSecret } from '@/server/mfa';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const secret = generateSecret();
    const uri = totpUri(secret, 'local-user');
    const qr = await QRCode.toDataURL(uri, { width: 240, margin: 1 });
    setMfaSecret(secret);
    logAudit({ category: 'SYSTEM', actor: auth.actor, action: 'MFA_SETUP', outcome: 'OK' });
    return NextResponse.json({ ok: true, data: { secret, uri, qr } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}