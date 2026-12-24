import { getDb, getSetting, setSetting } from './db';
import { clearRecoveryCodes } from './recovery-codes';

function nowIso(): string {
  return new Date().toISOString();
}

/* ---------------- legacy global MFA (local-user) ---------------- */

export function getMfaEnabled(): boolean {
  return getSetting('mfa_enabled') === 'true';
}

export function getMfaSecret(): string | null {
  const s = getSetting('mfa_secret');
  return s && s.trim().length > 0 ? s : null;
}

export function getMfaEnabledAt(): string | null {
  const v = getSetting('mfa_enabled_at');
  return v && v.trim().length > 0 ? v : null;
}

export function setMfaSecret(secret: string): void {
  setSetting('mfa_secret', secret);
}

export function enableMfa(): void {
  setSetting('mfa_enabled', 'true');
  setSetting('mfa_enabled_at', nowIso());
}

export function disableMfa(): void {
  setSetting('mfa_enabled', 'false');
  setSetting('mfa_secret', '');
  setSetting('mfa_enabled_at', '');
  clearRecoveryCodes(null);
}

/* ---------------- per-user MFA ---------------- */

export function getUserMfaEnabled(userId: string): boolean {
  const db = getDb();
  const row = db.prepare('SELECT mfa_enabled FROM users WHERE id = ?').get(userId) as { mfa_enabled: number } | undefined;
  return Number(row?.mfa_enabled ?? 0) === 1;
}

export function getUserMfaSecret(userId: string): string | null {
  const db = getDb();
  const row = db.prepare('SELECT mfa_secret FROM users WHERE id = ?').get(userId) as { mfa_secret: string | null } | undefined;
  const s = row?.mfa_secret ?? null;
  return s && s.trim().length > 0 ? s : null;
}

export function getUserMfaEnabledAt(userId: string): string | null {
  const db = getDb();
  const row = db.prepare('SELECT mfa_enabled_at FROM users WHERE id = ?').get(userId) as { mfa_enabled_at: string | null } | undefined;
  const v = row?.mfa_enabled_at ?? null;
  return v && v.trim().length > 0 ? v : null;
}

export function setUserMfaSecret(userId: string, secret: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET mfa_secret = ?, mfa_enabled = 0, mfa_enabled_at = NULL, updated_at = ? WHERE id = ?')
    .run(secret, nowIso(), userId);
}

export function enableUserMfa(userId: string): void {
  const db = getDb();
  const now = nowIso();
  db.prepare('UPDATE users SET mfa_enabled = 1, mfa_enabled_at = ?, updated_at = ? WHERE id = ?').run(now, now, userId);
}

export function disableUserMfa(userId: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, mfa_enabled_at = NULL, updated_at = ? WHERE id = ?')
    .run(nowIso(), userId);
  clearRecoveryCodes(userId);
}

/* ---------------- scope helpers (null = legacy global) ---------------- */

export function isMfaEnabledForScope(userId: string | null): boolean {
  return userId ? getUserMfaEnabled(userId) : getMfaEnabled();
}

export function getMfaSecretForScope(userId: string | null): string | null {
  return userId ? getUserMfaSecret(userId) : getMfaSecret();
}

export function getMfaEnabledAtForScope(userId: string | null): string | null {
  return userId ? getUserMfaEnabledAt(userId) : getMfaEnabledAt();
}

export function setMfaSecretForScope(userId: string | null, secret: string): void {
  if (userId) setUserMfaSecret(userId, secret);
  else setMfaSecret(secret);
}

export function enableMfaForScope(userId: string | null): void {
  if (userId) enableUserMfa(userId);
  else enableMfa();
}

export function disableMfaForScope(userId: string | null): void {
  if (userId) disableUserMfa(userId);
  else disableMfa();
}