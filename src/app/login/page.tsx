'use client';

import { useState } from 'react';
import { Watermark } from '@/components/ui/Watermark';
import { SystemHud } from '@/components/ui/SystemHud';

export default function LoginPage() {
  const [step, setStep] = useState<'password' | 'mfa'>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [mfaMode, setMfaMode] = useState<'totp' | 'recovery'>('totp');
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submitPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const body = await res.json();
      if (body.ok) {
        // Full page reload — AppShell remounts with fresh useSession state.
        // SPA navigation (router.push) leaves AppShell's cached
        // session.authenticated=false in place and its effect would bounce
        // back to /login. This avoids the double-login.
        window.location.href = '/';
      } else if (body.code === 'MFA_REQUIRED') {
        setStep('mfa');
      } else {
        setError(body.error || 'Login failed');
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const submitMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = mfaMode === 'recovery'
        ? { username, password, recoveryCode }
        : { username, password, totp: mfaCode };
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (body.ok) {
        window.location.href = '/';
      } else {
        setError(body.error || 'Invalid code');
        if (mfaMode === 'recovery') {
          setRecoveryCode('');
        } else {
          setMfaCode('');
        }
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const backToPassword = () => {
    setStep('password');
    setMfaMode('totp');
    setMfaCode('');
    setRecoveryCode('');
    setError(null);
  };

  return (
    <div className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-bg0 p-6">
      <SystemHud />
      <Watermark />
      {step === 'password' ? (
        <form
          onSubmit={submitPassword}
          className="relative z-10 w-full max-w-sm border border-line bg-bg1 p-6"
        >
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center border border-accent/60 bg-accent/10">
              <span className="cf-num text-2xs font-bold text-accent">CF</span>
            </span>
            <div>
              <div className="text-sm font-bold tracking-[0.14em] text-t0">CODE-F</div>
              <div className="text-[9px] tracking-[0.18em] text-t2">FINANCIAL INTELLIGENCE</div>
            </div>
          </div>

          <div className="mt-5 cf-label">Sign in</div>
          <div className="mt-1">
            <input
              type="text"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              autoComplete="username"
              className="cf-focus w-full border border-line bg-bg2 px-2 py-1.5 text-sm text-t0 placeholder:text-t2"
            />
          </div>
          <div className="relative mt-1">
            <input
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="cf-focus w-full border border-line bg-bg2 px-2 py-1.5 pr-10 text-sm text-t0 placeholder:text-t2"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              title={showPassword ? 'Hide password' : 'Show password'}
              className="cf-focus absolute inset-y-0 right-0 flex w-9 items-center justify-center text-t2 hover:text-t0"
            >
              {showPassword ? (
                <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2.5 10s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5z" />
                  <circle cx="10" cy="10" r="2.2" />
                  <line x1="3" y1="17" x2="17" y2="3" />
                </svg>
              ) : (
                <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2.5 10s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5z" />
                  <circle cx="10" cy="10" r="2.2" />
                </svg>
              )}
            </button>
          </div>
          <button
            type="submit"
            disabled={busy || password.length === 0}
            className="cf-focus mt-3 w-full border border-accent bg-accent/10 px-2 py-2 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
          >
            {busy ? 'SIGNING IN...' : 'SIGN IN'}
          </button>
          {error ? (
            <div className="mt-2 border border-neg/50 bg-neg/10 px-2 py-1.5 text-2xs text-neg">{error}</div>
          ) : null}

          <div className="mt-4 border-t border-line pt-3 text-2xs text-t2">
            <p>
              Enter your username + password if users exist (Settings -&gt; Users). In single-user mode
              (<span className="cf-num">CODEF_AUTH_PASSWORD_HASH</span> only, no users), leave username blank.
            </p>
          </div>
        </form>
      ) : (
        <form
          onSubmit={submitMfa}
          className="relative z-10 w-full max-w-sm border border-line bg-bg1 p-6"
        >
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center border border-accent/60 bg-accent/10">
              <span className="cf-num text-2xs font-bold text-accent">CF</span>
            </span>
            <div>
              <div className="text-sm font-bold tracking-[0.14em] text-t0">CODE-F</div>
              <div className="text-[9px] tracking-[0.18em] text-t2">TWO-FACTOR</div>
            </div>
          </div>

          <div className="mt-5 cf-label">
            {mfaMode === 'totp' ? 'Two-factor authentication' : 'Recovery code'}
          </div>
          <p className="mt-1 text-2xs text-t2">
            {mfaMode === 'totp'
              ? 'Enter the 6-digit code from your authenticator app.'
              : 'Enter one of your single-use recovery codes.'}
          </p>
          {mfaMode === 'totp' ? (
            <input
              type="text"
              autoFocus
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              maxLength={6}
              autoComplete="one-time-code"
              inputMode="numeric"
              className="cf-focus mt-2 w-full border border-line bg-bg2 px-2 py-2 cf-num text-center text-lg text-t0 tracking-[0.5em] placeholder:text-t2"
            />
          ) : (
            <input
              type="text"
              autoFocus
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX"
              autoComplete="off"
              className="cf-focus mt-2 w-full border border-line bg-bg2 px-2 py-2 cf-num text-center text-sm text-t0 tracking-[0.2em] placeholder:text-t2"
            />
          )}
          <button
            type="submit"
            disabled={busy || (mfaMode === 'totp' ? mfaCode.length !== 6 : recoveryCode.trim().length === 0)}
            className="cf-focus mt-3 w-full border border-accent bg-accent/10 px-2 py-2 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
          >
            {busy ? 'VERIFYING...' : 'VERIFY'}
          </button>
          {error ? (
            <div className="mt-2 border border-neg/50 bg-neg/10 px-2 py-1.5 text-2xs text-neg">{error}</div>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setMfaMode((m) => (m === 'totp' ? 'recovery' : 'totp'));
              setError(null);
              setMfaCode('');
              setRecoveryCode('');
            }}
            className="cf-focus mt-2 block w-full text-left text-2xs text-accent hover:underline"
          >
            {mfaMode === 'totp' ? 'Use a recovery code' : 'Use authenticator code'}
          </button>
          <button
            type="button"
            onClick={backToPassword}
            className="cf-focus mt-3 text-2xs text-t2 hover:text-t0"
          >
            ← Use a different password
          </button>
        </form>
      )}
    </div>
  );
}