import { NextRequest, NextResponse } from 'next/server';
import {
  checkPassword, createSessionToken, isAuthRequired,
  AUTH_COOKIE_NAME, AUTH_SESSION_TTL_SEC,
} from '@/server/auth';
import { isMfaEnabledForScope, getMfaSecretForScope } from '@/server/mfa';
import { verifyTotp } from '@/server/totp';
import { logAudit } from '@/server/audit';
import { consumeRecoveryCode } from '@/server/recovery-codes';
import { countUsers, verifyUserPassword, touchUserLogin } from '@/server/users';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    if (!isAuthRequired()) {
      return NextResponse.json({ ok: true, data: { user: 'local-user', mode: 'open' } });
    }
    const body = await req.json().catch(() => ({}));
    const username = String((body as any).username ?? '').trim();
    const password = String((body as any).password ?? '');
    const totp = String((body as any).totp ?? '').trim();
    const recoveryCode = String((body as any).recoveryCode ?? '').trim();

    if (!password) {
      return NextResponse.json({ ok: false, error: 'Password required' }, { status: 400 });
    }

    const hasUsers = countUsers() > 0;
    let actor = 'local-user';
    let userId: string | null = null;

    if (hasUsers) {
      if (!username) {
        return NextResponse.json(
          { ok: false, error: 'Username required', code: 'USERNAME_REQUIRED' },
          { status: 400 },
        );
      }
      const user = verifyUserPassword(username, password);
      if (!user) {
        logAudit({ category: 'SYSTEM', actor: username, action: 'LOGIN_FAILED', outcome: 'REJECTED' });
        return NextResponse.json({ ok: false, error: 'Invalid username or password' }, { status: 401 });
      }
      actor = user.username;
      userId = user.id;
    } else {
      if (!checkPassword(password)) {
        logAudit({ category: 'SYSTEM', actor: 'unknown', action: 'LOGIN_FAILED', outcome: 'REJECTED' });
        return NextResponse.json({ ok: false, error: 'Invalid password' }, { status: 401 });
      }
    }

    // MFA gate scoped: per-user for named users, global for local-user
    if (isMfaEnabledForScope(userId)) {
      if (recoveryCode) {
        if (!consumeRecoveryCode(recoveryCode, userId)) {
          logAudit({ category: 'SYSTEM', actor, action: 'MFA_RECOVERY_CODE_FAILED', outcome: 'REJECTED' });
          return NextResponse.json(
            { ok: false, error: 'Invalid or already-used recovery code', code: 'MFA_RECOVERY_INVALID' },
            { status: 401 },
          );
        }
        logAudit({ category: 'SYSTEM', actor, action: 'MFA_RECOVERY_CODE_USED', outcome: 'OK' });
      } else {
        const secret = getMfaSecretForScope(userId);
        if (!secret) {
          logAudit({ category: 'SYSTEM', actor, action: 'MFA_CONFIG_ERROR', outcome: 'FAIL' });
          return NextResponse.json(
            { ok: false, error: 'MFA is enabled but the secret is missing - recover from DB backup or reset', code: 'MFA_CONFIG_ERROR' },
            { status: 500 },
          );
        }
        if (!totp) {
          return NextResponse.json(
            { ok: false, error: 'Two-factor code required', code: 'MFA_REQUIRED' },
            { status: 401 },
          );
        }
        if (!verifyTotp(secret, totp)) {
          logAudit({ category: 'SYSTEM', actor, action: 'MFA_FAILED', outcome: 'REJECTED' });
          return NextResponse.json(
            { ok: false, error: 'Invalid two-factor code', code: 'MFA_INVALID' },
            { status: 401 },
          );
        }
      }
    }

    if (userId) touchUserLogin(userId);

    const userAgent = req.headers.get('user-agent') ?? null;
    const forwarded = req.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(',')[0].trim() : req.headers.get('x-real-ip') ?? null;
    const token = createSessionToken({ username: actor, user_agent: userAgent, ip });

    const res = NextResponse.json({ ok: true, data: { user: actor } });
    res.cookies.set({
      name: AUTH_COOKIE_NAME,
      value: token,
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      path: '/',
      maxAge: AUTH_SESSION_TTL_SEC,
    });
    logAudit({ category: 'SYSTEM', actor, action: 'LOGIN_OK', outcome: 'OK' });
    return res;
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}