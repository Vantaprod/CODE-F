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