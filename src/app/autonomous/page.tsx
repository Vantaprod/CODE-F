'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { Dropdown } from '@/components/ui/Dropdown';
import { cn, fmtPrice, fmtTime } from '@/lib/format';
import { availableTimeframes } from '@/lib/instruments';

type Candle = { t?: any; time?: any; o: number; h: number; l: number; c: number };
type Annotation = {
  id: string; kind: string; label: string; price1: number; price2?: number;
  color?: string; confidence?: number;
};
type Proposal = {
  side: string; decision: string; entry: number | null; stopLoss: number | null;
  takeProfit: number | null; riskReward: number | null; confidence: number;
  reasoning: string[];
};
type Analysis = {
  symbol: string; tf: string; strategy: string; asOf: string; lastPrice: number;
  trend: string; marketStructure: string;
  indicators: Record<string, number | null>;
  support: number[]; resistance: number[];
  annotations: Annotation[]; proposal: Proposal; summary: string;
};
type Activity = { id: string; at: string; type: string; symbol: string | null; message: string; outcome: string | null };
type Run = { id: string; symbol: string; tf: string; decision: string; confidence: number; summary: string; created_at: string };
type Deployment = {
  id: string; symbol: string; tf: string;
  name?: string; library_id?: string; strategy?: string; strategy_type?: string;
  status?: string;
  size_usd?: number;
  eval_count?: number;
  signal_count?: number;
  order_count?: number;
  rejection_count?: number;
  last_signal?: string;
  last_eval_summary?: string;
  stop_loss_pct?: number;
  take_profit_pct?: number;
};
type Position = { symbol: string; qty: number; avgPrice?: number; avg_price?: number; side?: string };

const SYMBOLS = ['BTCUSD', 'ETHUSD', 'SOLUSD', 'SPX', 'NDX', 'EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'XAGUSD', 'USOIL', 'VIX'];

async function fetchCandles(symbol: string, tf: string, limit = 120): Promise<Candle[]> {
  try {
    const r = await fetch('/api/candles?symbol=' + encodeURIComponent(symbol) + '&tf=' + encodeURIComponent(tf) + '&limit=' + limit, { cache: 'no-store' });
    const b = await r.json();
    const c = b?.data?.candles ?? b?.candles ?? b?.data ?? [];
    return Array.isArray(c) ? c : [];
  } catch { return []; }
}

function MiniChart({ candles, annotations }: { candles: Candle[]; annotations: Annotation[] }) {
  const W = 800, H = 340, PAD = 32;
  const data = candles.slice(-100);
  if (data.length < 2) return <div className="flex h-64 items-center justify-center text-xs text-t2">No candles</div>;

  const highs = data.map((c) => c.h);
  const lows = data.map((c) => c.l);
  const annotationPrices = annotations.flatMap((a) => [a.price1, a.price2 ?? a.price1]).filter((n) => typeof n === 'number' && Number.isFinite(n)) as number[];
  const max = Math.max(...highs, ...annotationPrices);
  const min = Math.min(...lows, ...annotationPrices);
  const span = max - min || 1;
  const y = (p: number) => H - PAD - ((p - min) / span) * (H - PAD * 2);
  const cw = (W - PAD * 2) / data.length;
  const bodyW = Math.max(2, cw * 0.7);

  const tOf = (c: Candle, i: number) => (c as any).t ?? (c as any).time ?? i;

  return (
    <svg viewBox={'0 0 ' + W + ' ' + H} className="w-full">
      <line x1={PAD} y1={y(max)} x2={W - PAD} y2={y(max)} stroke="#1e335c" strokeWidth="1" />
      <line x1={PAD} y1={y(min)} x2={W - PAD} y2={y(min)} stroke="#1e335c" strokeWidth="1" />
      <text x={PAD + 2} y={y(max) - 4} fontSize="10" fill="#94a3b8">{fmtPrice(max)}</text>
      <text x={PAD + 2} y={y(min) + 12} fontSize="10" fill="#94a3b8">{fmtPrice(min)}</text>

      {annotations.map((a) => {
        const yy = y(a.price1);
        const yy2 = a.price2 != null ? y(a.price2) : yy;
        const color = a.color ?? '#38bdf8';
        if (a.price2 != null) {
          const top = Math.min(yy, yy2);
          const height = Math.abs(yy2 - yy);
          return (
            <g key={a.id}>
              <rect x={PAD} y={top} width={W - PAD * 2} height={Math.max(1, height)} fill={color} opacity="0.12" />
              <line x1={PAD} y1={top} x2={W - PAD} y2={top} stroke={color} strokeWidth="1" strokeDasharray="3 3" />
              <line x1={PAD} y1={top + height} x2={W - PAD} y2={top + height} stroke={color} strokeWidth="1" strokeDasharray="3 3" />
            </g>
          );
        }
        return (
          <g key={a.id}>
            <line x1={PAD} y1={yy} x2={W - PAD} y2={yy} stroke={color} strokeWidth="1" strokeDasharray="4 2" />
            <text x={W - PAD - 70} y={yy - 3} fontSize="10" fill={color}>{a.label}</text>
          </g>
        );
      })}

      {data.map((c, i) => {
        const x = PAD + i * cw + cw / 2;
        const open = y(c.o), close = y(c.c), high = y(c.h), low = y(c.l);
        const up = c.c >= c.o;
        const color = up ? '#22c55e' : '#ef4444';
        const bodyTop = Math.min(open, close);
        const bodyH = Math.max(1, Math.abs(close - open));
        return (
          <g key={tOf(c, i) + '-' + i}>
            <line x1={x} y1={high} x2={x} y2={low} stroke={color} strokeWidth="1" />
            <rect x={x - bodyW / 2} y={bodyTop} width={bodyW} height={bodyH} fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

const SYMBOL_OPTIONS = SYMBOLS.map((s) => ({ value: s, label: s }));

export default function AutonomousPage() {
  const [symbol, setSymbol] = useState('BTCUSD');
  const [tf, setTf] = useState('1h');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [mtf, setMtf] = useState<Record<string, any>>({});
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [status, setStatus] = useState<any>(null);
  const [actor, setActor] = useState<string>('local-user');
  const [role, setRole] = useState<string>('admin');
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);

  const tfs = availableTimeframes(symbol);

  useEffect(() => {
    if (!tfs.includes(tf)) {
      setTf(tfs.includes('1h') ? '1h' : tfs[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  const loadCandles = async () => {
    const c = await fetchCandles(symbol, tf, 120);
    setCandles(c);
  };

  const loadStatus = async () => {
    try {
      const [a, b] = await Promise.all([
        fetch('/api/autonomous/status', { cache: 'no-store' }).then((r) => r.json()),
        fetch('/api/strategies/deployed', { cache: 'no-store' }).then((r) => r.json()),
      ]);
      if (a?.ok) {
        setStatus(a.data);
        setActivity((a.data.activity ?? []) as Activity[]);
        setRuns((a.data.runs ?? []) as Run[]);
        if (a.data.actor) setActor(a.data.actor);
        if (a.data.role) setRole(a.data.role);
      }
      if (b?.ok) setDeployments((b.data?.deployments ?? b?.deployments ?? []) as Deployment[]);
    } catch (e) { setError(String(e)); }
  };

  useEffect(() => { loadCandles(); }, [symbol, tf]);
  useEffect(() => { loadStatus(); const t = setInterval(loadStatus, 20000); return () => clearInterval(t); }, [symbol, tf]);

  const runAnalysis = async () => {
    setRunning(true); setError(null);
    try {
      const res = await fetch('/api/analysis/chart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, tf, strategy: 'autonomous_chart_engine' }),
      });
      const body = await res.json();
      if (body.ok && body.data) {
        setAnalysis(body.data.analysis as Analysis);
        setMtf(body.data.mtf ?? {});
        await loadStatus();
      } else {
        setError(body.error || 'Analysis failed');
      }
    } catch (e) { setError(String(e)); }
    finally { setRunning(false); }
  };

  const toggleAutonomous = async (action: 'pause' | 'resume') => {
    await fetch('/api/autonomous/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    await loadStatus();
  };

  const triggerScan = async () => {
    await fetch('/api/autonomous/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'scan' }),
    });
    await loadStatus();
  };

  const enabled = status?.autonomousEnabled !== false;
  const positions = (status?.positions ?? []) as Position[];
  const account = status?.account as any;
  const equity = account?.equity ?? account?.cash ?? null;

  const activeDeployments = deployments.filter((d) => d.status === 'active');
  const totalAllocated = activeDeployments.reduce((a, d) => a + (d.size_usd ?? 0), 0);
  const totalRisk = activeDeployments.reduce((a, d) => a + ((d.size_usd ?? 0) * ((d.stop_loss_pct ?? 0) / 100)), 0);
  const equityNum = equity ?? 0;
  const allocPct = equityNum > 0 ? (totalAllocated / equityNum) * 100 : 0;
  const riskPct = equityNum > 0 ? (totalRisk / equityNum) * 100 : 0;
  const top3Alloc = activeDeployments.slice(0, 3).reduce((a, d) => a + (d.size_usd ?? 0), 0);
  const concentrationPct = totalAllocated > 0 ? (top3Alloc / totalAllocated) * 100 : 0;

  const PERM_LEVELS = [
    { level: 0, name: 'Read Only', roles: ['viewer'], desc: 'View quotes, strategies, positions, intelligence' },
    { level: 1, name: 'Trade Ops', roles: ['trader'], desc: 'Deploy, pause, undeploy strategies; submit orders' },
    { level: 2, name: 'Risk Ops', roles: ['risk_officer'], desc: 'Kill switch, mode change, risk limits' },
    { level: 3, name: 'Admin', roles: ['admin', 'local-user'], desc: 'Full access incl. user and API key management' },
  ];
  const currentLevelIdx = PERM_LEVELS.findIndex((p) => p.roles.includes(role));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <div className="cf-label text-2xs text-t2">XYROX-F - AUTONOMOUS TRADING</div>
          <h1 className="text-lg font-semibold text-t0">Autonomous Intelligence Workspace</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={enabled ? 'pos' : 'warn'}>{enabled ? 'SYSTEM ACTIVE' : 'PAUSED'}</Badge>
          <button type="button" onClick={() => toggleAutonomous(enabled ? 'pause' : 'resume')}
            className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0">
            {enabled ? 'PAUSE AUTONOMOUS' : 'RESUME AUTONOMOUS'}
          </button>
          <button type="button" onClick={triggerScan}
            className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">
            RUN SCAN
          </button>
        </div>
      </div>

      <div className="grid gap-2 md:grid-cols-4">
        <Panel density="tight" title="Capital"><div className="cf-num text-lg text-t0">{equity != null ? fmtPrice(equity) : '-'}</div></Panel>
        <Panel density="tight" title="Open positions"><div className="cf-num text-lg text-t0">{positions.length}</div></Panel>
        <Panel density="tight" title="Active strategies"><div className="cf-num text-lg text-t0">{deployments.length}</div></Panel>
        <Panel density="tight" title="Analysis runs (session)"><div className="cf-num text-lg text-t0">{runs.length}</div></Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          <Panel density="tight" title="Chart analysis">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Dropdown
                value={symbol}
                options={SYMBOL_OPTIONS}
                onChange={setSymbol}
                ariaLabel="Symbol"
                width={180}
                searchable={false}
              />
              <div className="flex flex-wrap gap-1">
                {tfs.map((t) => (
                  <button key={t} type="button" onClick={() => setTf(t)}
                    className={cn('cf-focus border px-2 py-1 text-2xs', tf === t ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2 hover:text-t0')}>
                    {t}
                  </button>
                ))}
              </div>
              <button type="button" onClick={runAnalysis} disabled={running}
                className="cf-focus ml-auto border border-accent bg-accent/10 px-3 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50">
                {running ? 'ANALYZING...' : 'RUN ANALYSIS'}
              </button>
            </div>

            {error ? <div className="mb-2 border border-neg/50 bg-neg/10 px-2 py-1 text-2xs text-neg">{error}</div> : null}

            <div className="border border-line bg-bg1">
              <MiniChart candles={candles} annotations={analysis?.annotations ?? []} />
            </div>

            {analysis ? (
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                <div className="border border-line bg-bg1 p-2">
                  <div className="cf-label text-2xs text-t2">DECISION</div>
                  <div className="mt-1 flex items-center gap-2">
                    <Badge tone={analysis.proposal.decision === 'BUY' ? 'pos' : analysis.proposal.decision === 'SELL' ? 'neg' : 'muted'}>
                      {analysis.proposal.decision}
                    </Badge>
                    <span className="cf-num text-2xs text-t2">conf {analysis.proposal.confidence}%</span>
                    <span className="cf-num text-2xs text-t2">trend: {analysis.trend}</span>
                  </div>
                  <div className="mt-1 text-2xs text-t1">{analysis.marketStructure}</div>
                  {analysis.proposal.entry != null ? (
                    <div className="mt-1 grid grid-cols-3 gap-1 text-2xs">
                      <div><span className="cf-label">Entry</span> <span className="cf-num text-t0">{fmtPrice(analysis.proposal.entry)}</span></div>
                      <div><span className="cf-label">SL</span> <span className="cf-num text-neg">{analysis.proposal.stopLoss != null ? fmtPrice(analysis.proposal.stopLoss) : '-'}</span></div>
                      <div><span className="cf-label">TP</span> <span className="cf-num text-pos">{analysis.proposal.takeProfit != null ? fmtPrice(analysis.proposal.takeProfit) : '-'}</span></div>
                    </div>
                  ) : null}
                </div>
                <div className="border border-line bg-bg1 p-2">
                  <div className="cf-label text-2xs text-t2">REASONING</div>
                  <ul className="mt-1 list-disc pl-4 text-2xs text-t1">
                    {analysis.proposal.reasoning.map((r, i) => <li key={i}>{r}</li>)}
                  </ul>
                </div>
                <div className="border border-line bg-bg1 p-2 md:col-span-2">
                  <div className="cf-label text-2xs text-t2">INDICATORS</div>
                  <div className="mt-1 grid grid-cols-2 gap-1 text-2xs md:grid-cols-4">
                    {Object.entries(analysis.indicators).map(([k, v]) => (
                      <div key={k}><span className="cf-label">{k}</span> <span className="cf-num text-t0">{v != null ? fmtPrice(v) : '-'}</span></div>
                    ))}
                  </div>
                </div>
                {Object.keys(mtf).length > 0 ? (
                  <div className="border border-line bg-bg1 p-2 md:col-span-2">
                    <div className="cf-label text-2xs text-t2">MULTI-TIMEFRAME ALIGNMENT</div>
                    <div className="mt-1 flex flex-wrap gap-2 text-2xs">
                      {Object.entries(mtf).map(([t, v]: [string, any]) => (
                        <div key={t} className="border border-line px-2 py-1">
                          <span className="cf-label">{t}</span> <span className="cf-num text-t0">{v?.trend ?? '-'}</span> <Badge tone={v?.decision === 'BUY' ? 'pos' : v?.decision === 'SELL' ? 'neg' : 'muted'}>{v?.decision ?? '-'}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </Panel>

          <Panel density="tight" title="Strategy Orchestration">
            {deployments.length === 0 ? <div className="text-xs text-t2">No deployed strategies.</div> : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead><tr className="border-b border-line">
                    <th className="cf-label px-2 py-1 text-left">Strategy</th>
                    <th className="cf-label px-2 py-1 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1 text-left">TF</th>
                    <th className="cf-label px-2 py-1 text-left">Status</th>
                    <th className="cf-label px-2 py-1 text-right">Size USD</th>
                    <th className="cf-label px-2 py-1 text-right">SL%</th>
                    <th className="cf-label px-2 py-1 text-right">TP%</th>
                    <th className="cf-label px-2 py-1 text-right">Evals</th>
                    <th className="cf-label px-2 py-1 text-right">Signals</th>
                    <th className="cf-label px-2 py-1 text-right">Orders</th>
                    <th className="cf-label px-2 py-1 text-right">Rej</th>
                    <th className="cf-label px-2 py-1 text-left">Last</th>
                  </tr></thead>
                  <tbody>
                    {deployments.map((d) => (
                      <tr key={d.id} className="border-b border-line/60">
                        <td className="px-2 py-1 text-t0">{d.name ?? d.library_id ?? d.id}</td>
                        <td className="px-2 py-1 text-t1">{d.symbol}</td>
                        <td className="px-2 py-1 text-t2">{d.tf}</td>
                        <td className="px-2 py-1"><Badge tone={d.status === 'active' ? 'pos' : d.status === 'paused' ? 'warn' : 'muted'}>{d.status ?? '-'}</Badge></td>
                        <td className="px-2 py-1 text-right cf-num text-t0">{d.size_usd ?? 0}</td>
                        <td className="px-2 py-1 text-right cf-num text-neg">{d.stop_loss_pct ?? 0}</td>
                        <td className="px-2 py-1 text-right cf-num text-pos">{d.take_profit_pct ?? 0}</td>
                        <td className="px-2 py-1 text-right cf-num text-t2">{d.eval_count ?? 0}</td>
                        <td className="px-2 py-1 text-right cf-num text-t2">{d.signal_count ?? 0}</td>
                        <td className="px-2 py-1 text-right cf-num text-t2">{d.order_count ?? 0}</td>
                        <td className="px-2 py-1 text-right cf-num text-warn">{d.rejection_count ?? 0}</td>
                        <td className="px-2 py-1 text-2xs text-t2">{d.last_signal ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel density="tight" title="Recent analysis runs">

            {runs.length === 0 ? <div className="text-xs text-t2">No analysis runs yet.</div> : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead><tr className="border-b border-line">
                    <th className="cf-label px-2 py-1 text-left">Time</th>
                    <th className="cf-label px-2 py-1 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1 text-left">TF</th>
                    <th className="cf-label px-2 py-1 text-left">Decision</th>
                    <th className="cf-label px-2 py-1 text-right">Conf</th>
                    <th className="cf-label px-2 py-1 text-left">Summary</th>
                  </tr></thead>
                  <tbody>
                    {runs.map((r) => (
                      <tr key={r.id} className="border-b border-line/60">
                        <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(r.created_at)}</td>
                        <td className="px-2 py-1 text-t0">{r.symbol}</td>
                        <td className="px-2 py-1 text-t2">{r.tf}</td>
                        <td className="px-2 py-1"><Badge tone={r.decision === 'BUY' ? 'pos' : r.decision === 'SELL' ? 'neg' : 'muted'}>{r.decision}</Badge></td>
                        <td className="px-2 py-1 text-right cf-num text-t2">{r.confidence}%</td>
                        <td className="px-2 py-1 text-2xs text-t1">{r.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-3">
          <Panel density="tight" title="Open positions">
            {positions.length === 0 ? <div className="text-xs text-t2">No open positions.</div> : (
              <div className="space-y-1">
                {positions.map((p, i) => (
                  <div key={i} className="flex items-center justify-between border-b border-line/60 py-1 text-2xs">
                    <span className="text-t0">{p.symbol}</span>
                    <span className="cf-num text-t2">{p.side ?? ''} {p.qty}</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel density="tight" title="Active strategies">
            {deployments.length === 0 ? <div className="text-xs text-t2">No deployed strategies.</div> : (
              <div className="space-y-1">
                {deployments.map((d) => (
                  <div key={d.id} className="flex items-center justify-between border-b border-line/60 py-1 text-2xs">
                    <div>
                      <span className="text-t0">{d.symbol}</span> <span className="text-t2">- {d.tf}</span>
                      {d.name ? <div className="text-2xs text-t2">{d.name}</div> : null}
                    </div>
                    <Badge tone={d.status === 'active' ? 'pos' : d.status === 'paused' ? 'warn' : 'accent'}>{d.status ?? d.strategy ?? 'active'}</Badge>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel density="tight" title="Capital Utilization">
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="cf-label">Allocated</span>
                <span className="cf-num text-t0">{fmtPrice(totalAllocated)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="cf-label">Equity</span>
                <span className="cf-num text-t2">{equityNum > 0 ? fmtPrice(equityNum) : '-'}</span>
              </div>
              <div className="relative h-3 overflow-hidden border border-line bg-bg2">
                <div className="absolute inset-y-0 left-0 bg-accent" style={{ width: Math.min(100, allocPct).toFixed(1) + '%' }} />
              </div>
              <div className="cf-num text-2xs text-t2">{allocPct.toFixed(1)}% of equity deployed ({activeDeployments.length} active)</div>
            </div>
          </Panel>

          <Panel density="tight" title="Risk Utilization">
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="cf-label">Max risk if stops hit</span>
                <span className="cf-num text-neg">{fmtPrice(totalRisk)}</span>
              </div>
              <div className="relative h-3 overflow-hidden border border-line bg-bg2">
                <div className="absolute inset-y-0 left-0 bg-neg" style={{ width: Math.min(100, riskPct).toFixed(1) + '%' }} />
              </div>
              <div className="cf-num text-2xs text-t2">{riskPct.toFixed(1)}% of equity at risk</div>
              <div className="cf-num text-2xs text-t2">Top 3 strategies: {concentrationPct.toFixed(0)}% of deployed</div>
            </div>
          </Panel>

          <Panel density="tight" title="Permissions">
            <div className="space-y-1 text-2xs">
              <div className="flex items-center justify-between text-2xs">
                <span className="cf-label">Current actor</span>
                <span className="cf-num text-t0">{actor}</span>
              </div>
              <div className="flex items-center justify-between text-2xs">
                <span className="cf-label">Current role</span>
                <Badge tone="accent">{role}</Badge>
              </div>
              <div className="mt-2 space-y-1">
                {PERM_LEVELS.map((p, i) => (
                  <div key={p.level} className={cn('flex items-start gap-2 border-l-2 pl-2 py-1', i === currentLevelIdx ? 'border-accent bg-accent/5' : 'border-line')}>
                    <div className="cf-num text-t2">L{p.level}</div>
                    <div className="flex-1">
                      <div className="text-t0">{p.name}</div>
                      <div className="text-2xs text-t2">{p.desc}</div>
                    </div>
                    {i === currentLevelIdx ? <Badge tone="accent">YOU</Badge> : null}
                  </div>
                ))}
              </div>
            </div>
          </Panel>

          <Panel density="tight" title="Activity log">

            {activity.length === 0 ? <div className="text-xs text-t2">No activity yet.</div> : (
              <div className="max-h-96 space-y-1 overflow-y-auto">
                {activity.slice(0, 40).map((a) => (
                  <div key={a.id} className="border-b border-line/60 pb-1 text-2xs">
                    <div className="flex items-center justify-between">
                      <Badge tone={a.type === 'CHART_ANALYSIS' ? 'accent' : 'muted'}>{a.type}</Badge>
                      <span className="cf-num text-t2">{fmtTime(a.at)}</span>
                    </div>
                    <div className="mt-0.5 text-t1">{a.message}</div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}