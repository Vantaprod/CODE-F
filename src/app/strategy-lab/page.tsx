'use client';

import { useEffect, useMemo, useState } from 'react';
import { Panel, Badge, ProvenanceBadge, SectionHeader, EmptyState } from '@/components/ui/primitives';
import { Select } from '@/components/ui/Select';
import { DeployedPanel } from '@/components/strategy/DeployedPanel';
import { INSTRUMENTS, INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';
import type { StrategyType, BacktestParams, BacktestMetrics, EquityPoint, TradeRecord } from '@/lib/backtest';

type BacktestResponse = {
  ok: boolean;
  error?: string;
  data?: {
    symbol: string;
    tf: string;
    bars: number;
    strategyType: StrategyType;
    params: BacktestParams;
    feeBps: number;
    slippageBps: number;
    full: {
      metrics: BacktestMetrics;
      equityCurve: EquityPoint[];
      trades: TradeRecord[];
    };
    inSample: { bars: number; metrics: BacktestMetrics };
    outOfSample: { bars: number; metrics: BacktestMetrics } | null;
    optimization: {
      tested: Array<{ params: BacktestParams; isNetReturnPct: number; isSharpe: number; isMaxDdPct: number }>;
      bestParams: BacktestParams | null;
      bestIsMetrics: BacktestMetrics | null;
      bestOosMetrics: BacktestMetrics | null;
    } | null;
    promotion: {
      gates: Array<{ id: string; label: string; pass: boolean; detail: string }>;
      allPass: boolean;
      eligibleForPaper: boolean;
    };
  };
  provenance?: { kind: string; source: string; note?: string };
  asOf?: string;
};

type SavedStrategy = {
  id: string;
  name: string;
  symbol: string;
  tf: string;
  strategyType: StrategyType;
  params: BacktestParams;
  version: string;
  status: 'DRAFT' | 'BACKTESTED' | 'WALK_FORWARD_PASSED' | 'PAPER_CANDIDATE';
  lastNetReturn?: number;
  lastSharpe?: number;
  lastMaxDd?: number;
};

const STARTER_STRATEGIES: SavedStrategy[] = [
  { id: 'btc-sma', name: 'BTC 1h SMA Crossover', symbol: 'BTCUSD', tf: '1h', strategyType: 'sma_cross', params: { fastPeriod: 10, slowPeriod: 30, stopLossPct: 3, takeProfitPct: 8, allowShort: true }, version: 'v1', status: 'DRAFT' },
  { id: 'eth-rsi', name: 'ETH 15m RSI Reversion', symbol: 'ETHUSD', tf: '15m', strategyType: 'rsi_reversion', params: { rsiPeriod: 14, rsiOversold: 30, rsiOverbought: 70, stopLossPct: 2, takeProfitPct: 5, allowShort: true }, version: 'v1', status: 'DRAFT' },
  { id: 'spx-macd', name: 'SPX 1h MACD Trend', symbol: 'SPX', tf: '1h', strategyType: 'macd_trend', params: { stopLossPct: 2, takeProfitPct: 5, allowShort: false }, version: 'v1', status: 'DRAFT' },
  { id: 'xau-donch', name: 'XAUUSD 1d Donchian Breakout', symbol: 'XAUUSD', tf: '1d', strategyType: 'donchian_breakout', params: { slowPeriod: 20, stopLossPct: 3, takeProfitPct: 8, allowShort: true }, version: 'v1', status: 'DRAFT' },
];

const STRATEGY_LABELS: Record<StrategyType, string> = {
  sma_cross: 'SMA Crossover',
  ema_cross: 'EMA Crossover',
  rsi_reversion: 'RSI Mean Reversion',
  bollinger_breakout: 'Bollinger Band Breakout',
  macd_trend: 'MACD Trend',
  donchian_breakout: 'Donchian Channel Breakout',
  momentum_roc: 'Momentum / ROC',
};

const TFS = ['15m', '1h', '4h', '1d'];

function EquityChart({ points }: { points: EquityPoint[] }) {
  if (points.length < 2) return null;
  const w = 800;
  const h = 220;
  const pad = { top: 16, right: 56, bottom: 22, left: 56 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of points) {
    if (p.equity < lo) lo = p.equity;
    if (p.equity > hi) hi = p.equity;
  }
  const span = Math.max(hi - lo, 1e-9);
  const xOf = (i: number) => pad.left + (i / (points.length - 1)) * plotW;
  const yOf = (v: number) => pad.top + ((hi - v) / span) * plotH;
  const eqPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.equity).toFixed(1)}`).join(' ');
  const maxDd = Math.max(...points.map((p) => p.drawdown), 1);
  const ddYOf = (dd: number) => pad.top + plotH - (dd / maxDd) * (plotH * 0.35);
  const ddPath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${ddYOf(p.drawdown).toFixed(1)}`).join(' ');
  const ddBaseY = pad.top + plotH;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-[220px] w-full" preserveAspectRatio="none">
      {[0, 1, 2, 3, 4].map((i) => {
        const y = pad.top + (plotH * i) / 4;
        const val = hi - ((hi - lo) * i) / 4;
        return (
          <g key={i}>
            <line x1={pad.left} x2={w - pad.right} y1={y} y2={y} stroke="var(--cf-grid)" strokeWidth="1" />
            <text x={w - pad.right + 6} y={y + 3} fontSize="9" fill="var(--cf-text-2)" style={{ fontFamily: 'ui-monospace, monospace' }}>
              {val.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </text>
          </g>
        );
      })}
      <path d={eqPath} fill="none" stroke="var(--cf-accent)" strokeWidth="1.6" />
      <path d={ddPath + ` L ${xOf(points.length - 1).toFixed(1)} ${ddBaseY} L ${xOf(0).toFixed(1)} ${ddBaseY} Z`} fill="var(--cf-neg)" fillOpacity="0.16" stroke="none" />
      <path d={ddPath} fill="none" stroke="var(--cf-neg)" strokeWidth="1" />
    </svg>
  );
}

export default function StrategyLabPage() {
  const [library, setLibrary] = useState<SavedStrategy[]>(STARTER_STRATEGIES);
  const [loaded, setLoaded] = useState(false);
  const [selectedId, setSelectedId] = useState<string>(STARTER_STRATEGIES[0].id);

  const [name, setName] = useState(STARTER_STRATEGIES[0].name);
  const [symbol, setSymbol] = useState(STARTER_STRATEGIES[0].symbol);
  const [tf, setTf] = useState(STARTER_STRATEGIES[0].tf);
  const [strategyType, setStrategyType] = useState<StrategyType>(STARTER_STRATEGIES[0].strategyType);
  const [params, setParams] = useState<BacktestParams>(STARTER_STRATEGIES[0].params);
  const [feeBps, setFeeBps] = useState(5);
  const [slippageBps, setSlippageBps] = useState(2);

  const [result, setResult] = useState<BacktestResponse | null>(null);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [runOptimization, setRunOptimization] = useState(false);
  const [paperNotice, setPaperNotice] = useState<string | null>(null);
  const [deployFeedback, setDeployFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [deploySize, setDeploySize] = useState(1000);
  const [deployStopPct, setDeployStopPct] = useState(3);
  const [deployTakePct, setDeployTakePct] = useState(8);
  const [deployTrailPct, setDeployTrailPct] = useState(5);

  const deployStrategy = async (s: SavedStrategy) => {
    setDeployFeedback(null);
    try {
      const res = await fetch('/api/strategies/deployed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          libraryId: s.id,
          name: s.name,
          symbol: s.symbol,
          tf: s.tf,
          strategyType: s.strategyType,
          params: s.params,
          sizeUsd: deploySize,
          stopLossPct: deployStopPct,
          takeProfitPct: deployTakePct,
          trailingStopPct: deployTrailPct,
          backtestStats: (s as unknown as Record<string, unknown>).stats
            ?? (s as unknown as Record<string, unknown>).backtest
            ?? (s as unknown as Record<string, unknown>).backtestStats
            ?? null,
        }),
      });
      const body = await res.json();
      if (body.ok) {
        setDeployFeedback({ ok: true, message: 'Deployed: ' + s.name + ' (eval starts within 60s)' });
      } else {
        setDeployFeedback({ ok: false, message: body.error || 'Deploy failed' });
      }
    } catch (e) {
      setDeployFeedback({ ok: false, message: String(e) });
    }
  };

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem('codef.strategies.v1');
      if (stored) {
        const parsed = JSON.parse(stored) as SavedStrategy[];
        if (Array.isArray(parsed) && parsed.length > 0) setLibrary(parsed);
      }
    } catch {
      // ignore storage errors
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem('codef.strategies.v1', JSON.stringify(library));
    } catch {
      // ignore
    }
  }, [library, loaded]);

  const loadStrategy = (s: SavedStrategy) => {
    setSelectedId(s.id);
    setName(s.name);
    setSymbol(s.symbol);
    setTf(s.tf);
    setStrategyType(s.strategyType);
    setParams(s.params);
    setResult(null);
    setRunError(null);
    setPaperNotice(null);
  };

  const saveToLibrary = () => {
    const existing = library.find((l) => l.id === selectedId);
    const next: SavedStrategy = {
      id: existing ? existing.id : 'strat-' + Date.now(),
      name,
      symbol,
      tf,
      strategyType,
      params,
      version: existing ? bumpVersion(existing.version) : 'v1',
      status: result?.data ? (result.data.promotion.allPass ? 'PAPER_CANDIDATE' : 'BACKTESTED') : 'DRAFT',
      lastNetReturn: result?.data?.full.metrics.netReturnPct,
      lastSharpe: result?.data?.full.metrics.sharpeRatio,
      lastMaxDd: result?.data?.full.metrics.maxDrawdownPct,
    };
    setLibrary((prev) => {
      const idx = prev.findIndex((p) => p.id === next.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = next;
        return copy;
      }
      return [...prev, next];
    });
    setSelectedId(next.id);
  };

  const runBacktest = async () => {
    setRunning(true);
    setRunError(null);
    setPaperNotice(null);
    try {
      const res = await fetch('/api/backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          tf,
          strategyType,
          params,
          feeBps,
          slippageBps,
          initialCapital: 100000,
          limit: 800,
          runOptimization,
        }),
      });
      const body = (await res.json()) as BacktestResponse;
      if (!body.ok || !body.data) {
        setRunError(body.error ?? 'Backtest failed');
        setResult(null);
      } else {
        setResult(body);
      }
    } catch (e) {
      setRunError(String(e));
      setResult(null);
    } finally {
      setRunning(false);
    }
  };

  const symbolMeta = INSTRUMENT_BY_SYMBOL[symbol];
  const digits = symbolMeta?.digits ?? 2;

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Strategy Lab"
        description="Quantitative research environment: strategy library, parameter configuration, real historical backtests, walk-forward and out-of-sample validation, parameter optimisation and promotion workflow. Backtests run server-side over live adapter candles with fees and slippage."
        right={result?.provenance ? <ProvenanceBadge p={{ kind: result.provenance.kind as any, source: result.provenance.source, asOf: result.asOf ?? null, note: result.provenance.note }} showSource /> : null}
      />

      <div className="grid gap-3 xl:grid-cols-[290px_minmax(0,1fr)_300px]">
        {/* Left: configuration */}
        <Panel title="Strategy configuration" subtitle="Create or modify strategy" density="tight">
          <div className="space-y-2.5">
            <div>
              <label className="cf-label">Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0"
              />
            </div>
            <div>
              <label className="cf-label">Instrument</label>
              <Select
                value={symbol}
                onChange={setSymbol}
                options={INSTRUMENTS.map((i) => ({ value: i.symbol, label: i.symbol + ' - ' + i.name }))}
                size="sm"
                className="mt-1 w-full"
                ariaLabel="Instrument"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="cf-label">Timeframe</label>
                <Select
                  value={tf}
                  onChange={setTf}
                  options={TFS.map((t) => ({ value: t, label: t }))}
                  size="sm"
                  className="mt-1 w-full"
                  ariaLabel="Timeframe"
                />
              </div>
              <div>
                <label className="cf-label">Allow short</label>
                <Select
                  value={params.allowShort === false ? 'no' : 'yes'}
                  onChange={(v) => setParams((p) => ({ ...p, allowShort: v === 'yes' }))}
                  options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'Long only' }]}
                  size="sm"
                  className="mt-1 w-full"
                  ariaLabel="Allow short"
                />
              </div>
            </div>
            <div>
              <label className="cf-label">Strategy type</label>
              <Select
                value={strategyType}
                onChange={(v) => setStrategyType(v as StrategyType)}
                options={(Object.keys(STRATEGY_LABELS) as StrategyType[]).map((k) => ({ value: k, label: STRATEGY_LABELS[k] }))}
                size="sm"
                className="mt-1 w-full"
                ariaLabel="Strategy type"
              />
            </div>

            {(strategyType === 'sma_cross' || strategyType === 'ema_cross') ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="cf-label">Fast period</label>
                  <input
                    type="number"
                    value={params.fastPeriod ?? 10}
                    onChange={(e) => setParams((p) => ({ ...p, fastPeriod: Number(e.target.value) }))}
                    className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                  />
                </div>
                <div>
                  <label className="cf-label">Slow period</label>
                  <input
                    type="number"
                    value={params.slowPeriod ?? 30}
                    onChange={(e) => setParams((p) => ({ ...p, slowPeriod: Number(e.target.value) }))}
                    className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                  />
                </div>
              </div>
            ) : null}

            {strategyType === 'rsi_reversion' ? (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="cf-label">RSI period</label>
                  <input
                    type="number"
                    value={params.rsiPeriod ?? 14}
                    onChange={(e) => setParams((p) => ({ ...p, rsiPeriod: Number(e.target.value) }))}
                    className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                  />
                </div>
                <div>
                  <label className="cf-label">Oversold</label>
                  <input
                    type="number"
                    value={params.rsiOversold ?? 30}
                    onChange={(e) => setParams((p) => ({ ...p, rsiOversold: Number(e.target.value) }))}
                    className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                  />
                </div>
                <div>
                  <label className="cf-label">Overbought</label>
                  <input
                    type="number"
                    value={params.rsiOverbought ?? 70}
                    onChange={(e) => setParams((p) => ({ ...p, rsiOverbought: Number(e.target.value) }))}
                    className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                  />
                </div>
              </div>
            ) : null}

            {strategyType === 'bollinger_breakout' ? (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="cf-label">BB period</label>
                  <input
                    type="number"
                    value={params.bbPeriod ?? 20}
                    onChange={(e) => setParams((p) => ({ ...p, bbPeriod: Number(e.target.value) }))}
                    className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                  />
                </div>
                <div>
                  <label className="cf-label">BB mult</label>
                  <input
                    type="number"
                    step="0.1"
                    value={params.bbMult ?? 2}
                    onChange={(e) => setParams((p) => ({ ...p, bbMult: Number(e.target.value) }))}
                    className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                  />
                </div>
              </div>
            ) : null}

            {strategyType === 'momentum_roc' ? (
              <div>
                <label className="cf-label">ROC period</label>
                <input
                  type="number"
                  value={params.rocPeriod ?? 14}
                  onChange={(e) => setParams((p) => ({ ...p, rocPeriod: Number(e.target.value) }))}
                  className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                />
              </div>
            ) : null}

            {strategyType === 'donchian_breakout' ? (
              <div>
                <label className="cf-label">Channel period</label>
                <input
                  type="number"
                  value={params.slowPeriod ?? 20}
                  onChange={(e) => setParams((p) => ({ ...p, slowPeriod: Number(e.target.value) }))}
                  className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                />
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="cf-label">Stop loss %</label>
                <input
                  type="number"
                  step="0.5"
                  value={params.stopLossPct ?? 3}
                  onChange={(e) => setParams((p) => ({ ...p, stopLossPct: Number(e.target.value) }))}
                  className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                />
              </div>
              <div>
                <label className="cf-label">Take profit %</label>
                <input
                  type="number"
                  step="0.5"
                  value={params.takeProfitPct ?? 8}
                  onChange={(e) => setParams((p) => ({ ...p, takeProfitPct: Number(e.target.value) }))}
                  className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="cf-label">Fee bps</label>
                <input
                  type="number"
                  value={feeBps}
                  onChange={(e) => setFeeBps(Number(e.target.value))}
                  className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                />
              </div>
              <div>
                <label className="cf-label">Slippage bps</label>
                <input
                  type="number"
                  value={slippageBps}
                  onChange={(e) => setSlippageBps(Number(e.target.value))}
                  className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-t1">
              <input
                type="checkbox"
                checked={runOptimization}
                onChange={(e) => setRunOptimization(e.target.checked)}
                className="accent-[var(--cf-accent)]"
              />
              Run parameter optimisation grid on in-sample
            </label>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={runBacktest}
                disabled={running}
                className="cf-focus flex-1 border border-accent bg-accent/10 px-2 py-2 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
              >
                {running ? 'RUNNING...' : 'RUN BACKTEST'}
              </button>
              <button
                type="button"
                onClick={saveToLibrary}
                className="cf-focus border border-line bg-bg1 px-2 py-2 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0"
              >
                SAVE
              </button>
            </div>
            {runError ? <div className="border border-neg/50 bg-neg/10 px-2 py-1.5 text-2xs text-neg">{runError}</div> : null}
          </div>
        </Panel>

        {/* Center: results */}
        <div className="flex min-w-0 flex-col gap-3">
          {!result?.data ? (
            <Panel title="Backtest results" subtitle="Configure a strategy and click Run Backtest" className="flex-1">
              <EmptyState
                title="No backtest yet"
                message="Configure parameters on the left and click RUN BACKTEST. The server will fetch live historical candles from Binance/Yahoo adapters, split in-sample/out-of-sample, and compute full performance and promotion gates."
              />
            </Panel>
          ) : (
            <>
              <Panel
                title={'Backtest: ' + result.data.symbol + ' / ' + result.data.tf + ' / ' + STRATEGY_LABELS[result.data.strategyType]}
                subtitle={result.data.bars + ' bars - fees ' + result.data.feeBps + 'bps - slippage ' + result.data.slippageBps + 'bps'}
                right={<Badge tone={result.data.full.metrics.netReturnPct >= 0 ? 'pos' : 'neg'}>{fmtPct(result.data.full.metrics.netReturnPct)}</Badge>}
                density="tight"
              >
                <div className="grid grid-cols-2 gap-2 md:grid-cols-4 lg:grid-cols-6">
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Net Return</div>
                    <div className={cn('cf-num text-sm font-semibold', result.data.full.metrics.netReturnPct >= 0 ? 'text-pos' : 'text-neg')}>
                      {fmtPct(result.data.full.metrics.netReturnPct)}
                    </div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Max Drawdown</div>
                    <div className="cf-num text-sm text-neg">{result.data.full.metrics.maxDrawdownPct.toFixed(2)}%</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Sharpe</div>
                    <div className="cf-num text-sm text-t0">{result.data.full.metrics.sharpeRatio.toFixed(2)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Sortino</div>
                    <div className="cf-num text-sm text-t0">{result.data.full.metrics.sortinoRatio.toFixed(2)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Profit Factor</div>
                    <div className="cf-num text-sm text-t0">{result.data.full.metrics.profitFactor.toFixed(2)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Win Rate</div>
                    <div className="cf-num text-sm text-t0">{result.data.full.metrics.winRatePct.toFixed(1)}%</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Trades</div>
                    <div className="cf-num text-sm text-t0">{result.data.full.metrics.totalTrades} ({result.data.full.metrics.winningTrades}W/{result.data.full.metrics.losingTrades}L)</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Avg Trade</div>
                    <div className={cn('cf-num text-sm', result.data.full.metrics.avgTradePct >= 0 ? 'text-pos' : 'text-neg')}>
                      {fmtPct(result.data.full.metrics.avgTradePct)}
                    </div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Fees paid</div>
                    <div className="cf-num text-sm text-t1">{fmtPrice(result.data.full.metrics.totalFees, 2)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Exposure</div>
                    <div className="cf-num text-sm text-t1">{result.data.full.metrics.exposurePct.toFixed(1)}%</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Freq / 100 bars</div>
                    <div className="cf-num text-sm text-t1">{result.data.full.metrics.tradeFrequencyPer100Bars.toFixed(1)}</div>
                  </div>
                  <div className="border border-line bg-bg1 p-2">
                    <div className="cf-label">Final Equity</div>
                    <div className="cf-num text-sm text-t0">{fmtPrice(result.data.full.metrics.finalEquity, 0)}</div>
                  </div>
                </div>
              </Panel>

              <Panel title="Equity curve & drawdown" density="tight">
                <EquityChart points={result.data.full.equityCurve} />
              </Panel>

              <div className="grid gap-3 lg:grid-cols-2">
                <Panel title="Walk-forward validation" subtitle="In-sample 70% vs Out-of-sample 30%" density="tight">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="cf-label px-2 py-1.5 text-left">Segment</th>
                          <th className="cf-label px-2 py-1.5 text-right">Net Return</th>
                          <th className="cf-label px-2 py-1.5 text-right">Sharpe</th>
                          <th className="cf-label px-2 py-1.5 text-right">Max DD</th>
                          <th className="cf-label px-2 py-1.5 text-right">Trades</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-line/60">
                          <td className="px-2 py-1 text-t0">In-sample ({result.data.inSample.bars} bars)</td>
                          <td className={cn('px-2 py-1 cf-num text-right', result.data.inSample.metrics.netReturnPct >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(result.data.inSample.metrics.netReturnPct)}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{result.data.inSample.metrics.sharpeRatio.toFixed(2)}</td>
                          <td className="px-2 py-1 cf-num text-right text-neg">{result.data.inSample.metrics.maxDrawdownPct.toFixed(2)}%</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{result.data.inSample.metrics.totalTrades}</td>
                        </tr>
                        <tr className="border-b border-line/60">
                          <td className="px-2 py-1 text-t0">Out-of-sample ({result.data.outOfSample?.bars ?? 0} bars)</td>
                          <td className={cn('px-2 py-1 cf-num text-right', (result.data.outOfSample?.metrics.netReturnPct ?? 0) >= 0 ? 'text-pos' : 'text-neg')}>
                            {result.data.outOfSample ? fmtPct(result.data.outOfSample.metrics.netReturnPct) : 'n/a'}
                          </td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{result.data.outOfSample ? result.data.outOfSample.metrics.sharpeRatio.toFixed(2) : 'n/a'}</td>
                          <td className="px-2 py-1 cf-num text-right text-neg">{result.data.outOfSample ? result.data.outOfSample.metrics.maxDrawdownPct.toFixed(2) + '%' : 'n/a'}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{result.data.outOfSample ? result.data.outOfSample.metrics.totalTrades : 'n/a'}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </Panel>

                <Panel title="Promotion workflow" subtitle="Hard gates before paper/live consideration" density="tight">
                  <ul className="space-y-1.5">
                    {result.data.promotion.gates.map((g) => (
                      <li key={g.id} className="flex items-center justify-between gap-2 border border-line bg-bg1 px-2 py-1 text-xs">
                        <span className="flex items-center gap-2">
                          <Badge tone={g.pass ? 'pos' : 'neg'}>{g.pass ? 'PASS' : 'FAIL'}</Badge>
                          <span className="text-t1">{g.label}</span>
                        </span>
                        <span className="cf-num text-2xs text-t2">{g.detail}</span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={!result.data.promotion.eligibleForPaper}
                    onClick={() => setPaperNotice('Strategy meets backtest/walk-forward gates locally. Live/paper deployment requires Phase 5 backend risk engine approval and execution authorisation.')}
                    className="cf-focus mt-2 w-full border border-line px-2 py-1.5 text-2xs font-semibold uppercase tracking-wider disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {result.data.promotion.eligibleForPaper ? 'MARK AS PAPER CANDIDATE' : 'GATES NOT MET'}
                  </button>
                  {paperNotice ? <div className="mt-1.5 text-2xs text-accent">{paperNotice}</div> : null}
                </Panel>
              </div>

              {result.data.optimization ? (
                <Panel title="Parameter optimisation (in-sample scan)" subtitle="Top results ranked by Sharpe; OOS evaluation of best params" density="tight">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="cf-label px-2 py-1.5 text-left">Params</th>
                          <th className="cf-label px-2 py-1.5 text-right">IS Return</th>
                          <th className="cf-label px-2 py-1.5 text-right">IS Sharpe</th>
                          <th className="cf-label px-2 py-1.5 text-right">IS Max DD</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.data.optimization.tested.map((t, i) => (
                          <tr key={i} className="border-b border-line/60">
                            <td className="px-2 py-1 cf-num text-t1">{Object.entries(t.params).filter(([k]) => k.includes('Period')).map(([k, v]) => k + '=' + v).join(', ') || 'default'}</td>
                            <td className={cn('px-2 py-1 cf-num text-right', t.isNetReturnPct >= 0 ? 'text-pos' : 'text-neg')}>{t.isNetReturnPct.toFixed(2)}%</td>
                            <td className="px-2 py-1 cf-num text-right text-t0">{t.isSharpe.toFixed(2)}</td>
                            <td className="px-2 py-1 cf-num text-right text-neg">{t.isMaxDdPct.toFixed(2)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {result.data.optimization.bestOosMetrics ? (
                    <p className="mt-2 text-2xs text-t1">
                      Best in-sample params OOS result: net return {fmtPct(result.data.optimization.bestOosMetrics.netReturnPct)} / Sharpe {result.data.optimization.bestOosMetrics.sharpeRatio.toFixed(2)} / Max DD {result.data.optimization.bestOosMetrics.maxDrawdownPct.toFixed(2)}%.
                      Overfitting check: compare OOS against IS before promotion.
                    </p>
                  ) : null}
                </Panel>
              ) : null}

              <Panel title="Recent trades" subtitle="Last 40 closed trades from backtest" density="tight">
                {result.data.full.trades.length === 0 ? (
                  <div className="text-xs text-t2">No trades triggered for these parameters.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-line">
                          <th className="cf-label px-2 py-1.5 text-left">Side</th>
                          <th className="cf-label px-2 py-1.5 text-right">Entry</th>
                          <th className="cf-label px-2 py-1.5 text-right">Exit</th>
                          <th className="cf-label px-2 py-1.5 text-right">PnL</th>
                          <th className="cf-label px-2 py-1.5 text-right">PnL%</th>
                          <th className="cf-label px-2 py-1.5 text-left">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.data.full.trades.map((t, i) => (
                          <tr key={i} className="border-b border-line/60">
                            <td className="px-2 py-1">
                              <Badge tone={t.side === 'long' ? 'pos' : 'neg'}>{t.side}</Badge>
                            </td>
                            <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(t.entryPrice, digits)}</td>
                            <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(t.exitPrice, digits)}</td>
                            <td className={cn('px-2 py-1 cf-num text-right', t.pnl >= 0 ? 'text-pos' : 'text-neg')}>{fmtPrice(t.pnl, 2)}</td>
                            <td className={cn('px-2 py-1 cf-num text-right', t.pnlPct >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(t.pnlPct)}</td>
                            <td className="px-2 py-1 text-2xs text-t2">{t.exitReason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            </>
          )}
        </div>

        {/* Right: library */}
        <Panel title="Strategy library" subtitle="Versioned local drafts" density="tight">
          <div className="mb-2 border border-line bg-bg1 p-2">
            <div className="cf-label mb-1">Deployment settings (applies to DEPLOY)</div>
            <div className="grid grid-cols-4 gap-2">
              <div>
                <label className="cf-label text-2xs">Size USD</label>
                <input
                  type="number"
                  value={deploySize}
                  onChange={(e) => setDeploySize(Number(e.target.value))}
                  className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-1.5 py-0.5 cf-num text-xs text-t0"
                />
              </div>
              <div>
                <label className="cf-label text-2xs">Stop %</label>
                <input
                  type="number"
                  value={deployStopPct}
                  onChange={(e) => setDeployStopPct(Number(e.target.value))}
                  className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-1.5 py-0.5 cf-num text-xs text-t0"
                />
              </div>
              <div>
                <label className="cf-label text-2xs">Take %</label>
                <input
                  type="number"
                  value={deployTakePct}
                  onChange={(e) => setDeployTakePct(Number(e.target.value))}
                  className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-1.5 py-0.5 cf-num text-xs text-t0"
                />
              </div>
              <div>
                <label className="cf-label text-2xs">Trail %</label>
                <input
                  type="number"
                  value={deployTrailPct}
                  onChange={(e) => setDeployTrailPct(Number(e.target.value))}
                  className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-1.5 py-0.5 cf-num text-xs text-t0"
                />
              </div>
            </div>
            <div className="mt-1 text-2xs text-t2">
              Stop-loss / trailing-stop exit and auto-pause. Take-profit exits and allows re-entry. Trail % = 0 disables trailing.
            </div>
          </div>
          <ul className="space-y-1.5">
            {library.map((s) => {
              const active = s.id === selectedId;
              return (
                <li key={s.id}>
                  <div className={cn('border border-line bg-bg1 p-2', active ? 'border-accent' : '')}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-t0">{s.name}</div>
                        <div className="text-2xs text-t2">{s.symbol} - {s.tf} - {STRATEGY_LABELS[s.strategyType]} - {s.version}</div>
                      </div>
                      <Badge tone={s.status === 'PAPER_CANDIDATE' ? 'pos' : s.status === 'BACKTESTED' ? 'accent' : 'muted'}>{s.status}</Badge>
                    </div>
                    {s.lastNetReturn != null ? (
                      <div className="mt-1 flex items-center gap-2 text-2xs">
                        <span className={cn('cf-num', s.lastNetReturn >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(s.lastNetReturn)}</span>
                        <span className="cf-num text-t2">Sharpe {s.lastSharpe?.toFixed(2)}</span>
                      </div>
                    ) : null}
                    <div className="mt-1.5 flex gap-1">
                      <button
                        type="button"
                        onClick={() => loadStrategy(s)}
                        className="cf-focus border border-line px-1.5 py-0.5 text-2xs text-t1 hover:text-t0"
                      >
                        LOAD
                      </button>
                      <button
                        type="button"
                        onClick={() => deployStrategy(s)}
                        className="cf-focus border border-accent/60 bg-accent/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20"
                      >
                        DEPLOY
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-2xs text-t2">
            Drafts are stored in browser localStorage for this phase. Backtest results are computed live server-side from real adapter candles.
          </p>
        </Panel>
      </div>

      {deployFeedback ? (
        <div className={cn('border px-3 py-2 text-xs', deployFeedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
          {deployFeedback.message}
        </div>
      ) : null}

      <DeployedPanel />
    </div>
  );
}

function bumpVersion(v: string): string {
  const m = v.match(/v(\d+)/);
  const n = m ? Number(m[1]) + 1 : 2;
  return 'v' + n;
}