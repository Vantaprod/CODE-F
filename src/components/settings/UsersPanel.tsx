'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { Select } from '@/components/ui/Select';
import { cn, fmtTime } from '@/lib/format';

type Role = 'viewer' | 'trader' | 'risk_officer' | 'admin';

type User = {
  id: string;
  username: string;
  role: Role;
  created_at: string;
  updated_at: string;
  disabled_at: string | null;
  last_login_at: string | null;
};

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: 'viewer', label: 'Viewer' },
  { value: 'trader', label: 'Trader' },
  { value: 'risk_officer', label: 'Risk Officer' },
  { value: 'admin', label: 'Admin' },
];

const ROLE_HINTS: Record<Role, string> = {
  viewer: 'Read-only. Cannot deploy or trigger the kill switch.',
  trader: 'Can deploy, pause, and undeploy strategies.',
  risk_officer: 'Can trigger and clear the kill switch.',
  admin: 'Full access including user management.',
};

export function UsersPanel() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [newUsername, setNewUsername] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newRole, setNewRole] = useState<Role>('viewer');
  const [creating, setCreating] = useState(false);

  const load = async () => {
    try {
      const res = await fetch('/api/users', { cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      if (body.ok && body.data?.users) {
        setUsers(body.data.users as User[]);
        setError(null);
        setVisible(true);
      } else {
        setError(body.error || 'Failed to load users');
        setVisible(true);
      }
    } catch (e) {
      setError(String(e));
      setVisible(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newUsername.trim().length < 2) {
      setFeedback({ ok: false, message: 'Username must be at least 2 characters' });
      return;
    }
    if (newPassword.length < 8) {
      setFeedback({
        ok: false,
        message: 'Password must be at least 8 characters (currently ' + newPassword.length + ')',
      });
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: newUsername, password: newPassword, role: newRole }),
      });
      const body = await res.json();
      if (body.ok) {
        setFeedback({
          ok: true,
          message: body.data?.firstUser
            ? 'First user created (' + newUsername + ', admin). Sign out and sign back in with this username - the env password will no longer work.'
            : 'User ' + newUsername + ' created.',
        });
        setNewUsername('');
        setNewPassword('');
        setShowPassword(false);
        setNewRole('viewer');
        await load();
      } else {
        setFeedback({ ok: false, message: body.error || 'Create failed' });
      }
    } catch (e2) {
      setFeedback({ ok: false, message: String(e2) });
    } finally {
      setCreating(false);
    }
  };

  const changeRole = async (id: string, role: Role) => {
    setBusy(id + ':role');
    setFeedback(null);
    try {
      const res = await fetch('/api/users/' + id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const body = await res.json();
      if (body.ok) await load();
      else setFeedback({ ok: false, message: body.error || 'Role change failed' });
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  const toggleDisable = async (u: User) => {
    setBusy(u.id + ':toggle');
    setFeedback(null);
    try {
      const res = await fetch('/api/users/' + u.id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ disabled: !u.disabled_at }),
      });
      const body = await res.json();
      if (body.ok) await load();
      else setFeedback({ ok: false, message: body.error || 'Toggle failed' });
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  const remove = async (u: User) => {
    if (!confirm('Delete user ' + u.username + '? This cannot be undone.')) return;
    setBusy(u.id + ':delete');
    setFeedback(null);
    try {
      const res = await fetch('/api/users/' + u.id, { method: 'DELETE' });
      const body = await res.json();
      if (body.ok) await load();
      else setFeedback({ ok: false, message: body.error || 'Delete failed' });
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  if (!visible) return null;

  const isFirst = !loading && users.length === 0;
  const pwOk = newPassword.length >= 8;
  const formOk = newUsername.trim().length >= 2 && newPassword.length > 0;

  return (
    <Panel
      title="Users"
      subtitle={loading ? 'Loading...' : users.length + ' user(s) - role-based access control'}
      density="tight"
    >
      {feedback ? (
        <div className={cn('mb-2 border px-2 py-1 text-2xs', feedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
          {feedback.message}
        </div>
      ) : null}

      {error ? (
        <div className="border border-neg/50 bg-neg/10 px-2 py-1 text-2xs text-neg">{error}</div>
      ) : null}

      {isFirst ? (
        <div className="mb-3 border border-warn/60 bg-warn/10 p-2 text-2xs">
          <div className="cf-label mb-1 text-warn">First user must be an admin</div>
          <p className="text-t1">
            Creating the first user switches login to the users table. <strong>CODEF_AUTH_PASSWORD_HASH</strong> env login will stop working.
            Make sure you know the admin password before creating. Subsequent users can be any role.
          </p>
        </div>
      ) : null}

      <form onSubmit={create} className="mb-3 grid gap-2 border border-line bg-bg1 p-2 md:grid-cols-[1fr_1fr_160px_auto]">
        <div>
          <label className="cf-label text-2xs">Username</label>
          <input
            type="text"
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0"
            autoComplete="off"
          />
        </div>
        <div>
          <label className="cf-label text-2xs">
            Password <span className={pwOk ? 'text-pos' : 'text-warn'}>({newPassword.length}/8 min)</span>
          </label>
          <div className="relative mt-0.5">
            <input
              type={showPassword ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="cf-focus w-full border border-line bg-bg2 px-2 py-1 pr-8 text-xs text-t0"
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              title={showPassword ? 'Hide password' : 'Show password'}
              className="cf-focus absolute inset-y-0 right-0 flex w-7 items-center justify-center text-t2 hover:text-t0"
            >
              {showPassword ? ' ' : ' '}
            </button>
          </div>
        </div>
        <div>
          <label className="cf-label text-2xs">Role</label>
          <Select
            value={newRole}
            onChange={(v) => setNewRole(v as Role)}
            options={ROLE_OPTIONS}
            size="sm"
            className="mt-0.5 w-full"
            ariaLabel="Role"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={creating || !formOk}
            className="cf-focus w-full border border-accent bg-accent/10 px-3 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
          >
            {creating ? '...' : 'CREATE'}
          </button>
        </div>
        {!isFirst ? (
          <div className="md:col-span-4 text-2xs text-t2">{ROLE_HINTS[newRole]}</div>
        ) : null}
      </form>

      {loading ? (
        <div className="py-4 text-center text-xs text-t2">Loading users...</div>
      ) : users.length === 0 ? (
        <div className="text-xs text-t2">
          No users yet. The system is currently using the env password hash (single-user mode). Create an admin above to enable multi-user auth.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line">
                <th className="cf-label px-2 py-1.5 text-left">Username</th>
                <th className="cf-label px-2 py-1.5 text-left">Role</th>
                <th className="cf-label px-2 py-1.5 text-left">Status</th>
                <th className="cf-label px-2 py-1.5 text-left">Created</th>
                <th className="cf-label px-2 py-1.5 text-left">Last login</th>
                <th className="cf-label px-2 py-1.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className="border-b border-line/60">
                  <td className="px-2 py-1 font-semibold text-t0">{u.username}</td>
                  <td className="px-2 py-1">
                    <Select
                      value={u.role}
                      onChange={(v) => changeRole(u.id, v as Role)}
                      options={ROLE_OPTIONS}
                      size="sm"
                      className="min-w-[120px]"
                      ariaLabel={'Role for ' + u.username}
                    />
                  </td>
                  <td className="px-2 py-1">
                    <Badge tone={u.disabled_at ? 'neg' : 'pos'}>{u.disabled_at ? 'DISABLED' : 'ACTIVE'}</Badge>
                  </td>
                  <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(u.created_at)}</td>
                  <td className="px-2 py-1 cf-num text-2xs text-t2">{u.last_login_at ? fmtTime(u.last_login_at) : '-'}</td>
                  <td className="px-2 py-1 text-right">
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        disabled={busy === u.id + ':toggle'}
                        onClick={() => toggleDisable(u)}
                        className={cn(
                          'cf-focus border px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider disabled:opacity-40',
                          u.disabled_at
                            ? 'border-pos/60 bg-pos/10 text-pos hover:bg-pos/20'
                            : 'border-warn/60 bg-warn/10 text-warn hover:bg-warn/20',
                        )}
                      >
                        {busy === u.id + ':toggle' ? '...' : u.disabled_at ? 'ENABLE' : 'DISABLE'}
                      </button>
                      <button
                        type="button"
                        disabled={busy === u.id + ':delete'}
                        onClick={() => remove(u)}
                        className="cf-focus border border-neg/60 bg-neg/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-neg hover:bg-neg/20 disabled:opacity-40"
                      >
                        {busy === u.id + ':delete' ? '...' : 'DELETE'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 border-t border-line pt-2 text-2xs text-t2">
        <div className="cf-label mb-1">Role capabilities</div>
        <ul className="space-y-0.5">
          {(Object.keys(ROLE_HINTS) as Role[]).map((r) => (
            <li key={r}><span className="cf-num text-t0">{r}</span> - {ROLE_HINTS[r]}</li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}