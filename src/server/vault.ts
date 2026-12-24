import crypto from 'node:crypto';

/**
 * AES-256-GCM vault for secrets at rest.
 * Key is read from CODEF_VAULT_KEY (64 hex chars or 32-byte base64).
 * If not configured, isVaultConfigured() returns false and encryptSecret throws.
 */

function parseKey(raw: string): Buffer | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  // 64 hex chars = 32 bytes
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  // base64 (allow padding)
  try {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === 32) return buf;
  } catch {
    // ignore
  }
  return null;
}

export function getVaultKey(): Buffer | null {
  const raw = process.env.CODEF_VAULT_KEY || '';
  return parseKey(raw);
}

export function isVaultConfigured(): boolean {
  return getVaultKey() !== null;
}

export function encryptSecret(plaintext: string): string {
  const key = getVaultKey();
  if (!key) throw new Error('Vault key not configured — set CODEF_VAULT_KEY (64 hex chars)');
  const iv = crypto.randomBytes(12); // 96-bit nonce for GCM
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