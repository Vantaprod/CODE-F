'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { cn, fmtPrice } from '@/lib/format';

type Broker = {
  id: string; name: string; class: string; supported_asset_classes: string;
  is_enabled: number; created_at: string;
};

type Account = {
  id: string; name: string; currency: string;
  initial_balance: number; cash: number; peak_equity: number; realized_pnl: number;
  account_type: string; created_at: string; updated_at: string;
};

type Connection = {
  account_id: string; broker_id: string; broker_login: string; broker_server: string;
  account_mode: string; hedging_mode: string | null; worker_status: string;
  last_heartbeat_at: string | null; last_connected_at: string | null; last_error: string | null;
};

type ApiResponse = {
  ok: boolean;
  data?: { brokers: Broker[]; accounts: Account[]; connections: Connection[] };
  error?: string;
};

export default function BrokersPage() {
  const [data, setData] = useState<ApiResponse['data'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const r = await fetch('/api/brokers', { cache: 'no-store' });
      const b = (await r.json()) as ApiResponse;
      if (b.ok && b.data) { setData(b.data); setError(null); }
      else setError(b.error || 'Failed to load brokers');
    } catch (e) { setError(String(e)); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, []);

  const connectionByAccount = new Map<string, Connection>();
  (data?.connections ?? []).forEach((c) => connectionByAccount.set(c.account_id, c));

  if (error) return <div className="p-4 text-xs text-neg">{error}</div>;
  if (loading) return <div className="p-4 text-xs text-t2">Loading brokers...</div>;
  if (!data) return <div className="p-4 text-xs text-t2">No data</div>;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <div className="cf-label text-2xs text-t2">XYROX-F - BROKERS</div>
          <h1 className="text-lg font-semibold text-t0">Broker & Accounts</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="accent">PHASE 1 - READ ONLY</Badge>
          <button
            type="button"
            onClick={() => load()}
            className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0"
          >Refresh</button>
        </div>
      </div>

      <Panel title="Broker Directory" subtitle={data.brokers.length + ' broker(s) registered'} density="tight">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line">
                <th className="cf-label px-2 py-1 text-left">ID</th>
                <th className="cf-label px-2 py-1 text-left">Name</th>
                <th className="cf-label px-2 py-1 text-left">Class</th>
                <th className="cf-label px-2 py-1 text-left">Asset Classes</th>
                <th className="cf-label px-2 py-1 text-left">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.brokers.map((b) => (
                <tr key={b.id} className="border-b border-line/60">
                  <td className="px-2 py-1 cf-num text-t2">{b.id}</td>
                  <td className="px-2 py-1 text-t0">{b.name}</td>
                  <td className="px-2 py-1 text-t1">{b.class}</td>
                  <td className="px-2 py-1 text-2xs text-t2">{b.supported_asset_classes}</td>
                  <td className="px-2 py-1">
                    <Badge tone={b.is_enabled ? 'pos' : 'muted'}>{b.is_enabled ? 'ENABLED' : 'DISABLED'}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Accounts" subtitle={data.accounts.length + ' account(s)'} density="tight">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line">
                <th className="cf-label px-2 py-1 text-left">ID</th>
                <th className="cf-label px-2 py-1 text-left">Name</th>
                <th className="cf-label px-2 py-1 text-left">Type</th>
                <th className="cf-label px-2 py-1 text-right">Cash</th>
                <th className="cf-label px-2 py-1 text-right">Peak Equity</th>
                <th className="cf-label px-2 py-1 text-left">Connection</th>
              </tr>
            </thead>
            <tbody>
              {data.accounts.map((a) => {
                const conn = connectionByAccount.get(a.id);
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
                        <span className="text-2xs text-t2">Paper (no broker connection)</span>
                      ) : conn ? (
                        <div className="flex items-center gap-2">
                          <Badge tone={conn.worker_status === 'connected' ? 'pos' : conn.worker_status === 'degraded' ? 'warn' : 'muted'}>
                            {conn.worker_status.toUpperCase()}
                          </Badge>
                          <span className="cf-num text-2xs text-t2">
                            {conn.broker_id} - {conn.broker_login}@{conn.broker_server}
                          </span>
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
          <div className="text-xs text-t2">
            No broker connections configured yet. MT5 terminal workers will appear here once account connections are added in Phase 2 (read-only) and Phase 3 (multi-account isolated workers).
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1 text-left">Account</th>
                  <th className="cf-label px-2 py-1 text-left">Broker</th>
                  <th className="cf-label px-2 py-1 text-left">Login</th>
                  <th className="cf-label px-2 py-1 text-left">Mode</th>
                  <th className="cf-label px-2 py-1 text-left">Hedging</th>
                  <th className="cf-label px-2 py-1 text-left">Status</th>
                  <th className="cf-label px-2 py-1 text-left">Last heartbeat</th>
                </tr>
              </thead>
              <tbody>
                {data.connections.map((c) => (
                  <tr key={c.account_id} className="border-b border-line/60">
                    <td className="px-2 py-1 cf-num text-t2">{c.account_id}</td>
                    <td className="px-2 py-1 text-t1">{c.broker_id}</td>
                    <td className="px-2 py-1 cf-num text-t1">{c.broker_login}</td>
                    <td className="px-2 py-1 text-t2">{c.account_mode}</td>
                    <td className="px-2 py-1 text-t2">{c.hedging_mode ?? '-'}</td>
                    <td className="px-2 py-1"><Badge tone={c.worker_status === 'connected' ? 'pos' : 'warn'}>{c.worker_status.toUpperCase()}</Badge></td>
                    <td className="px-2 py-1 cf-num text-2xs text-t2">{c.last_heartbeat_at ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Phase roadmap" density="tight">
        <div className="space-y-1 text-2xs text-t2">
          <div className="flex items-center gap-2">
            <Badge tone="pos">DONE</Badge>
            <span><span className="text-t0">Phase 1</span> - Broker abstraction, position v2, execution gateway, paper connector</span>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="muted">NEXT</Badge>
            <span><span className="text-t0">Phase 2</span> - MT5 read-only connector (account info, quotes, positions, history)</span>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="muted">PLANNED</Badge>
            <span><span className="text-t0">Phase 3</span> - Multi-account isolated workers with per-account terminals</span>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="muted">PLANNED</Badge>
            <span><span className="text-t0">Phase 4</span> - Broker execution + reconciliation + timeout handling</span>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="muted">PLANNED</Badge>
            <span><span className="text-t0">Phase 5</span> - Cross-account risk + strategy-to-account capital allocation</span>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="muted">PLANNED</Badge>
            <span><span className="text-t0">Phase 6</span> - Validation, live-account gating, production readiness</span>
          </div>
        </div>
      </Panel>
    </div>
  );
}