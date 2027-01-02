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
  worker_port?: number | null;
  terminal_path?: string | null;
  last_heartbeat_at: string | null;
  last_connected_at: string | null;
  last_error: string | null;
};
type SymbolMapping = { id: string; account_id: string; canonical_symbol: string; broker_symbol: string; created_at: string; updated_at: string };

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
  const [terminalPath, setTerminalPath] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [mappingAccountId, setMappingAccountId] = useState('');
  const [mappings, setMappings] = useState<SymbolMapping[]>([]);
  const [mapCanonical, setMapCanonical] = useState('');
  const [mapBroker, setMapBroker] = useState('');
  const [mapError, setMapError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestError, setSuggestError] = useState<string | null>(null);
  const [quoteSymbol, setQuoteSymbol] = useState('EURUSD');
  const [quoteResult, setQuoteResult] = useState<string | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [logView, setLogView] = useState<{ accountId: string; log: string; lastError: string | null; status: string } | null>(null);
  const [logBusyId, setLogBusyId] = useState<string | null>(null);
  const [syncView, setSyncView] = useState<{ accountId: string; ok: boolean; text: string } | null>(null);
  const [syncBusyId, setSyncBusyId] = useState<string | null>(null);
  const [accountInfoView, setAccountInfoView] = useState<{ accountId: string; ok: boolean; text: string } | null>(null);
  const [accountInfoBusyId, setAccountInfoBusyId] = useState<string | null>(null);

  const load = async () => {
    try {
      const r = await fetch('/api/brokers', { cache: 'no-store' });
      const b = (await r.json()) as ApiResponse;
      if (b.ok && b.data) { setData(b.data); setError(null); }
      else setError(b.error || 'Failed to load brokers');
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };

  const loadMappings = async (accountId: string) => {
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/symbol-mappings`, { cache: 'no-store' });
      const b = await r.json();
      if (b.ok && Array.isArray(b.data)) setMappings(b.data as SymbolMapping[]);
    } catch {}
  };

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
          terminal_path: terminalPath,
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

  const addMapping = async () => {
    setMapError(null);
    if (!mappingAccountId) { setMapError('select a broker account'); return; }
    if (!mapCanonical.trim() || !mapBroker.trim()) { setMapError('canonical and broker symbols are required'); return; }
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(mappingAccountId)}/symbol-mappings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ canonical_symbol: mapCanonical.trim().toUpperCase(), broker_symbol: mapBroker.trim() }),
      });
      const b = await r.json();
      if (!b.ok) { setMapError(b.error || 'failed to save mapping'); return; }
      if (Array.isArray(b.data)) setMappings(b.data as SymbolMapping[]);
      setMapCanonical(''); setMapBroker(''); setSuggestions([]);
    } catch (e) { setMapError(String(e)); }
  };

  const deleteMapping = async (canonical: string) => {
    if (!mappingAccountId) return;
    try {
      await fetch(`/api/accounts/${encodeURIComponent(mappingAccountId)}/symbol-mappings?canonical=${encodeURIComponent(canonical)}`, { method: 'DELETE' });
      await loadMappings(mappingAccountId);
    } catch {}
  };

  const suggestSymbols = async (q: string) => {
    setMapBroker(q);
    setSuggestError(null);
    if (!mappingAccountId || q.trim().length < 2) { setSuggestions([]); return; }
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(mappingAccountId)}/connection/symbols?q=${encodeURIComponent(q.trim())}`, { cache: 'no-store' });
      const b = await r.json();
      if (b.ok && b.data && Array.isArray(b.data.symbols)) {
        setSuggestions(b.data.symbols as string[]);
      } else {
        setSuggestions([]);
        setSuggestError((b.error || 'unavailable') + (b.detail ? ' — ' + b.detail : ''));
      }
    } catch (e) { setSuggestions([]); setSuggestError(String(e)); }
  };

  const testQuote = async () => {
    setQuoteResult(null); setQuoteError(null);
    if (!mappingAccountId || !quoteSymbol.trim()) { setQuoteError('select account and symbol'); return; }
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(mappingAccountId)}/quote?symbol=${encodeURIComponent(quoteSymbol.trim().toUpperCase())}`, { cache: 'no-store' });
      const b = await r.json();
      if (b.ok && b.data) {
        setQuoteResult(`${b.data.symbol} -> ${b.data.broker_symbol} | bid ${b.data.bid} / ask ${b.data.ask} / last ${b.data.last}`);
      } else {
        setQuoteError((b.error || 'quote failed') + (b.detail ? ' — ' + b.detail : ''));
      }
    } catch (e) { setQuoteError(String(e)); }
  };

  const openLog = async (accountId: string) => {
    setLogBusyId(accountId);
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/connection/worker/log?lines=100`, { cache: 'no-store' });
      const b = await r.json();
      if (b.ok && b.data) {
        setLogView({ accountId, log: String(b.data.log ?? ''), lastError: b.data.last_error ?? null, status: String(b.data.worker_status ?? 'unknown') });
      } else {
        setLogView({ accountId, log: '', lastError: b.error ?? 'log fetch failed', status: 'unknown' });
      }
    } catch (e) {
      setLogView({ accountId, log: '', lastError: String(e), status: 'unknown' });
    } finally { setLogBusyId(null); }
  };

  const syncPositions = async (accountId: string) => {
    setSyncBusyId(accountId);
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/sync-positions`, { method: 'POST' });
      const b = await r.json();
      if (b.ok && b.data) {
        setSyncView({
          accountId,
          ok: true,
          text: 'fetched ' + b.data.fetched + ', inserted ' + b.data.inserted + ', updated ' + b.data.updated + ', closed ' + b.data.closed,
        });
        await load();
      } else {
        setSyncView({ accountId, ok: false, text: (b.error || 'sync failed') + (b.detail ? ' — ' + b.detail : '') });
      }
    } catch (e) {
      setSyncView({ accountId, ok: false, text: String(e) });
    } finally { setSyncBusyId(null); }
  };

  const refreshAccountInfo = async (accountId: string) => {
    setAccountInfoBusyId(accountId);
    try {
      const r = await fetch(`/api/accounts/${encodeURIComponent(accountId)}/sync-account-info`, { method: 'POST' });
      const b = await r.json();
      if (b.ok && b.data) {
        const d = b.data;
        const parts: string[] = ['cash ' + d.cash, 'equity ' + d.equity, 'peak ' + d.peak_equity];
        if (d.margin != null) parts.push('margin ' + d.margin);
        if (d.margin_free != null) parts.push('free ' + d.margin_free);
        if (d.leverage != null) parts.push('leverage 1:' + d.leverage);
        if (d.hedging_mode) parts.push('mode ' + d.hedging_mode);
        setAccountInfoView({ accountId, ok: true, text: parts.join(' | ') });
        await load();
      } else {
        setAccountInfoView({ accountId, ok: false, text: (b.error || 'refresh failed') + (b.detail ? ' — ' + b.detail : '') });
      }
    } catch (e) {
      setAccountInfoView({ accountId, ok: false, text: String(e) });
    } finally { setAccountInfoBusyId(null); }
  };

  useEffect(() => {
    void load();
    const t = setInterval(() => { void load(); }, 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!mappingAccountId && data && data.connections.length > 0) {
      setMappingAccountId(data.connections[0].account_id);
    }
  }, [data, mappingAccountId]);

  useEffect(() => {
    if (mappingAccountId) void loadMappings(mappingAccountId);
    else setMappings([]);
  }, [mappingAccountId]);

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
            <div className="block text-2xs text-t2">Account mode
              <div className="mt-1 flex gap-1">
                <button type="button" onClick={() => setAccountMode('demo')} className={'cf-focus border px-3 py-1 text-2xs font-semibold uppercase tracking-wider ' + (accountMode === 'demo' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg1 text-t1 hover:text-t0')}>demo</button>
                <button type="button" onClick={() => setAccountMode('live')} className={'cf-focus border px-3 py-1 text-2xs font-semibold uppercase tracking-wider ' + (accountMode === 'live' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg1 text-t1 hover:text-t0')}>live</button>
              </div>
              {accountMode === 'live' && (
                <div className="mt-1 text-2xs text-warn">requires CODEF_ALLOW_LIVE=true on server</div>
              )}
            </div>
            <label className="block text-2xs text-t2">Worker endpoint
              <input value={workerEndpoint} onChange={(e) => setWorkerEndpoint(e.target.value)} className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
            </label>
            <label className="block text-2xs text-t2 sm:col-span-2">MT5 terminal path (optional — blank uses default install)
              <input value={terminalPath} onChange={(e) => setTerminalPath(e.target.value)} placeholder="C:\Program Files\MetaTrader 5\terminal64.exe" className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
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
                <th className="cf-label px-2 py-1 text-left">Port</th>
                <th className="cf-label px-2 py-1 text-left">Status</th>
                <th className="cf-label px-2 py-1 text-left">PID</th>
                <th className="cf-label px-2 py-1 text-left">Last heartbeat</th>
                <th className="cf-label px-2 py-1 text-left">Last error</th>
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
                    <td className="px-2 py-1 cf-num text-t2">{c.worker_port ?? '-'}</td>
                    <td className="px-2 py-1"><Badge tone={c.worker_status === 'connected' ? 'pos' : c.worker_status === 'degraded' ? 'warn' : 'muted'}>{c.worker_status.toUpperCase()}</Badge></td>
                    <td className="px-2 py-1 cf-num text-t2">{c.worker_pid ?? '-'}</td>
                    <td className="px-2 py-1 cf-num text-2xs text-t2">{c.last_heartbeat_at ?? '-'}</td>
                    <td className="px-2 py-1 text-2xs text-neg" style={{ maxWidth: 260 }} title={c.last_error ?? ''}>
                      {c.last_error ? (c.last_error.length > 60 ? c.last_error.slice(0, 60) + '…' : c.last_error) : '-'}
                    </td>
                    <td className="px-2 py-1">
                      <div className="flex items-center gap-1">
                        <button type="button" disabled={busyId === c.account_id} onClick={() => { void workerAction(c.account_id, 'start'); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs uppercase text-t1 hover:text-t0 disabled:opacity-40">Start</button>
                        <button type="button" disabled={busyId === c.account_id} onClick={() => { void workerAction(c.account_id, 'stop'); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs uppercase text-t1 hover:text-t0 disabled:opacity-40">Stop</button>
                        <button type="button" disabled={logBusyId === c.account_id} onClick={() => { void openLog(c.account_id); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs uppercase text-t1 hover:text-t0 disabled:opacity-40">Log</button>
                        <button type="button" disabled={syncBusyId === c.account_id} onClick={() => { void syncPositions(c.account_id); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs uppercase text-t1 hover:text-t0 disabled:opacity-40">Sync</button>
                        <button type="button" disabled={accountInfoBusyId === c.account_id} onClick={() => { void refreshAccountInfo(c.account_id); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs uppercase text-t1 hover:text-t0 disabled:opacity-40">Refresh</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Symbol mappings" subtitle={mappingAccountId ? ('account ' + mappingAccountId) : 'no broker connection'} density="tight">
        {data.connections.length === 0 ? (
          <div className="text-xs text-t2">Connect an MT5 account first to manage symbol mappings.</div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-2xs text-t2">Account</span>
              <div className="flex flex-wrap gap-1">
                {data.connections.map((c) => (
                  <button key={c.account_id} type="button" onClick={() => setMappingAccountId(c.account_id)} className={'cf-focus border px-2 py-1 text-2xs cf-num ' + (mappingAccountId === c.account_id ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg1 text-t1 hover:text-t0')}>{c.account_id}</button>
                ))}
              </div>
            </div>

            {mappings.length === 0 ? (
              <div className="text-xs text-t2">No mappings yet. Add canonical -&gt; broker mappings below (e.g. EURUSD -&gt; EURUSDm).</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead><tr className="border-b border-line">
                    <th className="cf-label px-2 py-1 text-left">Canonical</th>
                    <th className="cf-label px-2 py-1 text-left">Broker symbol</th>
                    <th className="cf-label px-2 py-1 text-left">Updated</th>
                    <th className="cf-label px-2 py-1 text-left"></th>
                  </tr></thead>
                  <tbody>
                    {mappings.map((m) => (
                      <tr key={m.id} className="border-b border-line/60">
                        <td className="px-2 py-1 cf-num text-t0">{m.canonical_symbol}</td>
                        <td className="px-2 py-1 cf-num text-t1">{m.broker_symbol}</td>
                        <td className="px-2 py-1 cf-num text-2xs text-t2">{m.updated_at}</td>
                        <td className="px-2 py-1">
                          <button type="button" onClick={() => { void deleteMapping(m.canonical_symbol); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs uppercase text-neg hover:border-neg">Delete</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="grid gap-2 sm:grid-cols-4 sm:items-end">
              <label className="block text-2xs text-t2">Canonical symbol
                <input value={mapCanonical} onChange={(e) => setMapCanonical(e.target.value)} placeholder="EURUSD" className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
              </label>
              <label className="block text-2xs text-t2">Broker symbol
                <input value={mapBroker} onChange={(e) => { void suggestSymbols(e.target.value); }} placeholder="EURUSDm" className="mt-1 w-full border border-line bg-bg1 px-2 py-1 text-xs text-t0" />

              </label>
              <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => { void addMapping(); }} className="cf-focus border border-accent bg-accent/10 px-3 py-1 text-2xs font-semibold uppercase text-accent hover:bg-accent/20">Add mapping</button>
                <button type="button" onClick={() => { void suggestSymbols(mapBroker); }} className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs uppercase text-t1 hover:text-t0">Suggest from worker</button>
              </div>
            </div>

            {suggestError && <div className="text-2xs text-warn">Worker symbol list unavailable: {suggestError}</div>}
            {suggestions.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {suggestions.slice(0, 30).map((s) => (
                  <button key={s} type="button" onClick={() => { setMapBroker(s); }} className="cf-focus border border-line bg-bg1 px-2 py-0.5 text-2xs text-t1 hover:text-t0">{s}</button>
                ))}
              </div>
            )}
            {mapError && <div className="text-2xs text-neg">{mapError}</div>}

            <div className="border-t border-line pt-2">
              <div className="flex flex-wrap items-end gap-2">
                <label className="block text-2xs text-t2">Test quote (canonical symbol)
                  <input value={quoteSymbol} onChange={(e) => setQuoteSymbol(e.target.value)} className="mt-1 w-40 border border-line bg-bg1 px-2 py-1 text-xs text-t0" />
                </label>
                <button type="button" onClick={() => { void testQuote(); }} className="cf-focus border border-line bg-bg1 px-3 py-1 text-2xs font-semibold uppercase text-t1 hover:text-t0">Test quote</button>
                {quoteResult && <span className="cf-num text-2xs text-pos">{quoteResult}</span>}
                {quoteError && <span className="text-2xs text-neg">{quoteError}</span>}
              </div>
            </div>
          </div>
        )}
      </Panel>

      {accountInfoView && (
        <Panel title={'Account info — ' + accountInfoView.accountId} density="tight">
          <div className={'text-2xs ' + (accountInfoView.ok ? 'text-pos' : 'text-neg')}>{accountInfoView.text}</div>
          <div className="mt-2">
            <button type="button" onClick={() => setAccountInfoView(null)} className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs uppercase text-t1 hover:text-t0">Close</button>
          </div>
        </Panel>
      )}

      {syncView && (
        <Panel title={'Position sync — ' + syncView.accountId} density="tight">
          <div className={'text-2xs ' + (syncView.ok ? 'text-pos' : 'text-neg')}>{syncView.text}</div>
          <div className="mt-2">
            <button type="button" onClick={() => setSyncView(null)} className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs uppercase text-t1 hover:text-t0">Close</button>
          </div>
        </Panel>
      )}

      {logView && (
        <Panel title={'Worker log — ' + logView.accountId} subtitle={'status: ' + logView.status + (logView.lastError ? ' | last_error: ' + logView.lastError : '')} density="tight">
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap border border-line bg-bg1 p-2 text-2xs text-t2">{logView.log || '(empty log)'}</pre>
          <div className="mt-2">
            <button type="button" onClick={() => setLogView(null)} className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs uppercase text-t1 hover:text-t0">Close</button>
          </div>
        </Panel>
      )}
    </div>
  );
}