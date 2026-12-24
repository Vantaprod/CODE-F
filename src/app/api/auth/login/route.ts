import { NextRequest, NextResponse } from 'next/server';
import {
  checkPassword, createSessionToken, isAuthRequired,
  AUTH_COOKIE_NAME, AUTH_SESSION_TTL_SEC,
} from '@/server/auth';
import { isMfaEnabledForScope, getMfaSecretForScope } from '@/server/mfa';
import { verifyTotp } from '@/server/totp';
import { logAudit } from '@/server/audit';
import { consumeRecoveryCode } from '@/server/recovery-codes';
import {
  countUsers, verifyUserPassword, touchUserLogin,
  isUserLocked, recordFailedLogin, resetFailedLogin,
} from '@/server/users';
import { rateLimit } from '@/server/rate-limit';
import { getSetting, setSetting } from '@/server/db';

export const dynamic = 'force-dynamic';

const LEGACY_FAIL_KEY = 'legacy_login_failed_attempts';
const LEGACY_LOCK_KEY = 'legacy_login_locked_until';
const MAX_FAILED = 5;
const LOCK_MINUTES = 15;

function legacyLocked(): { locked: boolean; retryAfterSec: number } {
  const raw = getSetting(LEGACY_LOCK_KEY);
  if (!raw) return { locked: false, retryAfterSec: 0 };
  const until = new Date(raw).getTime();
  if (Number.isNaN(until) || until <= Date.now()) return { locked: false, retryAfterSec: 0 };
  return { locked: true, retryAfterSec: Math.ceil((until - Date.now()) / 1000) };
}

function legacyRecordFail(): { locked: boolean; attempts: number } {
  const prev = Number(getSetting(LEGACY_FAIL_KEY) ?? '0');
  const attempts = prev + 1;
  setSetting(LEGACY_FAIL_KEY, String(attempts));
  if (attempts >= MAX_FAILED) {
    setSetting(LEGACY_LOCK_KEY, new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString());
    return { locked: true, attempts };
  }
  return { locked: false, attempts };
}

function legacyReset(): void {
  setSetting(LEGACY_FAIL_KEY, '0');
  setSetting(LEGACY_LOCK_KEY, '');
}

export async function POST(req: NextRequest) {
  try {
    if (!isAuthRequired()) {
      return NextResponse.json({ ok: true, data: { user: 'local-user', mode: 'open' } });
    }

    // IP-level rate limit (defence in depth alongside per-account lockout)
    const forwarded = req.headers.get('x-forwarded-for');
    const ip = forwarded ? forwarded.split(',')[0].trim() : req.headers.get('x-real-ip') ?? 'unknown';
    const rl = rateLimit('auth:login:' + ip, 10, 60_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Too many login attempts. Try again in ' + (rl.retryAfterSec ?? 60) + 's.', code: 'LOGIN_RATE_LIMITED' },
        { status: 429 },
      );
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

      const lock = isUserLocked(username);
      if (lock.locked) {
        logAudit({
          category: 'SYSTEM',
          actor: username,
          action: 'LOGIN_LOCKED',
          detail: { retryAfterSec: lock.retryAfterSec },
          outcome: 'REJECTED',
        });
        return NextResponse.json(
          { ok: false, error: 'Account locked. Try again in ' + Math.ceil(lock.retryAfterSec / 60) + ' min.', code: 'ACCOUNT_LOCKED' },
          { status: 423 },
        );
      }

      const user = verifyUserPassword(username, password);
      if (!user) {
        const fail = recordFailedLogin(username);
        logAudit({
          category: 'SYSTEM',
          actor: username,
          action: fail.locked ? 'LOGIN_LOCKED' : 'LOGIN_FAILED',
          detail: { attempts: fail.attempts, lockedUntil: fail.lockedUntil },
          outcome: 'REJECTED',
        });
        if (fail.locked) {
          return NextResponse.json(
            { ok: false, error: 'Too many failed attempts. Account locked for ' + LOCK_MINUTES + ' min.', code: 'ACCOUNT_LOCKED' },
            { status: 423 },
          );
        }
        return NextResponse.json({ ok: false, error: 'Invalid username or password' }, { status: 401 });
      }

      resetFailedLogin(user.id);
      actor = user.username;
      userId = user.id;
    } else {
      const ll = legacyLocked();
      if (ll.locked) {
        return NextResponse.json(
          { ok: false, error: 'Login locked. Try again in ' + Math.ceil(ll.retryAfterSec / 60) + ' min.', code: 'ACCOUNT_LOCKED' },
          { status: 423 },
        );
      }
      if (!checkPassword(password)) {
        const fail = legacyRecordFail();
        logAudit({
          category: 'SYSTEM',
          actor: 'unknown',
          action: fail.locked ? 'LOGIN_LOCKED' : 'LOGIN_FAILED',
          detail: { attempts: fail.attempts, legacy: true },
          outcome: 'REJECTED',
        });
        if (fail.locked) {
          return NextResponse.json(
            { ok: false, error: 'Too many failed attempts. Locked for ' + LOCK_MINUTES + ' min.', code: 'ACCOUNT_LOCKED' },
            { status: 423 },
          );
        }
        return NextResponse.json({ ok: false, error: 'Invalid password' }, { status: 401 });
      }
      legacyReset();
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