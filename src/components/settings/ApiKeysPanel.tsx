'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { cn, fmtTime } from '@/lib/format';
import { Dropdown } from '@/components/ui/Dropdown';

type ApiKeyMeta = {
  id: string;
  name: string;
  key_prefix: string;
  role: string;
  created_at: string;
  created_by: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

export function ApiKeysPanel() {
  const [keys, setKeys] = useState<ApiKeyMeta[]>([]);
  const [vaultConfigured, setVaultConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [name, setName] = useState('');
  const [role, setRole] = useState<string>('viewer');
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<{ id: string; name: string; role: string; plaintext: string } | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/settings/api-keys', { cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      if (body.ok && body.data) {
        setKeys((body.data.keys ?? []) as ApiKeyMeta[]);
        setVaultConfigured(!!body.data.vaultConfigured);
        setError(null);
        setVisible(true);
      } else {
        setError(body.error || 'Failed to load API keys');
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
    if (name.trim().length < 2) {
      setFeedback({ ok: false, message: 'Name must be at least 2 characters' });
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/settings/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, role }),
      });
      const body = await res.json();
      if (body.ok && body.data) {
        setNewKey({
          id: body.data.key.id,
          name: body.data.key.name,
          role: body.data.key.role || role,
          plaintext: body.data.plaintextKey,
        });
        setFeedback({ ok: true, message: 'API key created. Copy it now - it will not be shown again.' });
        setName('');
        setRole('viewer');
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

  const revoke = async (id: string) => {
    setBusy(id + ':revoke');
    setFeedback(null);
    try {
      const res = await fetch('/api/settings/api-keys/' + id, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'revoke' }),
      });
      const body = await res.json();
      if (body.ok) await load();
      else setFeedback({ ok: false, message: body.error || 'Revoke failed' });
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  const remove = async (k: ApiKeyMeta) => {
    if (!confirm('Delete API key "' + k.name + '" permanently? This cannot be undone.')) return;
    setBusy(k.id + ':delete');
    setFeedback(null);
    try {
      const res = await fetch('/api/settings/api-keys/' + k.id, { method: 'DELETE' });
      const body = await res.json();
      if (body.ok) await load();
      else setFeedback({ ok: false, message: body.error || 'Delete failed' });
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  const copyKey = async (val: string) => {
    try { await navigator.clipboard.writeText(val); setFeedback({ ok: true, message: 'Copied to clipboard.' }); }
    catch { setFeedback({ ok: false, message: 'Copy failed - select manually.' }); }
  };

  if (!visible) return null;

  return (
    <Panel
      title="API keys"
      subtitle={loading ? 'Loading...' : keys.length + ' key(s) - encrypted at rest (AES-256-GCM)'}
      density="tight"
    >
      {feedback ? (
        <div className={cn('mb-2 border px-2 py-1 text-2xs', feedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
          {feedback.message}
        </div>
      ) : null}

      {error ? (
        <div className="mb-2 border border-neg/50 bg-neg/10 px-2 py-1 text-2xs text-neg">{error}</div>
      ) : null}

      {!vaultConfigured ? (
        <div className="mb-3 border border-warn/60 bg-warn/10 p-2 text-2xs">
          <div className="cf-label mb-1 text-warn">Vault not configured</div>
          <p className="text-t1">
            Set <span className="cf-num">CODEF_VAULT_KEY</span> in <span className="cf-num">.env.local</span> (64-hex) or let the local DB vault auto-initialize.
          </p>
        </div>
      ) : (
        <div className="mb-2 text-2xs text-t2">
          Vault active. Keys are encrypted at rest with AES-256-GCM and shown only once at creation.
        </div>
      )}

      {newKey ? (
        <div className="mb-3 border border-warn/60 bg-warn/10 p-2">
          <div className="cf-label mb-1 text-warn">Save this API key now - shown once</div>
          <div className="flex items-center gap-2">
            <code className="flex-1 border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0 break-all">
              {newKey.plaintext}
            </code>
            <button
              type="button"
              onClick={() => copyKey(newKey.plaintext)}
              className="cf-focus border border-line px-2 py-1 text-2xs text-t1 hover:text-t0"
            >
              COPY
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="text-2xs text-t2">Name: {newKey.name} - Role: {newKey.role}</span>
            <button
              type="button"
              onClick={() => setNewKey(null)}
              className="cf-focus ml-auto border border-line px-2 py-1 text-2xs text-t1 hover:text-t0"
            >
              I HAVE SAVED THIS KEY
            </button>
          </div>
        </div>
      ) : null}

      <form
        onSubmit={create}
        className="mb-3 border border-line bg-bg1 p-2"
        style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 200px auto', gap: '8px', alignItems: 'end' }}
      >
        <div>
          <label className="cf-label text-2xs">Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. bot-prod, read-only-dashboard"
            className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0"
            autoComplete="off"
          />
        </div>
        <div>
          <label className="cf-label text-2xs">Role</label>
          <Dropdown
            value={role}
            onChange={(v) => setRole(v)}
            options={[
              { value: 'viewer', label: 'Viewer (read-only)' },
              { value: 'trader', label: 'Trader (deploy / orders)' },
              { value: 'risk_officer', label: 'Risk Officer (kill switch, mode, limits)' },
              { value: 'admin', label: 'Admin (full access)' },
            ]}
            ariaLabel="Role"
            width={220}
            searchable={false}
            className="w-full"
          />
        </div>
        <div>
          <button
            type="submit"
            disabled={creating || name.trim().length < 2}
            className="cf-focus border border-accent bg-accent/10 px-3 py-1.5 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
          >
            {creating ? '...' : 'CREATE KEY'}
          </button>
        </div>
      </form>

      {loading ? (
        <div className="py-4 text-center text-xs text-t2">Loading API keys...</div>
      ) : keys.length === 0 ? (
        <div className="text-xs text-t2">No API keys yet.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line">
                <th className="cf-label px-2 py-1.5 text-left">Name</th>
                <th className="cf-label px-2 py-1.5 text-left">Prefix</th>
                <th className="cf-label px-2 py-1.5 text-left">Role</th>
                <th className="cf-label px-2 py-1.5 text-left">Created</th>
                <th className="cf-label px-2 py-1.5 text-left">By</th>
                <th className="cf-label px-2 py-1.5 text-left">Last used</th>
                <th className="cf-label px-2 py-1.5 text-left">Status</th>
                <th className="cf-label px-2 py-1.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className="border-b border-line/60">
                  <td className="px-2 py-1 font-semibold text-t0">{k.name}</td>
                  <td className="px-2 py-1 cf-num text-2xs text-t1">{k.key_prefix}...</td>
                  <td className="px-2 py-1">
                    <Badge tone={k.role === 'admin' ? 'accent' : k.role === 'risk_officer' ? 'warn' : k.role === 'trader' ? 'pos' : 'muted'}>{k.role}</Badge>
                  </td>
                  <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(k.created_at)}</td>
                  <td className="px-2 py-1 text-2xs text-t2">{k.created_by}</td>
                  <td className="px-2 py-1 cf-num text-2xs text-t2">{k.last_used_at ? fmtTime(k.last_used_at) : '-'}</td>
                  <td className="px-2 py-1">
                    <Badge tone={k.revoked_at ? 'neg' : 'pos'}>{k.revoked_at ? 'REVOKED' : 'ACTIVE'}</Badge>
                  </td>
                  <td className="px-2 py-1 text-right">
                    <div className="inline-flex gap-1">
                      {!k.revoked_at ? (
                        <button
                          type="button"
                          disabled={busy === k.id + ':revoke'}
                          onClick={() => revoke(k.id)}
                          className="cf-focus border border-warn/60 bg-warn/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-warn hover:bg-warn/20 disabled:opacity-40"
                        >
                          {busy === k.id + ':revoke' ? '...' : 'REVOKE'}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy === k.id + ':delete'}
                        onClick={() => remove(k)}
                        className="cf-focus border border-neg/60 bg-neg/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-neg hover:bg-neg/20 disabled:opacity-40"
                      >
                        {busy === k.id + ':delete' ? '...' : 'DELETE'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="mt-2 text-2xs text-t2">
        API keys work via <span className="cf-num">x-api-key</span> header on opted-in routes (strategies/deployed, orders/submit). External auth via role is enforced server-side.
      </p>
    </Panel>
  );
}