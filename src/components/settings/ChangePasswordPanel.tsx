'use client';

import { useState } from 'react';
import { Panel } from '@/components/ui/primitives';
import { cn } from '@/lib/format';

export function ChangePasswordPanel() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newPassword.length < 8) {
      setFeedback({ ok: false, message: 'New password must be at least 8 characters' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ ok: false, message: 'New password and confirmation do not match' });
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const body = await res.json();
      if (body.ok) {
        setFeedback({
          ok: true,
          message: 'Password changed.' + (body.data?.revokedOtherSessions ? ' ' + body.data.revokedOtherSessions + ' other session(s) signed out.' : ''),
        });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setFeedback({ ok: false, message: body.error || 'Password change failed' });
      }
    } catch (e2) {
      setFeedback({ ok: false, message: String(e2) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Change password" subtitle="For named users" density="tight">
      {feedback ? (
        <div className={cn('mb-2 border px-2 py-1 text-2xs', feedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
          {feedback.message}
        </div>
      ) : null}
      <form onSubmit={submit} className="grid gap-2 md:grid-cols-3">
        <div>
          <label className="cf-label text-2xs">Current password</label>
          <input
            type="password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            autoComplete="current-password"
            className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0"
          />
        </div>
        <div>
          <label className="cf-label text-2xs">New password (min 8)</label>
          <input
            type="password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
            className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0"
          />
        </div>
        <div>
          <label className="cf-label text-2xs">Confirm new password</label>
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
            className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0"
          />
        </div>
        <div className="md:col-span-3 flex items-center justify-between gap-2">
          <span className="text-2xs text-t2">Other sessions for your account will be revoked on success.</span>
          <button
            type="submit"
            disabled={busy || !currentPassword || !newPassword || !confirmPassword}
            className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
          >
            {busy ? 'CHANGING...' : 'CHANGE PASSWORD'}
          </button>
        </div>
      </form>
    </Panel>
  );
}