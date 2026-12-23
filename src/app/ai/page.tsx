'use client';

import { useMemo } from 'react';
import { Panel, Badge, ProvenanceBadge, SectionHeader, EmptyState, DataTable } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';

type Engine = {
  id: string;
  name: string;
  status: 'online' | 'degraded' | 'unavailable';
  latestAnalysis: string;
  confidence: number;
  modelVersion: string;
  evidence: string[];
  limitations: string;
};

type Snap = {
  symbol: string;
  last: number;
  changePct: number;
  rsi14: number;
  macdHist: number;
  atrPct: number;
  vol20: number;
  volRatio: number;
  zRet: number;
  zVol: number;
  trend: string;
  source: string;
  bars: number;
};

type IntelData = {
  regime: {
    overall: string;
    breadthPct: number;
    bullCount: number;
    bearCount: number;
    rangeCount: number;
    highVolCount: number;
    avgVol20: number;
    avgAtrPct: number;
    avgRsi: number;
    vixLevel: number | null;
    confidence: number;
  };
  engines: Engine[];
  snaps: Snap[];
  corrMatrix: Array<{ row: string; values: Record<string, number> }>;
  anomalies: Array<{ symbol: string; kind: string; z: number; detail: string }>;
  conflicts: Array<{ pair: string; detail: string }>;
  calibration: Array<{ symbol: string; bias: string; probUp: number; hitRatePct: number; horizon: string }>;
};

function statusTone(s: Engine['status']): 'pos' | 'warn' | 'neg' {
  if (s === 'online') return 'pos';
  if (s === 'degraded') return 'warn';
  return 'neg';
}

function trendTone(t: string): 'pos' | 'neg' | 'warn' | 'muted' {
  if (t === 'TRENDING_UP') return 'pos';
  if (t === 'TRENDING_DOWN') return 'neg';
  if (t === 'HIGH_VOLATILITY') return 'warn';
  return 'muted';
}

function corrColor(v: number): string {
  if (v > 0.5) return 'bg-pos/30 text-pos';
  if (v > 0.15) return 'bg-pos/10 text-t1';
  if (v < -0.5) return 'bg-neg/30 text-neg';
  if (v < -0.15) return 'bg-neg/10 text-t1';
  return 'bg-bg1 text-t2';
}

export default function AiIntelligencePage() {
  const live = useLive<IntelData>('/api/intelligence', 20000);

  const data = live.data;

  const anomalyColumns = useMemo(
    () => [
      { key: 'symbol', header: 'Symbol', render: (a: { symbol: string; kind: string; z: number; detail: string }) => <span className="font-semibold text-t0">{a.symbol}</span> },
      { key: 'kind', header: 'Type', render: (a: { kind: string }) => <Badge tone="warn">{a.kind}</Badge> },
      { key: 'z', header: 'Z-Score', align: 'right' as const, render: (a: { z: number }) => <span className="cf-num text-t1">{a.z.toFixed(2)}</span> },
      { key: 'detail', header: 'Detail', render: (a: { detail: string }) => <span className="text-t1">{a.detail}</span> },
    ],
    [],
  );

  return (
    <div className="space-y-3">
      <SectionHeader
        title="AI Intelligence"
        description="Specialist intelligence engines, market regime detection, cross-asset correlation, anomaly detection and probabilistic prediction calibration. All outputs computed from live market adapters; unavailable feeds are reported honestly."
        right={live.provenance ? <ProvenanceBadge p={live.provenance} showSource /> : null}
      />

      {live.loading && !data ? (
        <Panel title="Intelligence engine" density="tight">
          <div className="py-10 text-center text-xs text-t2">Computing cross-asset quant intelligence...</div>
        </Panel>
      ) : live.error || !data ? (
        <Panel title="Intelligence engine" density="tight">
          <EmptyState title="Intelligence unavailable" message={live.error ?? 'No response from /api/intelligence'} />
        </Panel>
      ) : (
        <>
          {/* Market Regime Detection */}
          <Panel
            title="Market regime detection"
            subtitle="Aggregated from live technical, volatility and breadth inputs"
            right={<Badge tone={data.regime.overall.includes('VOLATILITY') ? 'warn' : data.regime.overall.includes('UP') ? 'pos' : data.regime.overall.includes('DOWN') ? 'neg' : 'accent'}>{data.regime.overall}</Badge>}
            density="tight"
          >
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
              <div>
                <div className="cf-label">Breadth</div>
                <div className="cf-num text-sm text-t0">{data.regime.breadthPct.toFixed(0)}% bullish</div>
                <div className="text-2xs text-t2">{data.regime.bullCount} up / {data.regime.bearCount} down / {data.regime.rangeCount} range</div>
              </div>
              <div>
                <div className="cf-label">Volatility</div>
                <div className="cf-num text-sm text-t0">{data.regime.avgVol20.toFixed(1)}%</div>
                <div className="text-2xs text-t2">avg annualized vol20</div>
              </div>
              <div>
                <div className="cf-label">Avg ATR</div>
                <div className="cf-num text-sm text-t0">{data.regime.avgAtrPct.toFixed(2)}%</div>
                <div className="text-2xs text-t2">1h ATR / price</div>
              </div>
              <div>
                <div className="cf-label">Avg RSI(14)</div>
                <div className="cf-num text-sm text-t0">{data.regime.avgRsi.toFixed(1)}</div>
                <div className="text-2xs text-t2">basket mean</div>
              </div>
              <div>
                <div className="cf-label">VIX</div>
                <div className="cf-num text-sm text-t0">{data.regime.vixLevel != null ? data.regime.vixLevel.toFixed(2) : '—'}</div>
                <div className="text-2xs text-t2">delayed Yahoo</div>
              </div>
              <div>
                <div className="cf-label">High-vol assets</div>
                <div className="cf-num text-sm text-warn">{data.regime.highVolCount}</div>
                <div className="text-2xs text-t2">of {data.snaps.length}</div>
              </div>
              <div>
                <div className="cf-label">Regime confidence</div>
                <div className="cf-num text-sm text-accent">{data.regime.confidence}%</div>
                <div className="text-2xs text-t2">rule-based composite</div>
              </div>
            </div>
          </Panel>

          {/* Asset quant snapshot */}
          <Panel title="Asset quant snapshot" subtitle="Live 1h bars — RSI, MACD hist, ATR%, realized vol, trend regime" density="tight">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line">
                    <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1.5 text-right">Last</th>
                    <th className="cf-label px-2 py-1.5 text-right">1h Chg</th>
                    <th className="cf-label px-2 py-1.5 text-right">RSI14</th>
                    <th className="cf-label px-2 py-1.5 text-right">MACD Hist</th>
                    <th className="cf-label px-2 py-1.5 text-right">ATR%</th>
                    <th className="cf-label px-2 py-1.5 text-right">Vol20%</th>
                    <th className="cf-label px-2 py-1.5 text-right">Vol Ratio</th>
                    <th className="cf-label px-2 py-1.5 text-left">Regime</th>
                    <th className="cf-label px-2 py-1.5 text-left">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {data.snaps.map((s) => (
                    <tr key={s.symbol} className="border-b border-line/60 cf-row-hover">
                      <td className="px-2 py-1 font-semibold text-t0">{s.symbol}</td>
                      <td className="px-2 py-1 cf-num text-right text-t0">{fmtPrice(s.last, s.last > 500 ? 2 : 4)}</td>
                      <td className={cn('px-2 py-1 cf-num text-right', s.changePct >= 0 ? 'text-pos' : 'text-neg')}>{fmtPct(s.changePct)}</td>
                      <td className={cn('px-2 py-1 cf-num text-right', s.rsi14 > 70 ? 'text-warn' : s.rsi14 < 30 ? 'text-accent' : 'text-t1')}>{s.rsi14.toFixed(1)}</td>
                      <td className={cn('px-2 py-1 cf-num text-right', s.macdHist >= 0 ? 'text-pos' : 'text-neg')}>{s.macdHist.toFixed(4)}</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{s.atrPct.toFixed(2)}%</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{s.vol20.toFixed(1)}%</td>
                      <td className={cn('px-2 py-1 cf-num text-right', s.volRatio > 1.5 ? 'text-warn' : 'text-t1')}>{s.volRatio.toFixed(2)}</td>
                      <td className="px-2 py-1"><Badge tone={trendTone(s.trend)}>{s.trend}</Badge></td>
                      <td className="px-2 py-1 text-2xs text-t2">{s.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-2xs text-t2">
              Composite technical signal uses basket-normalized MACD histogram (% of price); per-instrument MACD hist is raw price units. Vol20 for VIX is realized volatility of the VIX index price itself. Trend regime uses SMA20/SMA50 + RSI(14); negative MACD hist while TRENDING_UP indicates short-term momentum cooling.
            </p>
          </Panel>

          {/* 12 Specialist engines */}
          <Panel title="Specialist intelligence engines" subtitle="12 engines — operational status, analysis, evidence, confidence, model version, limitations" density="tight">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {data.engines.map((e) => (
                <div key={e.id} className="flex flex-col border border-line bg-bg1 p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold text-t0">{e.name}</div>
                    <Badge tone={statusTone(e.status)}>{e.status}</Badge>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-2xs text-t2">
                    <span className="cf-num">MODEL {e.modelVersion}</span>
                    <span>·</span>
                    <span className="cf-num">CONF {e.confidence}%</span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-t1">{e.latestAnalysis}</p>
                  <div className="mt-2">
                    <div className="cf-label mb-0.5">Evidence</div>
                    <ul className="space-y-0.5 text-2xs text-t1">
                      {e.evidence.map((ev, i) => (
                        <li key={i}>· {ev}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="mt-auto border-t border-line/60 pt-1.5 text-2xs text-t2">
                    <span className="cf-label">Limitations: </span>{e.limitations}
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <div className="grid gap-3 xl:grid-cols-2">
            {/* Correlation matrix */}
            <Panel title="Cross-asset correlation matrix" subtitle="60 aligned hourly returns" density="tight">
              {data.corrMatrix.length === 0 ? (
                <EmptyState title="No correlation data" message="Insufficient aligned bars." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="border-collapse text-2xs">
                    <thead>
                      <tr>
                        <th className="cf-label px-1.5 py-1 text-left">Asset</th>
                        {data.corrMatrix.map((c) => (
                          <th key={c.row} className="cf-label px-1.5 py-1 text-center">{c.row}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.corrMatrix.map((row) => (
                        <tr key={row.row}>
                          <td className="cf-label px-1.5 py-1 text-left text-t0">{row.row}</td>
                          {data.corrMatrix.map((col) => {
                            const v = row.values[col.row] ?? 0;
                            return (
                              <td key={col.row} className={cn('px-1.5 py-1 text-center cf-num', corrColor(v))}>
                                {v.toFixed(2)}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            {/* Conflicting outputs + anomalies */}
            <div className="flex flex-col gap-3">
              <Panel title="Conflicting model outputs" subtitle="Disagreements between directional, quant and volatility models" density="tight">
                <ul className="space-y-2">
                  {data.conflicts.map((c, i) => (
                    <li key={i} className="border border-line bg-bg1 p-2 text-xs">
                      <div className="font-semibold text-t0">{c.pair}</div>
                      <div className="mt-0.5 text-t1">{c.detail}</div>
                    </li>
                  ))}
                </ul>
              </Panel>

              <Panel title="Anomaly detection" subtitle="Rolling 60-bar z-score outliers" density="tight">
                {data.anomalies.length === 0 ? (
                  <div className="py-3 text-xs text-t2">No anomalies above threshold in the current window.</div>
                ) : (
                  <DataTable
                    columns={anomalyColumns}
                    rows={data.anomalies}
                    rowKey={(a) => a.symbol + a.kind}
                  />
                )}
              </Panel>
            </div>
          </div>

          {/* Prediction calibration */}
          <Panel title="Prediction engine & calibration" subtitle="Probabilistic assessments, not guaranteed outcomes" density="tight">
            {data.calibration.length === 0 ? (
              <EmptyState title="No calibration data" message="Insufficient historical bars." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                      <th className="cf-label px-2 py-1.5 text-left">Bias</th>
                      <th className="cf-label px-2 py-1.5 text-right">P(up)</th>
                      <th className="cf-label px-2 py-1.5 text-right">Baseline hit rate</th>
                      <th className="cf-label px-2 py-1.5 text-left">Horizon</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.calibration.map((c) => (
                      <tr key={c.symbol} className="border-b border-line/60">
                        <td className="px-2 py-1 font-semibold text-t0">{c.symbol}</td>
                        <td className="px-2 py-1"><Badge tone={c.bias === 'BULLISH_BIAS' ? 'pos' : c.bias === 'BEARISH_BIAS' ? 'neg' : 'muted'}>{c.bias}</Badge></td>
                        <td className="px-2 py-1 cf-num text-right text-t0">{c.probUp.toFixed(1)}%</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{c.hitRatePct.toFixed(1)}%</td>
                        <td className="px-2 py-1 text-t1">{c.horizon}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-2xs text-t2">
              Assessments are probabilistic, derived from momentum baseline calibration over historical bars. Not financial advice, not a guaranteed forecast. Last update: {fmtTime(live.asOf)}.
            </p>
          </Panel>
        </>
      )}
    </div>
  );
}