import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import { createSession, isSessionActive, touchSession } from './sessions';
import { countUsers, findUserByUsername, type Role } from './users';
import { logAudit } from './audit';
import { verifyApiKey } from './api-keys';

const COOKIE_NAME = 'codef.sid';
const SESSION_TTL_SEC = 7 * 24 * 60 * 60;
const SIGN_KEY = 'codef-session-v1';

export function isAuthRequired(): boolean {
  if ((process.env.CODEF_AUTH_PASSWORD_HASH || '').trim().length > 0) return true;
  try {
    return countUsers() > 0;
  } catch {
    return false;
  }
}

function getSessionSecret(): string {
  const hash = process.env.CODEF_AUTH_PASSWORD_HASH || '';
  return crypto.createHmac('sha256', SIGN_KEY).update(hash).digest('hex');
}

function sign(payload: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(payload).digest('hex');
}

export function createSessionToken(opts?: { username?: string; user_agent?: string | null; ip?: string | null }): string {
  const user = opts?.username ?? 'local-user';
  const exp = Date.now() + SESSION_TTL_SEC * 1000;
  const { id: jti } = createSession({
    user,
    expires_at: new Date(exp).toISOString(),
    user_agent: opts?.user_agent ?? null,
    ip: opts?.ip ?? null,
  });
  const payload = JSON.stringify({ u: user, jti, exp });
  const b64 = Buffer.from(payload).toString('base64url');
  const sig = sign(b64);
  return `${b64}.${sig}`;
}

export type SessionCheck =
  | { valid: true; user: string; exp: number; jti: string }
  | { valid: false; reason: string };

export function verifySessionToken(token: string | null): SessionCheck {
  if (!token) return { valid: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'malformed' };
  const [b64, sig] = parts;
  const expected = sign(b64);
  if (sig.length !== expected.length) return { valid: false, reason: 'sig_mismatch' };
  try {
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return { valid: false, reason: 'sig_invalid' };
    }
    const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8')) as {
      u?: string;
      jti?: string;
      exp?: number;
    };
    if (!payload.exp || payload.exp < Date.now()) return { valid: false, reason: 'expired' };
    if (!payload.jti || typeof payload.jti !== 'string') return { valid: false, reason: 'no_jti' };
    if (!isSessionActive(payload.jti)) return { valid: false, reason: 'revoked' };
    return {
      valid: true,
      user: payload.u ?? 'local-user',
      exp: payload.exp,
      jti: payload.jti,
    };
  } catch {
    return { valid: false, reason: 'parse_error' };
  }
}

export function checkPassword(password: string): boolean {
  const hash = process.env.CODEF_AUTH_PASSWORD_HASH;
  if (!hash) return false;
  try {
    return bcrypt.compareSync(password, hash);
  } catch {
    return false;
  }
}

export type AuthResult =
  | { ok: true; actor: string; jti: string | null }
  | { ok: false; error: NextResponse };

/**
 * Verify the session cookie and return the actor.
 *
 * - If auth is disabled (no CODEF_AUTH_PASSWORD_HASH): returns { ok: true, actor: 'local-user' }.
 * - If auth is enabled: requires valid, non-revoked session. Returns 401 on failure.
 *
 * Also touches the session's last_seen_at (throttled to 60s) on success.
 */
export function requireAuth(req: NextRequest): AuthResult {
  if (!isAuthRequired()) {
    return { ok: true, actor: 'local-user', jti: null };
  }
  const token = req.cookies.get(COOKIE_NAME)?.value ?? null;
  const check = verifySessionToken(token);
  if (!check.valid) {
    return {
      ok: false,
      error: NextResponse.json(
        { ok: false, error: 'Authentication required', code: 'AUTH_REQUIRED' },
        { status: 401 },
      ),
    };
  }
  // Phase 6M: a named user must still exist and not be disabled
  if (check.user !== 'local-user') {
    const u = findUserByUsername(check.user);
    if (!u || u.disabled_at) {
      return {
        ok: false,
        error: NextResponse.json(
          { ok: false, error: 'Session invalid - user disabled or removed', code: 'AUTH_DISABLED' },
          { status: 401 },
        ),
      };
    }
  }
  touchSession(check.jti);
  return { ok: true, actor: check.user, jti: check.jti };
}

export type RoleAuthResult =
  | { ok: true; actor: string; jti: string | null; role: Role }
  | { ok: false; error: NextResponse };

export function requireRole(req: NextRequest, allowed: Role[]): RoleAuthResult {
  const auth = requireAuth(req);
  if (!auth.ok) return auth;
  let role: Role = 'admin';
  if (auth.actor !== 'local-user') {
    const u = findUserByUsername(auth.actor);
    if (!u || u.disabled_at) {
      try {
        logAudit({
          category: 'SYSTEM',
          actor: auth.actor,
          action: 'AUTH_DENIED',
          target: req.nextUrl.pathname,
          detail: { reason: 'user_disabled_or_removed', method: req.method },
          outcome: 'REJECTED',
        });
      } catch {}
      return {
        ok: false,
        error: NextResponse.json(
          { ok: false, error: 'Session invalid - user disabled or removed', code: 'AUTH_DISABLED' },
          { status: 401 },
        ),
      };
    }
    role = u.role;
  }
  if (!allowed.includes(role)) {
    try {
      logAudit({
        category: 'SYSTEM',
        actor: auth.actor,
        action: 'AUTH_DENIED',
        target: req.nextUrl.pathname,
        detail: { role, required: allowed, method: req.method },
        outcome: 'REJECTED',
      });
    } catch {}
    return {
      ok: false,
      error: NextResponse.json(
        { ok: false, error: 'Insufficient role - requires ' + allowed.join(' or ') },
        { status: 403 },
      ),
    };
  }
  return { ok: true, actor: auth.actor, jti: auth.jti, role };
}

export const AUTH_COOKIE_NAME = COOKIE_NAME;
export const AUTH_SESSION_TTL_SEC = SESSION_TTL_SEC;

/**
 * Like requireRole but also accepts an x-api-key header as an alternative
 * to a session cookie. Routes opt in by calling this instead of requireRole.
 * - Session takes precedence if present and valid.
 * - If no session but x-api-key present, key is verified and its role checked.
 * - API key requests are audited (API_KEY_USED / AUTH_DENIED / API_KEY_AUTH_FAILED).
 */
export function requireRoleOrApiKey(req: NextRequest, allowed: Role[]): RoleAuthResult {
  // Try session first
  const sessionAuth = requireAuth(req);
  if (sessionAuth.ok) {
    let role: Role = 'admin';
    if (sessionAuth.actor !== 'local-user') {
      const u = findUserByUsername(sessionAuth.actor);
      if (!u || u.disabled_at) {
        try {
          logAudit({
            category: 'SYSTEM',
            actor: sessionAuth.actor,
            action: 'AUTH_DENIED',
            target: req.nextUrl.pathname,
            detail: { reason: 'user_disabled_or_removed', method: req.method },
            outcome: 'REJECTED',
          });
        } catch {}
        return {
          ok: false,
          error: NextResponse.json(
            { ok: false, error: 'Session invalid - user disabled or removed', code: 'AUTH_DISABLED' },
            { status: 401 },
          ),
        };
      }
      role = u.role;
    }
    if (!allowed.includes(role)) {
      try {
        logAudit({
          category: 'SYSTEM',
          actor: sessionAuth.actor,
          action: 'AUTH_DENIED',
          target: req.nextUrl.pathname,
          detail: { role, required: allowed, method: req.method, source: 'session' },
          outcome: 'REJECTED',
        });
      } catch {}
      return {
        ok: false,
        error: NextResponse.json(
          { ok: false, error: 'Insufficient role - requires ' + allowed.join(' or ') },
          { status: 403 },
        ),
      };
    }
    return { ok: true, actor: sessionAuth.actor, jti: sessionAuth.jti, role };
  }

  // Session failed — fall back to API key only if header present
  const keyHeader = req.headers.get('x-api-key');
  if (!keyHeader) {
    return sessionAuth; // preserve the original 401 from requireAuth
  }

  const verified = verifyApiKey(keyHeader);
  if (!verified) {
    try {
      logAudit({
        category: 'SYSTEM',
        actor: 'unknown',
        action: 'API_KEY_AUTH_FAILED',
        target: req.nextUrl.pathname,
        detail: { method: req.method },
        outcome: 'REJECTED',
      });
    } catch {}
    return {
      ok: false,
      error: NextResponse.json(
        { ok: false, error: 'Invalid or revoked API key', code: 'API_KEY_INVALID' },
        { status: 401 },
      ),
    };
  }

  const keyRole = (verified.role as Role) || 'viewer';
  if (!allowed.includes(keyRole)) {
    try {
      logAudit({
        category: 'SYSTEM',
        actor: 'apikey:' + verified.name,
        action: 'AUTH_DENIED',
        target: req.nextUrl.pathname,
        detail: { role: keyRole, required: allowed, method: req.method, source: 'api_key' },
        outcome: 'REJECTED',
      });
    } catch {}
    return {
      ok: false,
      error: NextResponse.json(
        { ok: false, error: 'API key role insufficient - requires ' + allowed.join(' or ') },
        { status: 403 },
      ),
    };
  }

  try {
    logAudit({
      category: 'SYSTEM',
      actor: 'apikey:' + verified.name,
      action: 'API_KEY_USED',
      target: req.nextUrl.pathname,
      detail: { keyId: verified.id.slice(0, 8), role: keyRole, method: req.method },
      outcome: 'OK',
    });
  } catch {}

  return { ok: true, actor: 'apikey:' + verified.name, jti: null, role: keyRole };
}