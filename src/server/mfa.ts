import { getSetting, setSetting } from './db';
import { clearRecoveryCodes } from './recovery-codes';

export function getMfaEnabled(): boolean {
  return getSetting('mfa_enabled') === 'true';
}

export function getMfaSecret(): string | null {
  const s = getSetting('mfa_secret');
  if (!s || s.trim().length === 0) return null;
  return s;
}

export function getMfaEnabledAt(): string | null {
  const v = getSetting('mfa_enabled_at');
  if (!v || v.trim().length === 0) return null;
  return v;
}

export function setMfaSecret(secret: string): void {
  setSetting('mfa_secret', secret);
}

export function enableMfa(): void {
  setSetting('mfa_enabled', 'true');
  setSetting('mfa_enabled_at', new Date().toISOString());
}

export function disableMfa(): void {
  setSetting('mfa_enabled', 'false');
  setSetting('mfa_secret', '');
  setSetting('mfa_enabled_at', '');
  clearRecoveryCodes();
}