'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { cn, fmtTime } from '@/lib/format';

type MfaStatus = { enabled: boolean; hasSecret: boolean; enabledAt: string | null };
type MfaSetup = { secret: string; uri: string; qr: string };
type RecoveryStatus = { total: number; remaining: number; generatedAt: string | null };

export function MfaPanel() {
  const [status, setStatus] = useState<MfaStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [disablePassword, setDisablePassword] = useState('');
  const [showDisable, setShowDisable] = useState(false);
  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatus | null>(null);
  const [newRecoveryCodes, setNewRecoveryCodes] = useState<string[] | null>(null);

  const load = async () => {
    try {
      const [res, recRes] = await Promise.all([
        fetch('/api/auth/mfa/status', { cache: 'no-store' }),
        fetch('/api/auth/mfa/recovery-codes', { cache: 'no-store' }),
      ]);
      const body = await res.json();
      const recBody = await recRes.json();
      if (body.ok && body.data) setStatus(body.data as MfaStatus);
      if (recBody.ok && recBody.data) setRecoveryStatus(recBody.data as RecoveryStatus);
    } catch {}
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const startSetup = async () => {
    setBusy('setup');
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/mfa/setup', { method: 'POST' });
      const body = await res.json();
      if (body.ok && body.data) {
        setSetup(body.data as MfaSetup);
      } else {
        setFeedback({ ok: false, message: body.error || 'Setup failed' });
      }
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('verify');
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const body = await res.json();
      if (body.ok) {
        setFeedback({ ok: true, message: 'MFA enabled. On next sign-in you will be asked for a 6-digit code.' });
        setSetup(null);
        setCode('');
        await load();
      } else {
        setFeedback({ ok: false, message: body.error || 'Invalid code' });
      }
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  const disable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('disable');
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/mfa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: disablePassword }),
      });
      const body = await res.json();
      if (body.ok) {
        setFeedback({ ok: true, message: 'MFA disabled.' });
        setShowDisable(false);
        setDisablePassword('');
        await load();
      } else {
        setFeedback({ ok: false, message: body.error || 'Disable failed' });
      }
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  const generateRecoveryCodes = async () => {
    setBusy('recovery');
    setFeedback(null);
    try {
      const res = await fetch('/api/auth/mfa/recovery-codes', { method: 'POST' });
      const body = await res.json();
      if (body.ok && body.data) {
        setNewRecoveryCodes(body.data.codes as string[]);
        setRecoveryStatus({
          total: body.data.total,
          remaining: body.data.remaining,
          generatedAt: body.data.generatedAt,
        });
        setFeedback({ ok: true, message: 'New recovery codes generated. Save them now - they will not be shown again.' });
      } else {
        setFeedback({ ok: false, message: body.error || 'Failed to generate recovery codes' });
      }
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  return (
    <Panel
      title="Two-factor authentication"
      subtitle={status?.enabled ? `Enabled${status.enabledAt ? ' - ' + fmtTime(status.enabledAt) : ''}` : 'Not enabled'}
      right={
        status?.enabled
          ? <Badge tone="pos">ENABLED</Badge>
          : <Badge tone="muted">DISABLED</Badge>
      }
      density="tight"
    >
      {feedback ? (
        <div className={cn('mb-2 border px-2 py-1 text-2xs', feedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
          {feedback.message}
        </div>
      ) : null}

      {loading ? (
        <div className="py-4 text-center text-xs text-t2">Loading...</div>
      ) : status?.enabled ? (
        <div className="space-y-2 text-xs">
          <p className="text-t1">
            Two-factor authentication is enabled. You will be prompted for a 6-digit code from your authenticator
            app at sign-in in addition to your password.
          </p>
          {!showDisable ? (
            <button
              type="button"
              onClick={() => setShowDisable(true)}
              className="cf-focus border border-neg/60 bg-neg/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-neg hover:bg-neg/20"
            >
              DISABLE MFA
            </button>
          ) : (
            <form onSubmit={disable} className="space-y-2 border border-line bg-bg1 p-2">
              <div className="cf-label">Confirm with your password</div>
              <input
                type="password"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                placeholder="Password"
                autoComplete="current-password"
                className="cf-focus w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy === 'disable' || disablePassword.length === 0}
                  className="cf-focus border border-neg/60 bg-neg/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-neg hover:bg-neg/20 disabled:opacity-40"
                >
                  {busy === 'disable' ? 'DISABLING...' : 'CONFIRM DISABLE'}
                </button>
                <button
                  type="button"
                  onClick={() => { setShowDisable(false); setDisablePassword(''); }}
                  className="cf-focus border border-line px-2 py-1 text-2xs text-t1 hover:text-t0"
                >
                  CANCEL
                </button>
              </div>
            </form>
          )}

          <div className="mt-3 border-t border-line pt-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="cf-label">Recovery codes</div>
                <div className="mt-0.5 text-2xs text-t2">
                  {recoveryStatus && recoveryStatus.total > 0
                    ? recoveryStatus.remaining + ' of ' + recoveryStatus.total + ' remaining'
                    : 'None generated'}
                </div>
              </div>
              <button
                type="button"
                disabled={busy === 'recovery'}
                onClick={generateRecoveryCodes}
                className="cf-focus border border-accent/60 bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-40"
              >
                {busy === 'recovery' ? 'GENERATING...' : recoveryStatus && recoveryStatus.total > 0 ? 'REGENERATE' : 'GENERATE CODES'}
              </button>
            </div>
            {newRecoveryCodes ? (
              <div className="mt-2 border border-warn/60 bg-warn/10 p-2">
                <div className="cf-label mb-1 text-warn">Save these codes now - shown once</div>
                <div className="grid grid-cols-2 gap-1 cf-num text-xs text-t0">
                  {newRecoveryCodes.map((c, i) => (
                    <div key={i} className="border border-line bg-bg2 px-2 py-0.5 text-center">{c}</div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setNewRecoveryCodes(null)}
                  className="cf-focus mt-2 border border-line px-2 py-1 text-2xs text-t1 hover:text-t0"
                >
                  I HAVE SAVED THESE CODES
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : setup ? (
        <div className="space-y-3">
          <p className="text-xs text-t1">
            1. Scan this QR code with your authenticator app (Google Authenticator, Authy, 1Password, Microsoft
            Authenticator, etc.):
          </p>
          <div className="flex justify-center border border-line bg-bg1 p-3">
            <img src={setup.qr} alt="TOTP QR code" width={240} height={240} />
          </div>
          <div>
            <div className="cf-label mb-1">Or enter this secret manually</div>
            <code className="block border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0 break-all">
              {setup.secret}
            </code>
          </div>
          <p className="text-xs text-t1">
            2. Enter the 6-digit code from your authenticator to confirm:
          </p>
          <form onSubmit={verify} className="flex gap-2">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              maxLength={6}
              autoComplete="one-time-code"
              inputMode="numeric"
              className="cf-focus flex-1 border border-line bg-bg2 px-2 py-1 cf-num text-center text-sm text-t0 tracking-[0.3em]"
            />
            <button
              type="submit"
              disabled={busy === 'verify' || code.length !== 6}
              className="cf-focus border border-accent bg-accent/10 px-3 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-40"
            >
              {busy === 'verify' ? 'VERIFYING...' : 'VERIFY & ENABLE'}
            </button>
          </form>
          <button
            type="button"
            onClick={() => { setSetup(null); setCode(''); }}
            className="cf-focus text-2xs text-t2 hover:text-t0"
          >
            CANCEL SETUP
          </button>
        </div>
      ) : (
        <div className="space-y-2 text-xs">
          <p className="text-t1">
            Add a second authentication factor. On sign-in you will be asked for a 6-digit code from an
            authenticator app in addition to your password. This protects against password compromise.
          </p>
          <button
            type="button"
            disabled={busy === 'setup'}
            onClick={startSetup}
            className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
          >
            {busy === 'setup' ? 'GENERATING...' : 'ENABLE MFA'}
          </button>
        </div>
      )}
    </Panel>
  );
}