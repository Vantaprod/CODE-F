'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { fmtPrice } from '@/lib/format';

type Broker = { id: string; name: string; class: string; supported_asset_classes: string; is_enabled: number; created_at: string };
type Account = { id: string; name: string; currency: string; initial_balance: number; cash: number; peak_equity: number; realized_pnl: number; account_type?: string; created_at: string; updated_at: string };
type Connection = {
  account_id: string;
  broker_id: string;
  broker_login: string;
  broker_server: string;
  account_mode: string;
  hedging_mode: string | null;
  worker_endpoint: string;
  worker_status: string;
  worker_pid?: number | null;
  worker_started_at?: string | null;
  last_heartbeat_at: string | null;
  last_connected_at: string | null;
  last_error: string | null;
};

type ApiResponse = { ok: boolean; data?: { brokers: Broker[]; accounts: Account[]; connections: Connection[] }; error?: string };

export default function BrokersPage() {
  const [data, setData] = useState<ApiResponse['data'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [showConnect, setShowConnect] = useState(false);
  const [connectAccountId, setConnectAccountId] = useState('');
  const [brokerLogin, setBrokerLogin] = useState('10014308580');
  const [brokerServer, setBrokerServer] = useState('MetaQuotes-Demo');
  const [brokerPassword, setBrokerPassword] = useState('');
  const [accountMode, setAccountMode] = useState<'demo' | 'live'>('demo');
  const [workerEndpoint, setWorkerEndpoint] = useState('http://127.0.0.1:3105');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    try {
      const r = await fetch('/api/brokers', { cache: 'no-store' });
      const b = (await r.json()) as ApiResponse;
      if (b.ok && b.data) { setData(b.data); setError(null); }
      else setError(b.error || 'Failed to load brokers');
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => { void load(); }, 15000);
    return () => clearInterval(t);
  }, []);

  const openConnect = () => {
    const ts = new Date().toTimeString().slice(0, 8).replace(/:/g, '');
    setConnectAccountId('mt5-demo-' + ts);
    setConnectError(null);
    setNewSecret(null);
    setShowConnect(true);
  };

  const submitConnect = async () => {
    setConnecting(true);
    setConnectError(null);
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(connectAccountId)}/connection`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          broker_login: brokerLogin,
          broker_server: brokerServer,
          broker_password: brokerPassword,
          account_mode: accountMode,
          worker_endpoint: workerEndpoint,
        }),
      });
      const b = await r.json();
      if (!b.ok) { setConnectError(b.error || 'Failed to save connection'); return; }
      setNewSecret(b.data?.worker_secret_plaintext ?? null);
      setShowConnect(false);
      await load();
    } catch (e) { setConnectError(String(e)); }
    finally { setConnecting(false); }
  };

  const workerAction = async (accountId: string, action: 'start' | 'stop') => {
    setBusyId(accountId);
    try {
      await fetch(`/api/accounts/${encodeURIComponent(accountId)}/connection/worker/${action}`, { method: 'POST' });
      await load();
    } finally { setBusyId(null); }
  };

  const connByAccount = new Map<string, Connection>();
  (data?.connections ?? []).forEach((c) => connByAccount.set(c.account_id, c));

  if (error) return <div className="p-4 text-xs text-neg">{error}</div>;
  if (loading) return <div className="p-4 text-xs text-t2">Loading brokers...</div>;
  if (!data) return <div className="p-4 text-xs text-t2">No data</div>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <div className="cf-label text-2xs text-t2">XYROX-F - BROKERS</div>
          <h1 className="text-lg font-semibold text-t0">Broker and Accounts</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">PHASE 2 - READ ONLY</Badge>
          <button type="button" onClick={openConnect} className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">Connect MT5</button>
          <button type="button" onClick={() => { void load(); }} className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0">Refresh</button>
        </div>
      </div>

      {newSecret && (
        <Panel title="Worker secret (shown once)" density="tight">
          <div className="space-y-2 text-xs">
            <div className="text-warn">Copy this secret now. It is stored encrypted in the vault and will not be shown again.</div>
            <code className="block break-all border border-line bg-bg1 p-2 text-2xs text-t0">{newSecret}</code>
            <div className="flex gap-2">
              <button type="button" onClick={() => { void navigator.clipboard?.writeText(newSecret); }} className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs uppercase text-t1 hover:text-t0">Copy</button>
              <button type="button" onClick={() => setNewSecret(null)} className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs uppercase text-t1 hover:text-t0">Dismiss</button>
            </div>
          </div>
        </Panel>
      )}

      {showConnect && (
        <Panel title="Connect MetaTrader 5 account" subtitle="Credentials are encrypted into the vault; worker runs locally in Phase 2 (read-only)" density="tight">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-2xs text-t2">Account ID
              <input value={connectAccountId} onChange={(e) => setConnectAccountId(e.target.value)} className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
            </label>
            <label className="block text-2xs text-t2">Broker login
              <input value={brokerLogin} onChange={(e) => setBrokerLogin(e.target.value)} className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
            </label>
            <label className="block text-2xs text-t2">Broker server
              <input value={brokerServer} onChange={(e) => setBrokerServer(e.target.value)} className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
            </label>
            <label className="block text-2xs text-t2">Broker password
              <input type="password" value={brokerPassword} onChange={(e) => setBrokerPassword(e.target.value)} className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
            </label>
            <label className="block text-2xs text-t2">Account mode
              <select value={accountMode} onChange={(e) => setAccountMode(e.target.value === 'live' ? 'live' : 'demo')} className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0">
                <option value="demo">demo</option>
                <option value="live">live (requires CODEF_ALLOW_LIVE=true)</option>
              </select>
            </label>
            <label className="block text-2xs text-t2">Worker endpoint
              <input value={workerEndpoint} onChange={(e) => setWorkerEndpoint(e.target.value)} className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
            </label>
          </div>
          {connectError && <div className="mt-2 text-2xs text-neg">{connectError}</div>}
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={connecting} onClick={() => { void submitConnect(); }} className="cf-focus border border-accent bg-accent/10 px-3 py-1 text-2xs font-semibold uppercase text-accent hover:bg-accent/20 disabled:opacity-40">{connecting ? 'Saving...' : 'Save connection'}</button>
            <button type="button" disabled={connecting} onClick={() => setShowConnect(false)} className="cf-focus border border-line bg-bg1 px-3 py-1 text-2xs uppercase text-t1 hover:text-t0 disabled:opacity-40">Cancel</button>
          </div>
        </Panel>
      )}

      <Panel title="Broker Directory" subtitle={data.brokers.length + ' broker(s) registered'} density="tight">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead><tr className="border-b border-line">
              <th className="cf-label px-2 py-1 text-left">ID</th>
              <th className="cf-label px-2 py-1 text-left">Name</th>
              <th className="cf-label px-2 py-1 text-left">Class</th>
              <th className="cf-label px-2 py-1 text-left">Asset classes</th>
              <th className="cf-label px-2 py-1 text-left">Status</th>
            </tr></thead>
            <tbody>
              {data.brokers.map((b) => (
                <tr key={b.id} className="border-b border-line/60">
                  <td className="px-2 py-1 cf-num text-t2">{b.id}</td>
                  <td className="px-2 py-1 text-t0">{b.name}</td>
                  <td className="px-2 py-1 text-t1">{b.class}</td>
                  <td className="px-2 py-1 text-2xs text-t2">{b.supported_asset_classes}</td>
                  <td className="px-2 py-1"><Badge tone={b.is_enabled ? 'pos' : 'muted'}>{b.is_enabled ? 'ENABLED' : 'DISABLED'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Accounts" subtitle={data.accounts.length + ' account(s)'} density="tight">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead><tr className="border-b border-line">
              <th className="cf-label px-2 py-1 text-left">ID</th>
              <th className="cf-label px-2 py-1 text-left">Name</th>
              <th className="cf-label px-2 py-1 text-left">Type</th>
              <th className="cf-label px-2 py-1 text-right">Cash</th>
              <th className="cf-label px-2 py-1 text-right">Peak Equity</th>
              <th className="cf-label px-2 py-1 text-left">Connection</th>
            </tr></thead>
            <tbody>
              {data.accounts.map((a) => {
                const conn = connByAccount.get(a.id);
                const isPaper = (a.account_type ?? 'paper') === 'paper';
                return (
                  <tr key={a.id} className="border-b border-line/60">
                    <td className="px-2 py-1 cf-num text-t2">{a.id}</td>
                    <td className="px-2 py-1 text-t0">{a.name}</td>
                    <td className="px-2 py-1 text-t1">{a.account_type ?? 'paper'}</td>
                    <td className="px-2 py-1 text-right cf-num text-t0">{fmtPrice(a.cash)}</td>
                    <td className="px-2 py-1 text-right cf-num text-t2">{fmtPrice(a.peak_equity)}</td>
                    <td className="px-2 py-1">
                      {isPaper ? (
                        <span className="text-2xs text-t2">Paper - no broker connection</span>
                      ) : conn ? (
                        <div className="flex items-center gap-2">
                          <Badge tone={conn.worker_status === 'connected' ? 'pos' : conn.worker_status === 'degraded' ? 'warn' : 'muted'}>{conn.worker_status.toUpperCase()}</Badge>
                          <span className="cf-num text-2xs text-t2">{conn.broker_id} - {conn.broker_login}@{conn.broker_server}</span>
                        </div>
                      ) : (
                        <Badge tone="warn">UNCONFIGURED</Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Multi-account workers" density="tight">
        {data.connections.length === 0 ? (
          <div className="text-xs text-t2">No broker connections configured yet. Click Connect MT5 to add one.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead><tr className="border-b border-line">
                <th className="cf-label px-2 py-1 text-left">Account</th>
                <th className="cf-label px-2 py-1 text-left">Broker</th>
                <th className="cf-label px-2 py-1 text-left">Login</th>
                <th className="cf-label px-2 py-1 text-left">Mode</th>
                <th className="cf-label px-2 py-1 text-left">Endpoint</th>
                <th className="cf-label px-2 py-1 text-left">Status</th>
                <th className="cf-label px-2 py-1 text-left">PID</th>
                <th className="cf-label px-2 py-1 text-left">Last heartbeat</th>
                <th className="cf-label px-2 py-1 text-left">Actions</th>
              </tr></thead>
              <tbody>
                {data.connections.map((c) => (
                  <tr key={c.account_id} className="border-b border-line/60">
                    <td className="px-2 py-1 cf-num text-t2">{c.account_id}</td>
                    <td className="px-2 py-1 text-t1">{c.broker_id}</td>
                    <td className="px-2 py-1 cf-num text-t1">{c.broker_login}</td>
                    <td className="px-2 py-1 text-t2">{c.account_mode}</td>
                    <td className="px-2 py-1 cf-num text-2xs text-t2">{c.worker_endpoint}</td>
                    <td className="px-2 py-1"><Badge tone={c.worker_status === 'connected' ? 'pos' : c.worker_status === 'degraded' ? 'warn' : 'muted'}>{c.worker_status.toUpperCase()}</Badge></td>
                    <td className="px-2 py-1 cf-num text-t2">{c.worker_pid ?? '-'}</td>
                    <td className="px-2 py-1 cf-num text-2xs text-t2">{c.last_heartbeat_at ?? '-'}</td>
                    <td className="px-2 py-1">
                      <div className="flex items-center gap-1">
                        <button type="button" disabled={busyId === c.account_id} onClick={() => { void workerAction(c.account_id, 'start'); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs uppercase text-t1 hover:text-t0 disabled:opacity-40">Start</button>
                        <button type="button" disabled={busyId === c.account_id} onClick={() => { void workerAction(c.account_id, 'stop'); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs uppercase text-t1 hover:text-t0 disabled:opacity-40">Stop</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}