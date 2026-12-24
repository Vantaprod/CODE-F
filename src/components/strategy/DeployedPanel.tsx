'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { SignalHistoryModal } from './SignalHistoryModal';
import { cn } from '@/lib/format';

type Deployment = {
  id: string;
  library_id: string;
  name: string;
  symbol: string;
  tf: string;
  strategy_type: string;
  params_json: string;
  size_usd: number;
  stop_loss_pct: number;
  take_profit_pct: number;
  trailing_stop_pct: number;
  status: string;
  deployed_at: string;
  last_evaluated_at: string | null;
  last_signal: string | null;
  last_eval_summary: string | null;
  eval_count: number;
  order_count: number;
  rejection_count: number;
  consecutive_rejections: number;
  last_order_status: string | null;
};

export function DeployedPanel() {
  const [list, setList] = useState<Deployment[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/strategies/deployed', { cache: 'no-store' });
      const body = await res.json();
      if (body.ok && body.data?.deployments) setList(body.data.deployments as Deployment[]);
    } catch {}
    finally { setLoading(false); }
  };

  useEffect(() => {
    load();
    const iv = setInterval(load, 5000);
    return () => clearInterval(iv);
  }, []);

  const act = async (id: string, action: 'pause' | 'resume' | 'undeploy') => {
    setBusy(id + ':' + action);
    setFeedback(null);
    try {
      const url = '/api/strategies/deployed/' + id;
      const method = action === 'undeploy' ? 'DELETE' : 'PATCH';
      const init: RequestInit = {
        method,
        headers: action === 'undeploy' ? undefined : { 'Content-Type': 'application/json' },
        body: action === 'undeploy' ? undefined : JSON.stringify({ action }),
      };
      const res = await fetch(url, init);
      const b = await res.json();
      if (b.ok) {
        setFeedback({ ok: true, message: 'Deployment updated' });
        await load();
      } else {
        setFeedback({ ok: false, message: b.error || 'Failed' });
      }
    } catch (e) {
      setFeedback({ ok: false, message: String(e) });
    } finally { setBusy(null); }
  };

  const activeCount = list.filter((d) => d.status === 'active').length;

  return (
    <>
    <Panel
      title="Deployed strategies"
      subtitle={loading ? 'Loading...' : `${activeCount} active · ${list.length} total · auto-eval every 60s`}
      density="tight"
    >
      {feedback ? (
        <div className={cn('mb-2 border px-2 py-1 text-2xs', feedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
          {feedback.message}
        </div>
      ) : null}

      {loading ? (
        <div className="py-4 text-center text-xs text-t2">Loading deployments...</div>
      ) : list.length === 0 ? (
        <div className="text-xs text-t2">
          No deployed strategies. Use DEPLOY on a strategy in the Library tab to start paper auto-execution.
          Deployments are evaluated every 60 seconds against fresh candles; orders route through the risk
          engine and only submit in PAPER TRADING mode with the kill switch ARMED.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line">
                <th className="cf-label px-2 py-1.5 text-left">Name</th>
                <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                <th className="cf-label px-2 py-1.5 text-left">State</th>
                <th className="cf-label px-2 py-1.5 text-left">Signal</th>
                <th className="cf-label px-2 py-1.5 text-left">Risk</th>
                <th className="cf-label px-2 py-1.5 text-right">Evals</th>
                <th className="cf-label px-2 py-1.5 text-right">Orders</th>
                <th className="cf-label px-2 py-1.5 text-right">Rejects</th>
                <th className="cf-label px-2 py-1.5 text-left">Last eval</th>
                <th className="cf-label px-2 py-1.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.map((d) => (
                <tr key={d.id} className="border-b border-line/60">
                  <td className="px-2 py-1 font-semibold text-t0 truncate max-w-[180px]" title={d.name}>{d.name}</td>
                  <td className="px-2 py-1 cf-num text-t1">{d.symbol}</td>
                  <td className="px-2 py-1">
                    <Badge tone={d.status === 'active' ? 'pos' : d.status === 'paused' ? 'warn' : 'muted'}>{d.status}</Badge>
                  </td>
                  <td className="px-2 py-1">
                    {d.last_signal ? (
                      <Badge tone={d.last_signal === 'BUY' ? 'pos' : d.last_signal === 'SELL' ? 'neg' : 'muted'}>
                        {d.last_signal}
                      </Badge>
                    ) : <span className="text-t2 text-2xs">—</span>}
                  </td>
                  <td className="px-2 py-1 cf-num text-2xs text-t1 whitespace-nowrap" title="size · S=stop-loss T=take-profit TS=trailing-stop">
                    ${Math.round(d.size_usd)}
                    {d.stop_loss_pct > 0 ? <span className="text-neg"> S{d.stop_loss_pct}%</span> : null}
                    {d.take_profit_pct > 0 ? <span className="text-pos"> T{d.take_profit_pct}%</span> : null}
                    {d.trailing_stop_pct > 0 ? <span className="text-warn"> TS{d.trailing_stop_pct}%</span> : null}
                  </td>
                  <td className="px-2 py-1 cf-num text-right text-t1">{d.eval_count}</td>
                  <td className="px-2 py-1 cf-num text-right text-t1">{d.order_count}</td>
                  <td className="px-2 py-1 cf-num text-right text-t1">{d.rejection_count}</td>
                  <td className="px-2 py-1 cf-num text-2xs text-t2 truncate max-w-[200px]" title={d.last_eval_summary ?? ''}>
                    {d.last_eval_summary ?? '—'}
                  </td>
                  <td className="px-2 py-1 text-right">
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => setHistoryId(d.id)}
                        className="cf-focus border border-line bg-bg1 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-t1 hover:bg-bg2"
                      >
                        HIST
                      </button>
                      {d.status === 'active' ? (
                        <button
                          type="button"
                          disabled={busy === d.id + ':pause'}
                          onClick={() => act(d.id, 'pause')}
                          className="cf-focus border border-warn/60 bg-warn/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-warn hover:bg-warn/20 disabled:opacity-40"
                        >
                          {busy === d.id + ':pause' ? '…' : 'PAUSE'}
                        </button>
                      ) : d.status === 'paused' ? (
                        <button
                          type="button"
                          disabled={busy === d.id + ':resume'}
                          onClick={() => act(d.id, 'resume')}
                          className="cf-focus border border-pos/60 bg-pos/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-pos hover:bg-pos/20 disabled:opacity-40"
                        >
                          {busy === d.id + ':resume' ? '…' : 'RESUME'}
                        </button>
                      ) : null}
                      {d.status !== 'undeployed' ? (
                        <button
                          type="button"
                          disabled={busy === d.id + ':undeploy'}
                          onClick={() => act(d.id, 'undeploy')}
                          className="cf-focus border border-line px-1.5 py-0.5 text-2xs text-t1 hover:text-neg disabled:opacity-40"
                        >
                          {busy === d.id + ':undeploy' ? '…' : 'UNDEPLOY'}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
      {historyId ? <SignalHistoryModal deploymentId={historyId} onClose={() => setHistoryId(null)} /> : null}
    </>
  );
}