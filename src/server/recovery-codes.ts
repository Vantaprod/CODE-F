import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { getDb } from './db';

const CODE_COUNT = 8;
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const SEGMENT_LEN = 4;
const SEGMENTS = 2; // XXXX-XXXX

function normalizeCode(input: string): string {
  return input.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function generateCode(): string {
  const chars: string[] = [];
  const total = SEGMENT_LEN * SEGMENTS;
  for (let i = 0; i < total; i++) {
    const idx = crypto.randomInt(0, ALPHABET.length);
    chars.push(ALPHABET[idx]);
  }
  const segments: string[] = [];
  for (let s = 0; s < SEGMENTS; s++) {
    segments.push(chars.slice(s * SEGMENT_LEN, (s + 1) * SEGMENT_LEN).join(''));
  }
  return segments.join('-');
}

export type RecoveryCodeStatus = {
  total: number;
  remaining: number;
  generatedAt: string | null;
};

export function getRecoveryCodeStatus(userId: string | null = null): RecoveryCodeStatus {
  const db = getDb();
  const row = userId
    ? (db.prepare(
        'SELECT COUNT(*) AS total, SUM(CASE WHEN used_at IS NULL THEN 1 ELSE 0 END) AS remaining, MIN(created_at) AS generated_at FROM mfa_recovery_codes WHERE user_id = ?',
      ).get(userId) as { total: number; remaining: number | null; generated_at: string | null } | undefined)
    : (db.prepare(
        'SELECT COUNT(*) AS total, SUM(CASE WHEN used_at IS NULL THEN 1 ELSE 0 END) AS remaining, MIN(created_at) AS generated_at FROM mfa_recovery_codes WHERE user_id IS NULL',
      ).get() as { total: number; remaining: number | null; generated_at: string | null } | undefined);

  return {
    total: Number(row?.total ?? 0),
    remaining: Number(row?.remaining ?? 0),
    generatedAt: row?.generated_at ?? null,
  };
}

export function generateRecoveryCodes(userId: string | null = null): { codes: string[]; status: RecoveryCodeStatus } {
  const db = getDb();
  const now = new Date().toISOString();

  if (userId) db.prepare('DELETE FROM mfa_recovery_codes WHERE user_id = ?').run(userId);
  else db.prepare('DELETE FROM mfa_recovery_codes WHERE user_id IS NULL').run();

  const insert = db.prepare(
    'INSERT INTO mfa_recovery_codes (id, code_hash, used_at, created_at, user_id) VALUES (?, ?, NULL, ?, ?)',
  );

  const codes: string[] = [];
  for (let i = 0; i < CODE_COUNT; i++) {
    const code = generateCode();
    const normalized = normalizeCode(code);
    const hash = bcrypt.hashSync(normalized, 10);
    const id = 'rc-' + crypto.randomBytes(8).toString('hex');
    insert.run(id, hash, now, userId);
    codes.push(code);
  }

  return { codes, status: getRecoveryCodeStatus(userId) };
}

export function consumeRecoveryCode(rawCode: string, userId: string | null = null): boolean {
  const normalized = normalizeCode(rawCode);
  if (normalized.length === 0) return false;

  const db = getDb();
  const rows = userId
    ? (db.prepare('SELECT id, code_hash FROM mfa_recovery_codes WHERE used_at IS NULL AND user_id = ?').all(userId) as { id: string; code_hash: string }[])
    : (db.prepare('SELECT id, code_hash FROM mfa_recovery_codes WHERE used_at IS NULL AND user_id IS NULL').all() as { id: string; code_hash: string }[]);

  for (const row of rows) {
    let matches = false;
    try {
      matches = bcrypt.compareSync(normalized, row.code_hash);
    } catch {
      matches = false;
    }
    if (matches) {
      const res = db
        .prepare('UPDATE mfa_recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL')
        .run(new Date().toISOString(), row.id) as { changes: number | bigint };
      if (Number(res.changes) === 1) return true;
    }
  }
  return false;
}

export function clearRecoveryCodes(userId: string | null = null): void {
  try {
    const db = getDb();
    if (userId) db.prepare('DELETE FROM mfa_recovery_codes WHERE user_id = ?').run(userId);
    else db.prepare('DELETE FROM mfa_recovery_codes WHERE user_id IS NULL').run();
  } catch {
    // non-fatal
  }
}