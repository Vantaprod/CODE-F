'use client';

import { useEffect, useMemo, useState } from 'react';
import { Panel, Badge, ProvenanceBadge, SectionHeader, EmptyState } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';
import type { StrategyType, BacktestParams, BacktestMetrics, EquityPoint } from '@/lib/backtest';

type SavedStrategy = {
  id: string; name: string; symbol: string; tf: string;
  strategyType: StrategyType; params: BacktestParams; version: string; status: string;
};

type BacktestResponse = {
  ok: boolean;
  error?: string;
  data?: {
    symbol: string; tf: string; bars: number; strategyType: StrategyType;
    params: BacktestParams; feeBps: number; slippageBps: number;
    full: { metrics: BacktestMetrics; equityCurve: EquityPoint[]; trades: unknown[] };
    inSample: { bars: number; metrics: BacktestMetrics };
    outOfSample: { bars: number; metrics: BacktestMetrics } | null;
    promotion: { allPass: boolean };
  };
  provenance?: { kind: string; source: string; note?: string };
  asOf?: string;
};

type RunEntry = {
  strategyId: string; strategyName: string; symbol: string; tf: string;
  strategyType: StrategyType; result: BacktestResponse;
};

type AccountRow = {
  id: string; name: string; currency: string; initial_balance: number;
  cash: number; peak_equity: number; realized_pnl: number;
};
type SnapshotRow = {
  id: number; account_id: string; timestamp: string; cash: number;
  positions_value: number; equity: number; peak_equity: number; realized_pnl: number;
};
type ClosedTradeRow = {
  id: string; account_id: string; symbol: string; side: string; qty: number;
  entry_price: number; exit_price: number; realized_pnl: number; fee: number;
  opened_at: string | null; closed_at: string; order_id: string | null; execution_id: string | null;
};
type ActualData = { account: AccountRow | null; snapshots: SnapshotRow[]; closedTrades: ClosedTradeRow[] };

const STRATEGY_LABELS: Record<StrategyType, string> = {
  sma_cross: 'SMA Crossover',
  ema_cross: 'EMA Crossover',
  rsi_reversion: 'RSI Mean Reversion',
  bollinger_breakout: 'Bollinger Breakout',
  macd_trend: 'MACD Trend',
  donchian_breakout: 'Donchian Breakout',
  momentum_roc: 'Momentum ROC',
};

function EquityCurve({ points }: { points: EquityPoint[] }) {
  if (points.length < 2) return <div className="py-3 text-xs text-t2">Not enough points for a curve.</div>;
  const w = 780; const h = 220;
  const pad = { top: 14, right: 56, bottom: 22, left: 56 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  let lo = Infinity; let hi = -Infinity;
  for (const p of points) { if (p.equity < lo) lo = p.equity; if (p.equity > hi) hi = p.equity; }
  const span = Math.max(hi - lo, 1e-9);
  const xOf = (i: number) => pad.left + (i / (points.length - 1)) * plotW;
  const yOf = (v: number) => pad.top + ((hi - v) / span) * plotH;
  const eqPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.equity).toFixed(1)}`).join(' ');
  const maxDd = Math.max(1, ...points.map((p) => p.drawdown));
  const ddY = (dd: number) => pad.top + plotH - (dd / maxDd) * (plotH * 0.35);
  const ddPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${ddY(p.drawdown).toFixed(1)}`).join(' ');
  const ddBase = pad.top + plotH;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[220px] w-full" preserveAspectRatio="none">
      {[0, 1, 2, 3, 4].map((i) => {
        const y = pad.top + (plotH * i) / 4;
        const v = hi - ((hi - lo) * i) / 4;
        return (
          <g key={i}>
            <line x1={pad.left} x2={w - pad.right} y1={y} y2={y} stroke="var(--cf-grid)" strokeWidth="1" />
            <text x={w - pad.right + 6} y={y + 3} fontSize="9" fill="var(--cf-text-2)" style={{ fontFamily: 'ui-monospace, monospace' }}>
              {v.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </text>
          </g>
        );
      })}
      <path d={eqPath} fill="none" stroke="var(--cf-accent)" strokeWidth="1.6" />
      <path d={ddPath + ` L ${xOf(points.length - 1).toFixed(1)} ${ddBase} L ${xOf(0).toFixed(1)} ${ddBase} Z`} fill="var(--cf-neg)" fillOpacity="0.16" stroke="none" />
      <path d={ddPath} fill="none" stroke="var(--cf-neg)" strokeWidth="1" />
    </svg>
  );
}

type Bucket = { label: string; retPct: number };

function bucketReturns(points: EquityPoint[], mode: 'day' | 'week' | 'month'): Bucket[] {
  if (points.length < 2) return [];
  const groups = new Map<string, { start: number; end: number }>();
  for (const p of points) {
    const d = new Date(p.t);
    let key: string;
    if (mode === 'day') key = d.toISOString().slice(0, 10);
    else if (mode === 'week') {
      const y = d.getUTCFullYear();
      const startOfYear = Date.UTC(y, 0, 1);
      const week = Math.floor((d.getTime() - startOfYear) / (7 * 86400000));
      key = `${y}-W${String(week + 1).padStart(2, '0')}`;
    } else key = d.toISOString().slice(0, 7);
    const g = groups.get(key);
    if (!g) groups.set(key, { start: p.equity, end: p.equity });
    else g.end = p.equity;
  }
  return Array.from(groups.entries()).map(([label, g]) => ({
    label, retPct: g.start > 0 ? ((g.end - g.start) / g.start) * 100 : 0,
  }));
}

export default function PerformancePage() {
  const [tab, setTab] = useState<'simulated' | 'actual'>('simulated');
  const [library, setLibrary] = useState<SavedStrategy[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [runs, setRuns] = useState<RunEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [bucketMode, setBucketMode] = useState<'day' | 'week' | 'month'>('day');
  const [expandedRun, setExpandedRun] = useState<string | null>(null);
  const [actualBucketMode, setActualBucketMode] = useState<'day' | 'week' | 'month'>('day');

  const actualLive = useLive<ActualData>('/api/performance/actual', 5000);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('codef.strategies.v1');
      if (stored) {
        const parsed = JSON.parse(stored) as SavedStrategy[];
        if (Array.isArray(parsed)) setLibrary(parsed);
      }
    } catch { /* ignore */ }
  }, []);

  const toggle = (id: string) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const runAll = async () => {
    if (selectedIds.size === 0) return;
    setRunning(true);
    setRunError(null);
    const entries: RunEntry[] = [];
    try {
      for (const id of Array.from(selectedIds)) {
        const s = library.find((l) => l.id === id);
        if (!s) continue;
        const res = await fetch('/api/backtest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            symbol: s.symbol, tf: s.tf, strategyType: s.strategyType, params: s.params,
            feeBps: 5, slippageBps: 2, initialCapital: 100000, limit: 800, runOptimization: false,
          }),
        });
        const body = (await res.json()) as BacktestResponse;
        entries.push({ strategyId: s.id, strategyName: s.name, symbol: s.symbol, tf: s.tf, strategyType: s.strategyType, result: body });
      }
      setRuns(entries);
    } catch (e) { setRunError(String(e)); } finally { setRunning(false); }
  };

  const sortedRuns = useMemo(
    () => [...runs].sort((a, b) => (b.result.data?.full.metrics.sharpeRatio ?? 0) - (a.result.data?.full.metrics.sharpeRatio ?? 0)),
    [runs],
  );
  const expanded = runs.find((r) => r.strategyId === expandedRun) ?? null;

  // Actual performance computations
  const actual = actualLive.data;
  const actualPoints: EquityPoint[] = useMemo(() => {
    const snaps = actual?.snapshots ?? [];
    return snaps.map((s) => {
      const peak = s.peak_equity > 0 ? s.peak_equity : s.equity;
      const dd = peak > 0 ? ((peak - s.equity) / peak) * 100 : 0;
      return { t: new Date(s.timestamp).getTime(), equity: s.equity, drawdown: Math.max(0, dd) };
    });
  }, [actual]);

  const actualMetrics = useMemo(() => {
    const trades = actual?.closedTrades ?? [];
    const total = trades.length;
    let wins = 0, losses = 0, grossProfit = 0, grossLoss = 0, totalFees = 0, totalPnl = 0;
    for (const t of trades) {
      totalPnl += t.realized_pnl;
      totalFees += t.fee;
      if (t.realized_pnl > 0) { wins++; grossProfit += t.realized_pnl; }
      else { losses++; grossLoss += Math.abs(t.realized_pnl); }
    }
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;
    const avgTrade = total > 0 ? totalPnl / total : 0;
    const snaps = actual?.snapshots ?? [];
    const maxDd = actualPoints.reduce((m, p) => Math.max(m, p.drawdown), 0);
    const initial = actual?.account?.initial_balance ?? 0;
    const latestEquity = actualPoints.length > 0 ? actualPoints[actualPoints.length - 1].equity : (actual?.account?.cash ?? 0);
    const netReturnPct = initial > 0 ? ((latestEquity - initial) / initial) * 100 : 0;
    return { total, wins, losses, winRate, profitFactor, avgTrade, totalFees, totalPnl, maxDd, initial, latestEquity, netReturnPct };
  }, [actual, actualPoints]);

  const actualNoTrades = actual != null && (actual.closedTrades.length === 0) && (actual.snapshots.length <= 1);

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Performance"
        description="Separates simulated (backtest) performance from actual paper-trading performance. Simulated is computed from real historical candles. Actual reads the SQLite ledger (equity snapshots and closed trades) from the paper engine. No live broker account exists."
      />

      <div className="flex items-center gap-1">
        <button type="button" onClick={() => setTab('simulated')}
          className={cn('cf-focus border px-3 py-1 text-2xs font-semibold uppercase tracking-wider',
            tab === 'simulated' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1 hover:text-t0')}>
          SIMULATED (BACKTEST)
        </button>
        <button type="button" onClick={() => setTab('actual')}
          className={cn('cf-focus border px-3 py-1 text-2xs font-semibold uppercase tracking-wider',
            tab === 'actual' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1 hover:text-t0')}>
          ACTUAL (PAPER ENGINE)
        </button>
      </div>

      {tab === 'actual' ? (
        <>
          {actualLive.loading && !actual ? (
            <Panel title="Actual performance" density="tight">
              <div className="py-8 text-center text-xs text-t2">Loading actual performance from SQLite...</div>
            </Panel>
          ) : actualLive.error || !actual ? (
            <Panel title="Actual performance" density="tight">
              <EmptyState title="Actual performance unavailable" message={actualLive.error ?? 'No response'} />
            </Panel>
          ) : actualNoTrades ? (
            <Panel title="Actual performance" subtitle="Paper engine ledger" density="tight">
              <EmptyState
                title="No closed paper trades yet"
                message="The paper account exists and has an initial equity snapshot. Submit paper orders from the Trading Terminal in PAPER TRADING mode; when positions are closed, realised P&L and the equity curve will populate this tab."
              />
            </Panel>
          ) : (
            <>
              <Panel title="Actual paper account" subtitle={actual.account?.name ?? 'paper-1'} density="tight">
                <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Latest equity</div>
                    <div className="cf-num text-sm font-semibold text-t0">{fmtPrice(actualMetrics.latestEquity, 2)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Net return</div>
                    <div className={cn('cf-num text-sm font-semibold', actualMetrics.netReturnPct >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(actualMetrics.netReturnPct)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Closed trades</div>
                    <div className="cf-num text-sm text-t0">{actualMetrics.total} ({actualMetrics.wins}W/{actualMetrics.losses}L)</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Win rate</div>
                    <div className="cf-num text-sm text-t0">{actualMetrics.winRate.toFixed(1)}%</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Profit factor</div>
                    <div className="cf-num text-sm text-t0">{actualMetrics.profitFactor.toFixed(2)}</div>
                  </div>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-5">
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Realised P&L (closed)</div>
                    <div className={cn('cf-num text-sm', actualMetrics.totalPnl >= 0 ? 'text-pos' : 'text-neg')}>{fmtPrice(actualMetrics.totalPnl, 2)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Avg trade</div>
                    <div className={cn('cf-num text-sm', actualMetrics.avgTrade >= 0 ? 'text-pos' : 'text-neg')}>{fmtPrice(actualMetrics.avgTrade, 2)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Fees paid</div>
                    <div className="cf-num text-sm text-t1">{fmtPrice(actualMetrics.totalFees, 2)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Max drawdown</div>
                    <div className="cf-num text-sm text-neg">{actualMetrics.maxDd.toFixed(2)}%</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Snapshots</div>
                    <div className="cf-num text-sm text-t1">{actual.snapshots.length}</div>
                  </div>
                </div>
              </Panel>

              <Panel title="Actual equity curve" subtitle="From SQLite equity_snapshots (paper engine)" density="tight">
                <EquityCurve points={actualPoints} />
              </Panel>

              <div className="grid gap-3 lg:grid-cols-2">
                <Panel title="Period returns (actual)" subtitle="Aggregated from paper equity snapshots" density="tight">
                  <div className="mb-2 flex items-center gap-1">
                    {(['day', 'week', 'month'] as const).map((m) => (
                      <button key={m} type="button" onClick={() => setActualBucketMode(m)}
                        className={cn('cf-focus border px-1.5 py-0.5 text-2xs',
                          actualBucketMode === m ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1')}>
                        {m.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  {(() => {
                    const buckets = bucketReturns(actualPoints, actualBucketMode);
                    if (buckets.length === 0) return <div className="text-xs text-t2">No period data yet.</div>;
                    return (
                      <div className="max-h-64 overflow-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-line">
                              <th className="cf-label px-2 py-1.5 text-left">Period</th>
                              <th className="cf-label px-2 py-1.5 text-right">Return</th>
                            </tr>
                          </thead>
                          <tbody>
                            {buckets.map((b) => (
                              <tr key={b.label} className="border-b border-line/60">
                                <td className="px-2 py-1 cf-num text-t1">{b.label}</td>
                                <td className={cn('px-2 py-1 cf-num text-right', b.retPct >= 0 ? 'text-pos' : 'text-neg')}>
                                  {fmtPct(b.retPct)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </Panel>

                <Panel title="Execution-quality from ledger" subtitle="Fees and realised P&L from closed trades" density="tight">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="border border-line bg-bg1 p-2">
                      <div className="cf-label">Total fees</div>
                      <div className="cf-num text-sm text-t1">{fmtPrice(actualMetrics.totalFees, 2)}</div>
                    </div>
                    <div className="border border-line bg-bg1 p-2">
                      <div className="cf-label">Net realised P&L</div>
                      <div className={cn('cf-num text-sm', actualMetrics.totalPnl >= 0 ? 'text-pos' : 'text-neg')}>{fmtPrice(actualMetrics.totalPnl, 2)}</div>
                    </div>
                  </div>
                  <p className="mt-2 text-2xs text-t2">
                    Fees are 5 bps of notional per fill plus 2 bps slippage at fill time. This ledger is authoritative for realised P&L of closed trades.
                  </p>
                </Panel>
              </div>

              <Panel title="Closed trades" subtitle={`${actual.closedTrades.length} closed trade(s) · newest first`} density="tight">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line">
                        <th className="cf-label px-2 py-1.5 text-left">Closed</th>
                        <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                        <th className="cf-label px-2 py-1.5 text-left">Side</th>
                        <th className="cf-label px-2 py-1.5 text-right">Qty</th>
                        <th className="cf-label px-2 py-1.5 text-right">Entry</th>
                        <th className="cf-label px-2 py-1.5 text-right">Exit</th>
                        <th className="cf-label px-2 py-1.5 text-right">Realised P&L</th>
                        <th className="cf-label px-2 py-1.5 text-right">Fee</th>
                      </tr>
                    </thead>
                    <tbody>
                      {actual.closedTrades.map((t) => (
                        <tr key={t.id} className="border-b border-line/60">
                          <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(t.closed_at)}</td>
                          <td className="px-2 py-1 font-semibold text-t0">{t.symbol}</td>
                          <td className="px-2 py-1"><Badge tone={t.side === 'LONG' ? 'pos' : 'neg'}>{t.side}</Badge></td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{t.qty}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(t.entry_price, 2)}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(t.exit_price, 2)}</td>
                          <td className={cn('px-2 py-1 cf-num text-right', t.realized_pnl >= 0 ? 'text-pos' : 'text-neg')}>
                            {fmtPrice(t.realized_pnl, 2)}
                          </td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(t.fee, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          )}
        </>
      ) : (
        <>
          <Panel title="Strategy selection" subtitle="Choose strategies from library to run backtests" density="tight">
            {library.length === 0 ? (
              <EmptyState title="No strategies in library" message="Open Strategy Lab to create strategies. Saved strategies appear here for performance review." />
            ) : (
              <>
                <ul className="space-y-1">
                  {library.map((s) => (
                    <li key={s.id}>
                      <label className="flex cursor-pointer items-center gap-2 border border-line bg-bg1 px-2 py-1 text-xs">
                        <input type="checkbox" checked={selectedIds.has(s.id)} onChange={() => toggle(s.id)} className="accent-[var(--cf-accent)]" />
                        <span className="font-semibold text-t0">{s.name}</span>
                        <span className="text-2xs text-t2">{s.symbol} · {s.tf} · {STRATEGY_LABELS[s.strategyType]} · {s.version}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex items-center gap-2">
                  <button type="button" onClick={runAll} disabled={running || selectedIds.size === 0}
                    className="cf-focus border border-accent bg-accent/10 px-3 py-1.5 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50">
                    {running ? 'RUNNING...' : `RUN BACKTEST${selectedIds.size > 1 ? 'S' : ''} (${selectedIds.size})`}
                  </button>
                  {runError ? <span className="text-2xs text-neg">{runError}</span> : null}
                </div>
              </>
            )}
          </Panel>

          {runs.length > 0 && (
            <Panel title="Simulated performance comparison" subtitle="Ranked by Sharpe ratio (higher is better). Backtest-derived, not live." right={<Badge tone="warn">SIMULATED</Badge>} density="tight">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="cf-label px-2 py-1.5 text-left">Strategy</th>
                      <th className="cf-label px-2 py-1.5 text-right">Net Return</th>
                      <th className="cf-label px-2 py-1.5 text-right">Max DD</th>
                      <th className="cf-label px-2 py-1.5 text-right">Sharpe</th>
                      <th className="cf-label px-2 py-1.5 text-right">Sortino</th>
                      <th className="cf-label px-2 py-1.5 text-right">Profit Factor</th>
                      <th className="cf-label px-2 py-1.5 text-right">Win Rate</th>
                      <th className="cf-label px-2 py-1.5 text-right">Trades</th>
                      <th className="cf-label px-2 py-1.5 text-right">Fees</th>
                      <th className="cf-label px-2 py-1.5 text-right">OOS Return</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedRuns.map((r) => {
                      const m = r.result.data?.full.metrics;
                      if (!m) return null;
                      const oos = r.result.data?.outOfSample?.metrics;
                      return (
                        <tr key={r.strategyId}
                          onClick={() => setExpandedRun(expandedRun === r.strategyId ? null : r.strategyId)}
                          className={cn('border-b border-line/60 cf-row-hover cursor-pointer', expandedRun === r.strategyId ? 'bg-accent/10' : '')}>
                          <td className="px-2 py-1 font-semibold text-t0">{r.strategyName}</td>
                          <td className={cn('px-2 py-1 cf-num text-right', m.netReturnPct >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(m.netReturnPct)}</td>
                          <td className="px-2 py-1 cf-num text-right text-neg">{m.maxDrawdownPct.toFixed(2)}%</td>
                          <td className="px-2 py-1 cf-num text-right text-t0">{m.sharpeRatio.toFixed(2)}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{m.sortinoRatio.toFixed(2)}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{m.profitFactor.toFixed(2)}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{m.winRatePct.toFixed(1)}%</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{m.totalTrades}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(m.totalFees, 2)}</td>
                          <td className={cn('px-2 py-1 cf-num text-right', oos && oos.netReturnPct >= 0 ? 'text-pos' : 'text-neg')}>
                            {oos ? fmtPct(oos.netReturnPct) : 'n/a'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}

          {expanded && expanded.result.data ? (
            <>
              <Panel
                title={`Detailed performance — ${expanded.strategyName}`}
                subtitle={`${expanded.symbol} · ${expanded.tf} · ${expanded.result.data.bars} bars · fees ${expanded.result.data.feeBps}bps / slippage ${expanded.result.data.slippageBps}bps`}
                right={expanded.result.provenance ? <ProvenanceBadge p={{ kind: expanded.result.provenance.kind as any, source: expanded.result.provenance.source, asOf: expanded.result.asOf ?? null, note: expanded.result.provenance.note }} showSource /> : null}
                density="tight"
              >
                <EquityCurve points={expanded.result.data.full.equityCurve} />
              </Panel>

              <div className="grid gap-3 lg:grid-cols-2">
                <Panel title="Period returns" subtitle="Aggregated from the equity curve" density="tight">
                  <div className="mb-2 flex items-center gap-1">
                    {(['day', 'week', 'month'] as const).map((m) => (
                      <button key={m} type="button" onClick={() => setBucketMode(m)}
                        className={cn('cf-focus border px-1.5 py-0.5 text-2xs', bucketMode === m ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1')}>
                        {m.toUpperCase()}
                      </button>
                    ))}
                  </div>
                  {(() => {
                    const buckets = bucketReturns(expanded.result.data!.full.equityCurve, bucketMode);
                    if (buckets.length === 0) return <div className="text-xs text-t2">No data.</div>;
                    return (
                      <div className="max-h-64 overflow-auto">
                        <table className="w-full border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-line">
                              <th className="cf-label px-2 py-1.5 text-left">Period</th>
                              <th className="cf-label px-2 py-1.5 text-right">Return</th>
                            </tr>
                          </thead>
                          <tbody>
                            {buckets.map((b) => (
                              <tr key={b.label} className="border-b border-line/60">
                                <td className="px-2 py-1 cf-num text-t1">{b.label}</td>
                                <td className={cn('px-2 py-1 cf-num text-right', b.retPct >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(b.retPct)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </Panel>

                <Panel title="Risk-adjusted performance" density="tight">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div><div className="cf-label">Sharpe</div><div className="cf-num text-sm text-t0">{expanded.result.data.full.metrics.sharpeRatio.toFixed(2)}</div></div>
                    <div><div className="cf-label">Sortino</div><div className="cf-num text-sm text-t0">{expanded.result.data.full.metrics.sortinoRatio.toFixed(2)}</div></div>
                    <div><div className="cf-label">Max DD</div><div className="cf-num text-sm text-neg">{expanded.result.data.full.metrics.maxDrawdownPct.toFixed(2)}%</div></div>
                    <div><div className="cf-label">Profit Factor</div><div className="cf-num text-sm text-t0">{expanded.result.data.full.metrics.profitFactor.toFixed(2)}</div></div>
                    <div><div className="cf-label">Win Rate</div><div className="cf-num text-sm text-t0">{expanded.result.data.full.metrics.winRatePct.toFixed(1)}%</div></div>
                    <div><div className="cf-label">Avg Trade</div><div className={cn('cf-num text-sm', expanded.result.data.full.metrics.avgTradePct >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(expanded.result.data.full.metrics.avgTradePct)}</div></div>
                    <div><div className="cf-label">Transaction Costs</div><div className="cf-num text-sm text-t1">{fmtPrice(expanded.result.data.full.metrics.totalFees, 2)}</div></div>
                    <div><div className="cf-label">Exposure</div><div className="cf-num text-sm text-t1">{expanded.result.data.full.metrics.exposurePct.toFixed(1)}%</div></div>
                  </div>
                </Panel>
              </div>

              <Panel title="Walk-forward and out-of-sample" density="tight">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line">
                        <th className="cf-label px-2 py-1.5 text-left">Segment</th>
                        <th className="cf-label px-2 py-1.5 text-right">Bars</th>
                        <th className="cf-label px-2 py-1.5 text-right">Return</th>
                        <th className="cf-label px-2 py-1.5 text-right">Sharpe</th>
                        <th className="cf-label px-2 py-1.5 text-right">Max DD</th>
                        <th className="cf-label px-2 py-1.5 text-right">Trades</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-b border-line/60">
                        <td className="px-2 py-1 text-t0">In-sample (70%)</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{expanded.result.data.inSample.bars}</td>
                        <td className={cn('px-2 py-1 cf-num text-right', expanded.result.data.inSample.metrics.netReturnPct >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(expanded.result.data.inSample.metrics.netReturnPct)}</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{expanded.result.data.inSample.metrics.sharpeRatio.toFixed(2)}</td>
                        <td className="px-2 py-1 cf-num text-right text-neg">{expanded.result.data.inSample.metrics.maxDrawdownPct.toFixed(2)}%</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{expanded.result.data.inSample.metrics.totalTrades}</td>
                      </tr>
                      <tr className="border-b border-line/60">
                        <td className="px-2 py-1 text-t0">Out-of-sample (30%)</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{expanded.result.data.outOfSample?.bars ?? 0}</td>
                        <td className={cn('px-2 py-1 cf-num text-right', (expanded.result.data.outOfSample?.metrics.netReturnPct ?? 0) >= 0 ? 'text-pos' : 'text-neg')}>{expanded.result.data.outOfSample ? fmtPct(expanded.result.data.outOfSample.metrics.netReturnPct) : 'n/a'}</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{expanded.result.data.outOfSample ? expanded.result.data.outOfSample.metrics.sharpeRatio.toFixed(2) : 'n/a'}</td>
                        <td className="px-2 py-1 cf-num text-right text-neg">{expanded.result.data.outOfSample ? expanded.result.data.outOfSample.metrics.maxDrawdownPct.toFixed(2) + '%' : 'n/a'}</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{expanded.result.data.outOfSample ? expanded.result.data.outOfSample.metrics.totalTrades : 'n/a'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </Panel>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}