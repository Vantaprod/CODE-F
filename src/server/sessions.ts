import crypto from 'node:crypto';
import { getDb } from './db';

export type SessionRecord = {
  id: string;
  user: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  revoked_at: string | null;
  user_agent: string | null;
  ip: string | null;
};

export function createSession(input: {
  user: string;
  expires_at: string;
  user_agent?: string | null;
  ip?: string | null;
}): { id: string } {
  const db = getDb();
  const id = crypto.randomBytes(8).toString('hex');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO sessions (id, user, created_at, last_seen_at, expires_at, revoked_at, user_agent, ip)
    VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
  `).run(id, input.user, now, now, input.expires_at, input.user_agent ?? null, input.ip ?? null);
  return { id };
}

export function isSessionActive(id: string): boolean {
  const db = getDb();
  const row = db.prepare('SELECT revoked_at, expires_at FROM sessions WHERE id = ?')
    .get(id) as { revoked_at: string | null; expires_at: string } | undefined;
  if (!row) return false;
  if (row.revoked_at) return false;
  if (new Date(row.expires_at).getTime() < Date.now()) return false;
  return true;
}

export function touchSession(id: string): void {
  const db = getDb();
  const cutoff = new Date(Date.now() - 60_000).toISOString();
  db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ? AND last_seen_at < ?')
    .run(new Date().toISOString(), id, cutoff);
}

export function revokeSession(id: string): boolean {
  const db = getDb();
  const info = db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
    .run(new Date().toISOString(), id);
  return info.changes > 0;
}

export function revokeAllExcept(user: string, keepId: string): number {
  const db = getDb();
  const info = db.prepare(
    'UPDATE sessions SET revoked_at = ? WHERE user = ? AND id != ? AND revoked_at IS NULL',
  ).run(new Date().toISOString(), user, keepId);
  return info.changes;
}

export function listSessions(user: string, limit = 50): SessionRecord[] {
  const db = getDb();
  return db.prepare('SELECT * FROM sessions WHERE user = ? ORDER BY last_seen_at DESC LIMIT ?')
    .all(user, limit) as unknown as SessionRecord[];
}