import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getDb } from './db';

export type Role = 'viewer' | 'trader' | 'risk_officer' | 'admin';

export const ROLES: Role[] = ['viewer', 'trader', 'risk_officer', 'admin'];

export type User = {
  id: string;
  username: string;
  role: Role;
  created_at: string;
  updated_at: string;
  disabled_at: string | null;
  last_login_at: string | null;
};

type UserRow = User & { password_hash: string };

const USER_COLS = 'id, username, role, created_at, updated_at, disabled_at, last_login_at';
const USER_COLS_FULL = 'id, username, password_hash, role, created_at, updated_at, disabled_at, last_login_at';

export function countUsers(): number {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

export function countActiveAdmins(): number {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled_at IS NULL")
    .get() as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

export function listUsers(): User[] {
  const db = getDb();
  return db
    .prepare('SELECT ' + USER_COLS + ' FROM users ORDER BY created_at ASC')
    .all() as unknown as User[];
}

export function findUserByUsername(username: string): UserRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT ' + USER_COLS_FULL + ' FROM users WHERE username = ?')
    .get(username) as UserRow | undefined;
  return row ?? null;
}

export function findUserById(id: string): UserRow | null {
  const db = getDb();
  const row = db
    .prepare('SELECT ' + USER_COLS_FULL + ' FROM users WHERE id = ?')
    .get(id) as UserRow | undefined;
  return row ?? null;
}

export function verifyUserPassword(username: string, password: string): User | null {
  const row = findUserByUsername(username);
  if (!row) return null;
  if (row.disabled_at) return null;
  let ok = false;
  try {
    ok = bcrypt.compareSync(password, row.password_hash);
  } catch {
    ok = false;
  }
  if (!ok) return null;
  const { password_hash: _ph, ...user } = row;
  return user;
}

export function createUser(input: { username: string; password: string; role: Role }): User {
  const db = getDb();
  const now = new Date().toISOString();
  const id = 'usr-' + crypto.randomBytes(8).toString('hex');
  const hash = bcrypt.hashSync(input.password, 10);
  db.prepare(
    'INSERT INTO users (id, username, password_hash, role, created_at, updated_at, disabled_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)',
  ).run(id, input.username, hash, input.role, now, now);
  const row = findUserById(id);
  if (!row) throw new Error('user insert failed');
  const { password_hash: _ph, ...user } = row;
  return user;
}

export function updateUserRole(id: string, role: Role): boolean {
  const db = getDb();
  const res = db
    .prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?')
    .run(role, new Date().toISOString(), id) as { changes: number | bigint };
  return Number(res.changes) === 1;
}

export function setUserDisabled(id: string, disabled: boolean): boolean {
  const db = getDb();
  const now = new Date().toISOString();
  const res = db
    .prepare('UPDATE users SET disabled_at = ?, updated_at = ? WHERE id = ?')
    .run(disabled ? now : null, now, id) as { changes: number | bigint };
  return Number(res.changes) === 1;
}

export function deleteUser(id: string): boolean {
  const db = getDb();
  try { db.prepare('DELETE FROM mfa_recovery_codes WHERE user_id = ?').run(id); } catch {}
  const res = db.prepare('DELETE FROM users WHERE id = ?').run(id) as { changes: number | bigint };
  return Number(res.changes) === 1;
}

export function touchUserLogin(id: string): void {
  try {
    const db = getDb();
    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(new Date().toISOString(), id);
  } catch {
    // non-fatal
  }
}

/**
 * Resolve a session actor into a MFA scope.
 * - 'local-user' -> null (legacy global MFA)
 * - named user   -> user.id (per-user MFA)
 * - undefined    -> actor invalid/disabled (caller should 401)
 */
export function resolveActorUserId(actor: string): string | null | undefined {
  if (actor === 'local-user') return null;
  const u = findUserByUsername(actor);
  if (!u || u.disabled_at) return undefined;
  return u.id;
}

/* ---------------- Phase 6P: lockout + password ---------------- */

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export function isUserLocked(username: string): { locked: boolean; retryAfterSec: number } {
  const db = getDb();
  const row = db
    .prepare('SELECT locked_until FROM users WHERE username = ?')
    .get(username) as { locked_until: string | null } | undefined;
  if (!row?.locked_until) return { locked: false, retryAfterSec: 0 };
  const until = new Date(row.locked_until).getTime();
  const now = Date.now();
  if (until <= now) {
    // expired lock — clear lazily
    try {
      db.prepare('UPDATE users SET locked_until = NULL, failed_login_attempts = 0 WHERE username = ?').run(username);
    } catch {}
    return { locked: false, retryAfterSec: 0 };
  }
  return { locked: true, retryAfterSec: Math.ceil((until - now) / 1000) };
}

export function recordFailedLogin(username: string): { locked: boolean; attempts: number; lockedUntil: string | null } {
  const db = getDb();
  const row = db
    .prepare('SELECT failed_login_attempts FROM users WHERE username = ?')
    .get(username) as { failed_login_attempts: number } | undefined;
  const attempts = Number(row?.failed_login_attempts ?? 0) + 1;
  const now = new Date();
  if (attempts >= MAX_FAILED_ATTEMPTS) {
    const until = new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString();
    db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ?, updated_at = ? WHERE username = ?')
      .run(attempts, until, now.toISOString(), username);
    return { locked: true, attempts, lockedUntil: until };
  }
  db.prepare('UPDATE users SET failed_login_attempts = ?, updated_at = ? WHERE username = ?')
    .run(attempts, now.toISOString(), username);
  return { locked: false, attempts, lockedUntil: null };
}

export function resetFailedLogin(userId: string): void {
  try {
    const db = getDb();
    db.prepare('UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), userId);
  } catch {}
}

export function updateUserPassword(userId: string, newPassword: string): boolean {
  const db = getDb();
  const hash = bcrypt.hashSync(newPassword, 10);
  const res = db
    .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
    .run(hash, new Date().toISOString(), userId) as { changes: number | bigint };
  return Number(res.changes) === 1;
}