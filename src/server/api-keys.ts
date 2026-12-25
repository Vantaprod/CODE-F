import crypto from 'node:crypto';
import { getDb } from './db';
import { encryptSecret, decryptSecret, isVaultConfigured } from './vault';

export type ApiKeyMeta = {
  id: string;
  name: string;
  key_prefix: string;
  role: string;
  created_at: string;
  created_by: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

const META_COLS = 'id, name, key_prefix, role, created_at, created_by, last_used_at, revoked_at';

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function listApiKeys(): ApiKeyMeta[] {
  const db = getDb();
  return db
    .prepare('SELECT ' + META_COLS + ' FROM api_keys ORDER BY created_at DESC')
    .all() as unknown as ApiKeyMeta[];
}

export function countActiveApiKeys(): number {
  const db = getDb();
  const row = db
    .prepare('SELECT COUNT(*) AS n FROM api_keys WHERE revoked_at IS NULL')
    .get() as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

export function createApiKey(input: { name: string; actor: string; role?: string }): {
  meta: ApiKeyMeta;
  plaintextKey: string;
} {
  if (!isVaultConfigured()) {
    throw new Error('VAULT_NOT_CONFIGURED');
  }
  const db = getDb();
  const id = 'key-' + crypto.randomBytes(8).toString('hex');
  const raw = 'cf_' + crypto.randomBytes(24).toString('hex');
  const prefix = raw.slice(0, 12);
  const hash = sha256Hex(raw);
  const encrypted = encryptSecret(raw);
  const now = new Date().toISOString();
  const role = input.role ?? 'viewer';

  db.prepare(
    'INSERT INTO api_keys (id, name, key_prefix, key_hash, encrypted_key, created_at, created_by, role, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)',
  ).run(id, input.name, prefix, hash, encrypted, now, input.actor, role);

  const row = db
    .prepare('SELECT ' + META_COLS + ' FROM api_keys WHERE id = ?')
    .get(id) as ApiKeyMeta | undefined;
  if (!row) throw new Error('api key insert failed');

  return { meta: row, plaintextKey: raw };
}

export function revokeApiKey(id: string): boolean {
  const db = getDb();
  const res = db
    .prepare('UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
    .run(new Date().toISOString(), id) as { changes: number | bigint };
  return Number(res.changes) === 1;
}

export function deleteApiKey(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM api_keys WHERE id = ?').run(id) as { changes: number | bigint };
  return Number(res.changes) === 1;
}

/**
 * Verify a plaintext API key. Returns { id, name, role, created_by } on success.
 * Also enforces: if the creator is a named user and is disabled/deleted, the key is invalid.
 * Constant-time hash comparison; updates last_used_at on success.
 */
export function verifyApiKey(plaintextKey: string): { id: string; name: string; role: string; created_by: string } | null {
  try {
    const db = getDb();
    const hash = sha256Hex(plaintextKey);
    const row = db
      .prepare('SELECT id, name, role, created_by, key_hash, revoked_at FROM api_keys WHERE key_hash = ?')
      .get(hash) as { id: string; name: string; role: string; created_by: string; key_hash: string; revoked_at: string | null } | undefined;
    if (!row) return null;
    if (row.revoked_at) return null;

    const a = Buffer.from(hash, 'hex');
    const b = Buffer.from(row.key_hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

    // If the creator is a named user and is disabled/deleted, the key is invalid
    if (row.created_by && row.created_by !== 'local-user') {
      try {
        const owner = db
          .prepare('SELECT disabled_at FROM users WHERE username = ?')
          .get(row.created_by) as { disabled_at: string | null } | undefined;
        if (!owner || owner.disabled_at) return null;
      } catch {
        // ignore owner lookup errors — treat as valid (fail open for DB hiccup)
      }
    }

    try {
      db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(new Date().toISOString(), row.id);
    } catch {}

    return { id: row.id, name: row.name, role: row.role, created_by: row.created_by };
  } catch {
    return null;
  }
}

export function decryptApiKeyForInternalUse(id: string): string | null {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT encrypted_key FROM api_keys WHERE id = ?')
      .get(id) as { encrypted_key: string } | undefined;
    if (!row) return null;
    return decryptSecret(row.encrypted_key);
  } catch {
    return null;
  }
}