'use client';

import { useEffect, useMemo, useState } from 'react';
import { Panel, Badge, ProvenanceBadge, SectionHeader, EmptyState, Stat } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { Select } from '@/components/ui/Select';
import { INSTRUMENT_BY_SYMBOL, type InstrumentClass } from '@/lib/instruments';
import { cn, fmtPrice, fmtTime } from '@/lib/format';
import { UtilizationPanel } from '@/components/risk/UtilizationPanel';

type RiskMatrix = {
  symbols: string[];
  correlation: Record<string, Record<string, number>>;
  vol: Record<string, { vol20: number; vol60: number; atrPct: number; last: number }>;
  commonBars: Record<string, number>;
};

type QuoteResponse = {
  results: Array<{ symbol: string; ok: boolean; data?: { last: number; changePct: number }; provenance?: { kind: string; source: string } }>;
};

type RiskLimitRow = {
  id: string; name: string; category: string; value: number; unit: string;
  hard_limit: number; notes: string | null; version: number; updated_at: string;
};
type LimitHistoryRow = {
  id: number; limit_id: string; version: number; old_value: number | null;
  new_value: number; user: string; timestamp: string;
};
type LimitsResponse = { limits: RiskLimitRow[]; history: LimitHistoryRow[] };

type ScenarioPosition = { symbol: string; side: 'long' | 'short'; qty: number };

const CLASS_ORDER: InstrumentClass[] = ['crypto', 'fx', 'equity', 'commodity', 'index'];

function classOf(symbol: string): InstrumentClass | 'unknown' {
  return INSTRUMENT_BY_SYMBOL[symbol]?.cls ?? 'unknown';
}

function corrTone(v: number): string {
  if (v >= 0.7) return 'text-neg font-semibold';
  if (v <= -0.7) return 'text-neg font-semibold';
  if (v > 0.3) return 'text-warn';
  if (v < -0.3) return 'text-accent';
  return 'text-t2';
}

function useKillSwitch() {
  const [state, setState] = useState<'ARMED' | 'TRIGGERED' | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    try {
      const res = await fetch('/api/risk/kill-switch', { cache: 'no-store' });
      const body = await res.json();
      if (body.ok && body.data?.state) setState(body.data.state);
    } catch {}
  };
  useEffect(() => {
    load();
    const iv = setInterval(load, 10000);
    return () => clearInterval(iv);
  }, []);
  const act = async (action: 'trigger' | 'clear') => {
    setBusy(true);
    try {
      const res = await fetch('/api/risk/kill-switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const body = await res.json();
      if (body.ok && body.data?.state) setState(body.data.state);
    } finally { setBusy(false); }
  };
  return { state, busy, act };
}

function useRiskLimits() {
  const [data, setData] = useState<LimitsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/risk/limits', { cache: 'no-store' });
      const body = await res.json();
      if (body.ok) { setData(body.data as LimitsResponse); setError(null); }
      else setError(body.error ?? 'load failed');
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const iv = setInterval(load, 15000);
    return () => clearInterval(iv);
  }, []);

  const update = async (id: string, value: number): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch('/api/risk/limits', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, value }),
      });
      const body = await res.json();
      if (body.ok) { await load(); return { ok: true }; }
      return { ok: false, error: body.error };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  };

  return { data, loading, error, update, reload: load };
}

export default function RiskPage() {
  const matrix = useLive<RiskMatrix>('/api/risk/matrix', 30000);
  const limitsHook = useRiskLimits();
  const killSwitch = useKillSwitch();

  // Position sizing calculator
  const [cap, setCap] = useState(100000);
  const [riskPct, setRiskPct] = useState(1);
  const [stopPct, setStopPct] = useState(2);
  const [sizeSymbol, setSizeSymbol] = useState('BTCUSD');
  const sizeQuote = useLive<QuoteResponse>(`/api/quotes?symbols=${sizeSymbol}`, 10000);
  const sizePrice = sizeQuote.data?.results?.[0]?.data?.last ?? 0;

  const sizeCalc = useMemo(() => {
    const riskAmount = cap * (riskPct / 100);
    const notional = stopPct > 0 ? riskAmount / (stopPct / 100) : 0;
    const qty = sizePrice > 0 ? notional / sizePrice : 0;
    return { riskAmount, notional, qty };
  }, [cap, riskPct, stopPct, sizePrice]);

  // Scenario exposure
  const [positions, setPositions] = useState<ScenarioPosition[]>([]);
  const [draftSymbol, setDraftSymbol] = useState('BTCUSD');
  const [draftSide, setDraftSide] = useState<'long' | 'short'>('long');
  const [draftQty, setDraftQty] = useState('0.10');

  const symbolsInScenario = useMemo(
    () => Array.from(new Set(positions.map((p) => p.symbol))),
    [positions],
  );

  const scenarioQuotes = useLive<QuoteResponse>(
    symbolsInScenario.length > 0 ? `/api/quotes?symbols=${symbolsInScenario.join(',')}` : '/api/quotes?symbols=',
    10000,
  );

  const quoteBySymbol = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of scenarioQuotes.data?.results ?? []) {
      if (r.ok && r.data) m.set(r.symbol, r.data.last);
    }
    return m;
  }, [scenarioQuotes.data]);

  const scenarioAnalysis = useMemo(() => {
    const rows = positions.map((p) => {
      const price = quoteBySymbol.get(p.symbol) ?? 0;
      const notional = p.qty * price;
      const sign = p.side === 'long' ? 1 : -1;
      return { ...p, price, notional, signedNotional: sign * notional };
    });
    const totalNotional = rows.reduce((s, r) => s + Math.abs(r.signedNotional), 0);
    const netExposure = rows.reduce((s, r) => s + r.signedNotional, 0);
    const byClass: Record<string, number> = {};
    for (const r of rows) {
      const cls = classOf(r.symbol);
      byClass[cls] = (byClass[cls] ?? 0) + Math.abs(r.signedNotional);
    }
    let portVar = 0;
    for (const a of rows) {
      const va = (matrix.data?.vol[a.symbol]?.vol20 ?? 0) / 100;
      const wa = a.signedNotional;
      if (wa === 0) continue;
      portVar += (wa * va) * (wa * va);
      for (const b of rows) {
        if (a === b) continue;
        const vb = (matrix.data?.vol[b.symbol]?.vol20 ?? 0) / 100;
        const wb = b.signedNotional;
        const rho = matrix.data?.correlation?.[a.symbol]?.[b.symbol] ?? 0;
        portVar += (wa * va) * (wb * vb) * rho;
      }
    }
    const portVol = Math.sqrt(Math.max(0, portVar));
    const var95 = portVol * 1.645;
    return { rows, totalNotional, netExposure, byClass, portVol, var95 };
  }, [positions, quoteBySymbol, matrix.data]);

  const addPosition = () => {
    const qty = parseFloat(draftQty);
    if (!Number.isFinite(qty) || qty <= 0) return;
    setPositions((prev) => [...prev, { symbol: draftSymbol, side: draftSide, qty }]);
    setDraftQty('0.10');
  };

  const removePosition = (idx: number) => setPositions((prev) => prev.filter((_, i) => i !== idx));

  const limits = limitsHook.data?.limits ?? [];
  const history = limitsHook.data?.history ?? [];
  const latestVersion = history.length > 0 ? Math.max(...history.map((h) => h.version)) : 1;

  return (
    <div className="space-y-3">
      <UtilizationPanel />
      
      <SectionHeader
        title="Risk Management"
        description="Independent risk view. The risk engine evaluates every paper order server-side. Live broker enforcement uses the same engine when deployed. Market-derived risk metrics are live; account-level risk reads from the paper account. Limits below are loaded from SQLite."
        right={<Badge tone="accent">RISK ENGINE ACTIVE (PAPER)</Badge>}
      />

      <div className="border border-accent/40 bg-accent/5 px-3 py-2 text-xs text-accent">
        <div className="font-semibold">RISK ENGINE ACTIVE FOR PAPER TRADING</div>
        <div className="mt-0.5 text-t1">
          Every paper order submitted from the Trading Terminal is evaluated server-side against the persisted limits below. Rejections are recorded in the audit log.
          No live broker exists yet — when one is deployed, the same risk engine will gate live orders, and no AI model or strategy will be able to override a hard rejection.
          Limits on this page are loaded from SQLite; edits increment a version and log to the audit trail.
        </div>
      </div>

      <Panel
        title="Kill switch"
        subtitle="Server-enforced — when TRIGGERED, every order is rejected before any other risk check"
        right={
          killSwitch.state === 'TRIGGERED'
            ? <Badge tone="neg">TRIGGERED</Badge>
            : killSwitch.state === 'ARMED'
              ? <Badge tone="pos">ARMED</Badge>
              : <Badge tone="muted">…</Badge>
        }
        density="tight"
      >
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="text-t1">
            Current state:{' '}
            <span className={'cf-num font-semibold ' + (killSwitch.state === 'TRIGGERED' ? 'text-neg' : 'text-pos')}>
              {killSwitch.state ?? 'loading…'}
            </span>
          </span>
          {killSwitch.state === 'ARMED' ? (
            <button
              type="button"
              disabled={killSwitch.busy}
              onClick={() => killSwitch.act('trigger')}
              className="cf-focus border border-neg/60 bg-neg/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-neg hover:bg-neg/20 disabled:opacity-50"
            >
              {killSwitch.busy ? '…' : 'TRIGGER KILL SWITCH'}
            </button>
          ) : killSwitch.state === 'TRIGGERED' ? (
            <button
              type="button"
              disabled={killSwitch.busy}
              onClick={() => killSwitch.act('clear')}
              className="cf-focus border border-pos/60 bg-pos/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-pos hover:bg-pos/20 disabled:opacity-50"
            >
              {killSwitch.busy ? '…' : 'CLEAR KILL SWITCH'}
            </button>
          ) : null}
        </div>
        <p className="mt-2 text-2xs text-t2">
          Triggering the kill switch blocks all new orders immediately. It does not cancel OPEN orders
          (use the Execution page to cancel individual OPEN orders) and does not liquidate positions.
          Every trigger and clear is recorded in the audit log.
        </p>
      </Panel>

      <Panel
        title="Live market risk"
        subtitle="Pairwise timestamp-aligned correlation over common hourly buckets; volatility annualized from hourly returns"
        right={matrix.provenance ? <ProvenanceBadge p={matrix.provenance} showSource /> : null}
        density="tight"
      >
        {matrix.loading && !matrix.data ? (
          <div className="py-6 text-center text-xs text-t2">Fetching live risk matrix...</div>
        ) : matrix.error || !matrix.data ? (
          <EmptyState title="Risk matrix unavailable" message={matrix.error ?? 'No data'} />
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line">
                    <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1.5 text-right">Last</th>
                    <th className="cf-label px-2 py-1.5 text-right">Vol20 (ann.)</th>
                    <th className="cf-label px-2 py-1.5 text-right">Vol60 (ann.)</th>
                    <th className="cf-label px-2 py-1.5 text-right">ATR%</th>
                  </tr>
                </thead>
                <tbody>
                  {matrix.data.symbols.map((s) => {
                    const v = matrix.data!.vol[s];
                    return (
                      <tr key={s} className="border-b border-line/60">
                        <td className="px-2 py-1 font-semibold text-t0">{s}</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(v.last, v.last > 500 ? 2 : 4)}</td>
                        <td className="px-2 py-1 cf-num text-right text-t0">{v.vol20.toFixed(1)}%</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{v.vol60.toFixed(1)}%</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{v.atrPct.toFixed(2)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div>
              <div className="cf-label mb-1">Correlation matrix</div>
              <div className="overflow-x-auto">
                <table className="border-collapse text-2xs">
                  <thead>
                    <tr>
                      <th className="cf-label px-1.5 py-1 text-left">Asset</th>
                      {matrix.data.symbols.map((s) => (
                        <th key={s} className="cf-label px-1.5 py-1 text-center">{s}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.data.symbols.map((a) => (
                      <tr key={a}>
                        <td className="cf-label px-1.5 py-1 text-left text-t0">{a}</td>
                        {matrix.data!.symbols.map((b) => {
                          const v = matrix.data!.correlation[a]?.[b] ?? 0;
                          return (
                            <td key={b} className={cn('px-1.5 py-1 text-center cf-num', corrTone(v))}>
                              {v.toFixed(2)}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </Panel>

      <Panel title="Position sizing calculator" subtitle="Real math, user inputs; live price from adapter" density="tight">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="cf-label">Account capital (USD)</label>
            <input
              type="number"
              value={cap}
              onChange={(e) => setCap(Number(e.target.value) || 0)}
              className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
            />
          </div>
          <div>
            <label className="cf-label">Risk % of capital</label>
            <input
              type="number"
              step="0.1"
              value={riskPct}
              onChange={(e) => setRiskPct(Number(e.target.value) || 0)}
              className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
            />
          </div>
          <div>
            <label className="cf-label">Stop distance %</label>
            <input
              type="number"
              step="0.1"
              value={stopPct}
              onChange={(e) => setStopPct(Number(e.target.value) || 0)}
              className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0"
            />
          </div>
          <div>
            <label className="cf-label">Symbol</label>
            <Select
              value={sizeSymbol}
              onChange={setSizeSymbol}
              options={Object.keys(INSTRUMENT_BY_SYMBOL).map((s) => ({ value: s, label: s }))}
              size="sm"
              className="mt-1 w-full"
              ariaLabel="Sizing symbol"
            />
          </div>
          <div>
            <div className="cf-label">Live entry price</div>
            <div className="cf-num mt-1 border border-line bg-bg1 px-2 py-1 text-xs text-t0">
              {sizePrice > 0 ? fmtPrice(sizePrice, sizeSymbol.startsWith('BTC') ? 1 : 4) : '—'}
            </div>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <Stat label="Risk amount" value={fmtPrice(sizeCalc.riskAmount, 2)} unit="USD" hint="Capital × risk %" />
          <Stat label="Position notional" value={fmtPrice(sizeCalc.notional, 2)} unit="USD" hint="Risk / stop distance" />
          <Stat label="Quantity" value={sizeCalc.qty.toFixed(sizeSymbol.startsWith('BTC') ? 4 : 6)} hint="Notional / live price" />
        </div>
        <p className="mt-2 text-2xs text-t2">
          Calculation assumes the stop is executed at the specified distance without slippage. Live price is read from the adapter; the resulting quantity is a planning input, not an order.
        </p>
      </Panel>

      <Panel title="Scenario exposure & VaR" subtitle="User-supplied positions valued against live quotes; risk math uses live correlation & volatility" density="tight">
        <div className="mb-2 flex flex-wrap items-end gap-2">
          <div>
            <label className="cf-label">Symbol</label>
            <Select
              value={draftSymbol}
              onChange={setDraftSymbol}
              options={Object.keys(INSTRUMENT_BY_SYMBOL).map((s) => ({ value: s, label: s }))}
              size="sm"
              className="mt-1 min-w-[110px]"
              ariaLabel="Draft symbol"
            />
          </div>
          <div>
            <label className="cf-label">Side</label>
            <Select
              value={draftSide}
              onChange={(v) => setDraftSide(v as 'long' | 'short')}
              options={[{ value: 'long', label: 'LONG' }, { value: 'short', label: 'SHORT' }]}
              size="sm"
              className="mt-1 min-w-[90px]"
              ariaLabel="Draft side"
            />
          </div>
          <div>
            <label className="cf-label">Quantity</label>
            <input type="number" step="any" value={draftQty} onChange={(e) => setDraftQty(e.target.value)}
              className="cf-focus mt-1 w-24 border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0" />
          </div>
          <button type="button" onClick={addPosition}
            className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">
            ADD
          </button>
        </div>

        {positions.length === 0 ? (
          <EmptyState title="No scenario positions" message="Add positions to compute scenario exposure, concentration, correlation-weighted volatility and 1-day historical VaR." />
        ) : (
          <div className="space-y-3">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line">
                    <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1.5 text-left">Side</th>
                    <th className="cf-label px-2 py-1.5 text-right">Qty</th>
                    <th className="cf-label px-2 py-1.5 text-right">Live Price</th>
                    <th className="cf-label px-2 py-1.5 text-right">Notional</th>
                    <th className="cf-label px-2 py-1.5 text-right">Weight</th>
                    <th className="cf-label px-2 py-1.5 text-right"></th>
                  </tr>
                </thead>
                <tbody>
                  {scenarioAnalysis.rows.map((r, i) => (
                    <tr key={i} className="border-b border-line/60">
                      <td className="px-2 py-1 font-semibold text-t0">{r.symbol}</td>
                      <td className="px-2 py-1"><Badge tone={r.side === 'long' ? 'pos' : 'neg'}>{r.side}</Badge></td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{r.qty}</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{r.price > 0 ? fmtPrice(r.price, 2) : '—'}</td>
                      <td className="px-2 py-1 cf-num text-right text-t0">{fmtPrice(Math.abs(r.signedNotional), 2)}</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">
                        {scenarioAnalysis.totalNotional > 0 ? ((Math.abs(r.signedNotional) / scenarioAnalysis.totalNotional) * 100).toFixed(1) + '%' : '—'}
                      </td>
                      <td className="px-2 py-1 text-right">
                        <button type="button" onClick={() => removePosition(i)}
                          className="cf-focus border border-line px-1.5 py-0.5 text-2xs text-t1 hover:text-neg">
                          REMOVE
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="Total notional" value={fmtPrice(scenarioAnalysis.totalNotional, 2)} unit="USD" />
              <Stat label="Net exposure" value={fmtPrice(scenarioAnalysis.netExposure, 2)} unit="USD" />
              <Stat label="Portfolio 1-day vol" value={fmtPrice(scenarioAnalysis.portVol, 2)} unit="USD" hint="Correlation-weighted" />
              <Stat label="1-day VaR (95%)" value={fmtPrice(scenarioAnalysis.var95, 2)} unit="USD" tone="warn" />
            </div>
          </div>
        )}
      </Panel>

      <Panel
        title="Risk limits"
        subtitle={`Server-backed · version ${latestVersion} · ${history.length} change(s) recorded`}
        right={<Badge tone="accent">ENFORCED ON PAPER ORDERS</Badge>}
        density="tight"
      >
        {limitsHook.loading && limits.length === 0 ? (
          <div className="py-4 text-center text-xs text-t2">Loading limits from server...</div>
        ) : limitsHook.error && limits.length === 0 ? (
          <EmptyState title="Limits unavailable" message={limitsHook.error} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Limit</th>
                  <th className="cf-label px-2 py-1.5 text-left">Category</th>
                  <th className="cf-label px-2 py-1.5 text-right">Value</th>
                  <th className="cf-label px-2 py-1.5 text-left">Unit</th>
                  <th className="cf-label px-2 py-1.5 text-left">Hard?</th>
                  <th className="cf-label px-2 py-1.5 text-right">Version</th>
                  <th className="cf-label px-2 py-1.5 text-left">Notes</th>
                </tr>
              </thead>
              <tbody>
                {limits.map((l) => (
                  <tr key={l.id} className="border-b border-line/60">
                    <td className="px-2 py-1 text-t0">{l.name}</td>
                    <td className="px-2 py-1 text-2xs uppercase text-t2">{l.category}</td>
                    <td className="px-2 py-1 text-right">
                      <input
                        type="number"
                        step="any"
                        defaultValue={l.value}
                        onBlur={async (e) => {
                          const v = Number(e.target.value);
                          if (Number.isFinite(v) && v !== l.value) {
                            const res = await limitsHook.update(l.id, v);
                            if (!res.ok) console.error('limit update rejected:', res.error);
                          }
                        }}
                        className="cf-focus w-24 border border-line bg-bg2 px-1.5 py-0.5 cf-num text-right text-xs text-t0"
                      />
                    </td>
                    <td className="px-2 py-1 text-2xs text-t2">{l.unit}</td>
                    <td className="px-2 py-1"><Badge tone={l.hard_limit ? 'neg' : 'muted'}>{l.hard_limit ? 'HARD' : 'SOFT'}</Badge></td>
                    <td className="px-2 py-1 cf-num text-right text-t2">v{l.version}</td>
                    <td className="px-2 py-1 text-2xs text-t2">{l.notes ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {history.length > 0 ? (
          <div className="mt-3">
            <div className="cf-label mb-1">Audit trail ({history.length} changes)</div>
            <div className="max-h-40 overflow-auto border border-line">
              <table className="w-full border-collapse text-2xs">
                <thead>
                  <tr className="border-b border-line bg-bg1">
                    <th className="cf-label px-2 py-1 text-left">Version</th>
                    <th className="cf-label px-2 py-1 text-left">Time</th>
                    <th className="cf-label px-2 py-1 text-left">Limit</th>
                    <th className="cf-label px-2 py-1 text-right">Old</th>
                    <th className="cf-label px-2 py-1 text-right">New</th>
                    <th className="cf-label px-2 py-1 text-left">User</th>
                  </tr>
                </thead>
                <tbody>
                  {history.slice(0, 50).map((h) => (
                    <tr key={h.id} className="border-b border-line/60">
                      <td className="px-2 py-1 cf-num text-t1">v{h.version}</td>
                      <td className="px-2 py-1 cf-num text-t2">{fmtTime(h.timestamp)}</td>
                      <td className="px-2 py-1 cf-num text-t1">{h.limit_id}</td>
                      <td className="px-2 py-1 cf-num text-right text-t2">{h.old_value != null ? h.old_value : '—'}</td>
                      <td className="px-2 py-1 cf-num text-right text-t0">{h.new_value}</td>
                      <td className="px-2 py-1 text-t2">{h.user}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}

        <div className="mt-3 text-2xs text-t2">
          Values are persisted in SQLite. Edits increment version and are logged to <span className="cf-num">audit_log</span>. The risk engine reads the current values on every order.
        </div>
      </Panel>
    </div>
  );
}