'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { cn, fmtTime } from '@/lib/format';

type ApiKeyMeta = {
  id: string;
  name: string;
  key_prefix: string;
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
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState<{ id: string; name: string; plaintext: string } | null>(null);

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
    setCreating(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/settings/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const body = await res.json();
      if (body.ok && body.data) {
        setNewKey({
          id: body.data.key.id,
          name: body.data.key.name,
          plaintext: body.data.plaintextKey,
        });
        setFeedback({ ok: true, message: 'API key created. Copy it now — it will not be shown again.' });
        setName('');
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
    catch { setFeedback({ ok: false, message: 'Copy failed — select manually.' }); }
  };

  if (!visible) return null;

  return (
    <Panel
      title="API keys"
      subtitle={loading ? 'Loading...' : keys.length + ' key(s) · encrypted at rest (AES-256-GCM)'}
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
            Set <span className="cf-num">CODEF_VAULT_KEY</span> in <span className="cf-num">.env.local</span> to a 64-character hex string (32 bytes) and restart the server.
            Generate one with:
          </p>
          <code className="mt-1 block border border-line bg-bg2 px-2 py-1 cf-num text-2xs text-t0 break-all">
            node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
          </code>
        </div>
      ) : null}

      {newKey ? (
        <div className="mb-3 border border-warn/60 bg-warn/10 p-2">
          <div className="cf-label mb-1 text-warn">Save this API key now — shown once</div>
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
            <span className="text-2xs text-t2">Name: {newKey.name}</span>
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

      <form onSubmit={create} className="mb-3 grid gap-2 border border-line bg-bg1 p-2 md:grid-cols-[1fr_auto]">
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
        <div className="flex items-end">
          <button
            type="submit"
            disabled={creating || name.trim().length < 2 || !vaultConfigured}
            className="cf-focus w-full border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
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
                  <td className="px-2 py-1 cf-num text-2xs text-t1">{k.key_prefix}…</td>
                  <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(k.created_at)}</td>
                  <td className="px-2 py-1 text-2xs text-t2">{k.created_by}</td>
                  <td className="px-2 py-1 cf-num text-2xs text-t2">{k.last_used_at ? fmtTime(k.last_used_at) : '—'}</td>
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
        Keys are shown once at creation and stored encrypted at rest with AES-256-GCM. External API authentication via these keys is not wired yet — this panel and vault form the foundation for future broker and API integrations.
      </p>
    </Panel>
  );
}