import crypto from 'node:crypto';
import { getSetting, setSetting } from './db';

/**
 * AES-256-GCM vault for secrets at rest.
 * Key resolution order:
 *   1. CODEF_VAULT_KEY env (64 hex chars or 32-byte base64)
 *   2. settings.vault_key_db (persisted in SQLite)
 *   3. auto-generated and saved to settings (unless CODEF_VAULT_DISABLE_AUTO_INIT=true)
 */

function parseKey(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex');
  try {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === 32) return buf;
  } catch {}
  return null;
}

export function getVaultKey(): Buffer | null {
  const envKey = parseKey(process.env.CODEF_VAULT_KEY || '');
  if (envKey) return envKey;

  try {
    const dbRaw = getSetting('vault_key_db') || '';
    const dbKey = parseKey(dbRaw);
    if (dbKey) return dbKey;

    if (process.env.CODEF_VAULT_DISABLE_AUTO_INIT === 'true') return null;
    const generated = crypto.randomBytes(32).toString('hex');
    setSetting('vault_key_db', generated);
    return Buffer.from(generated, 'hex');
  } catch {
    return null;
  }
}

export function getVaultSource(): 'env' | 'db' | 'none' {
  if (parseKey(process.env.CODEF_VAULT_KEY || '')) return 'env';
  try {
    if (parseKey(getSetting('vault_key_db') || '')) return 'db';
    if (process.env.CODEF_VAULT_DISABLE_AUTO_INIT === 'true') return 'none';
    const generated = crypto.randomBytes(32).toString('hex');
    setSetting('vault_key_db', generated);
    return 'db';
  } catch {
    return 'none';
  }
}

export function isVaultConfigured(): boolean {
  return getVaultKey() !== null;
}

export function encryptSecret(plaintext: string): string {
  const key = getVaultKey();
  if (!key) throw new Error('Vault key not configured — set CODEF_VAULT_KEY (64 hex chars)');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return 'v1:' + iv.toString('hex') + ':' + tag.toString('hex') + ':' + encrypted.toString('hex');
}

export function decryptSecret(encoded: string): string {
  const key = getVaultKey();
  if (!key) throw new Error('Vault key not configured — set CODEF_VAULT_KEY (64 hex chars)');
  const parts = encoded.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Invalid vault payload');
  const iv = Buffer.from(parts[1], 'hex');
  const tag = Buffer.from(parts[2], 'hex');
  const data = Buffer.from(parts[3], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  return decrypted.toString('utf8');
}