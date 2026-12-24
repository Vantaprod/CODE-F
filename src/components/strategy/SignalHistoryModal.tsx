'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/primitives';
import { cn } from '@/lib/format';

type SignalRow = {
  id: string;
  deployment_id: string;
  symbol: string;
  tf: string;
  strategy_type: string;
  signal: string;
  price: number | null;
  at: string;
  order_id: string | null;
  order_status: string | null;
  summary: string | null;
};

type DeploymentStats = {
  id: string;
  name: string;
  symbol: string;
  tf: string;
  strategy_type: string;
  size_usd: number;
  stop_loss_pct: number;
  take_profit_pct: number;
  trailing_stop_pct: number;
  trailing_peak_price: number | null;
  eval_count: number;
  signal_count: number;
  order_count: number;
  rejection_count: number;
  backtest_stats_json: string | null;
};

export function SignalHistoryModal({
  deploymentId,
  onClose,
}: {
  deploymentId: string;
  onClose: () => void;
}) {
  const [signals, setSignals] = useState<SignalRow[]>([]);
  const [deployment, setDeployment] = useState<DeploymentStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const load = async () => {
      try {
        const [sigRes, depRes] = await Promise.all([
          fetch('/api/strategies/signals?deploymentId=' + encodeURIComponent(deploymentId) + '&limit=200', { cache: 'no-store' }),
          fetch('/api/strategies/deployed', { cache: 'no-store' }),
        ]);
        const sigBody = await sigRes.json();
        const depBody = await depRes.json();
        if (sigBody.ok && sigBody.data?.signals) setSignals(sigBody.data.signals as SignalRow[]);
        if (depBody.ok && depBody.data?.deployments) {
          const found = (depBody.data.deployments as DeploymentStats[]).find((d) => d.id === deploymentId);
          if (found) setDeployment(found);
        }
      } catch {}
      finally { setLoading(false); }
    };
    load();
  }, [deploymentId]);

  const btStats = deployment?.backtest_stats_json
    ? (() => { try { return JSON.parse(deployment.backtest_stats_json) as Record<string, unknown>; } catch { return null; } })()
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(0,0,0,0.65)' }}
      onClick={onClose}
    >
      <div
        className="max-h-[85vh] w-full max-w-4xl overflow-auto border border-line bg-bg1"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <div className="cf-label text-t2">Signal history</div>
            <div className="text-sm font-semibold text-t0">
              {deployment?.name ?? deploymentId}
              {deployment ? (
                <span className="ml-2 text-2xs text-t2">
                  {deployment.symbol} Â· {deployment.tf} Â· {deployment.strategy_type}
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:bg-bg2"
          >
            CLOSE
          </button>
        </div>

        <div className="space-y-3 p-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="border border-line bg-bg1 p-2">
              <div className="cf-label mb-1 text-t2">Backtest (at deploy)</div>
              {btStats ? (
                <div className="grid grid-cols-2 gap-1 text-2xs">
                  {btStats.sharpe != null ? (
                    <div><span className="text-t2">Sharpe </span><span className="cf-num text-t0">{Number(btStats.sharpe).toFixed(2)}</span></div>
                  ) : null}
                  {btStats.netReturnPct != null ? (
                    <div><span className="text-t2">Net </span><span className={cn('cf-num', Number(btStats.netReturnPct) >= 0 ? 'text-pos' : 'text-neg')}>{Number(btStats.netReturnPct).toFixed(2)}%</span></div>
                  ) : null}
                  {btStats.maxDrawdownPct != null ? (
                    <div><span className="text-t2">Max DD </span><span className="cf-num text-neg">-{Math.abs(Number(btStats.maxDrawdownPct)).toFixed(2)}%</span></div>
                  ) : null}
                  {btStats.trades != null ? (
                    <div><span className="text-t2">Trades </span><span className="cf-num text-t0">{String(btStats.trades)}</span></div>
                  ) : null}
                  {btStats.winRate != null ? (
                    <div><span className="text-t2">Win </span><span className="cf-num text-t0">{(Number(btStats.winRate) * 100).toFixed(1)}%</span></div>
                  ) : null}
                </div>
              ) : (
                <div className="text-2xs text-t2">Not available â€” deploy with backtest stats to enable comparison</div>
              )}
            </div>

            <div className="border border-line bg-bg1 p-2">
              <div className="cf-label mb-1 text-t2">Live (paper)</div>
              {deployment ? (
                <div className="grid grid-cols-2 gap-1 text-2xs">
                  <div><span className="text-t2">Evals </span><span className="cf-num text-t0">{deployment.eval_count}</span></div>
                  <div><span className="text-t2">Signals </span><span className="cf-num text-t0">{deployment.signal_count}</span></div>
                  <div><span className="text-t2">Orders </span><span className="cf-num text-pos">{deployment.order_count}</span></div>
                  <div><span className="text-t2">Rejects </span><span className="cf-num text-neg">{deployment.rejection_count}</span></div>
                  <div><span className="text-t2">Size </span><span className="cf-num text-t0">${deployment.size_usd}</span></div>
                  <div><span className="text-t2">Stops </span><span className="cf-num text-t0">{deployment.stop_loss_pct}% / {deployment.take_profit_pct}%</span></div>
                  {deployment.trailing_stop_pct > 0 ? (
                    <div className="col-span-2"><span className="text-t2">Trailing </span><span className="cf-num text-t0">{deployment.trailing_stop_pct}%</span>{deployment.trailing_peak_price ? <span className="cf-num text-t2"> Â· peak {deployment.trailing_peak_price.toFixed(2)}</span> : null}</div>
                  ) : null}
                </div>
              ) : (
                <div className="text-2xs text-t2">Loadingâ€¦</div>
              )}
            </div>
          </div>

          <div className="border border-line">
            <div className="max-h-[400px] overflow-auto">
              {loading ? (
                <div className="py-4 text-center text-xs text-t2">Loading signalsâ€¦</div>
              ) : signals.length === 0 ? (
                <div className="py-4 text-center text-xs text-t2">
                  No signals logged yet. Signals appear on the next 60s evaluation.
                </div>
              ) : (
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 bg-bg1">
                    <tr className="border-b border-line">
                      <th className="cf-label px-2 py-1.5 text-left">Time</th>
                      <th className="cf-label px-2 py-1.5 text-left">Signal</th>
                      <th className="cf-label px-2 py-1.5 text-right">Price</th>
                      <th className="cf-label px-2 py-1.5 text-left">Order</th>
                      <th className="cf-label px-2 py-1.5 text-left">Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {signals.map((s) => (
                      <tr key={s.id} className="border-b border-line/60">
                        <td className="cf-num whitespace-nowrap px-2 py-1 text-2xs text-t2">{s.at.slice(11, 19)}</td>
                        <td className="px-2 py-1">
                          <Badge
                            tone={
                              s.signal === 'BUY' ? 'pos'
                              : s.signal === 'SELL' ? 'neg'
                              : s.signal === 'STOP_LOSS' ? 'warn'
                                                            : s.signal === 'TRAILING_STOP' ? 'warn'
                              : s.signal === 'TAKE_PROFIT' ? 'pos'
                              : 'muted'
                            }
                          >
                            {s.signal}
                          </Badge>
                        </td>
                        <td className="cf-num px-2 py-1 text-right text-t1">
                          {s.price != null ? s.price.toFixed(2) : 'â€”'}
                        </td>
                        <td className="cf-num px-2 py-1 text-2xs text-t2">{s.order_status ?? 'â€”'}</td>
                        <td className="max-w-[300px] truncate px-2 py-1 text-2xs text-t2" title={s.summary ?? ''}>
                          {s.summary ?? 'â€”'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}