'use client';

import { useMemo } from 'react';
import { Panel, Badge, ProvenanceBadge, SectionHeader, EmptyState } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';

type AdapterCheck = {
  id: string;
  name: string;
  kind: 'live' | 'delayed';
  symbolCount: number;
  sampleSymbol: string;
  ok: boolean;
  latencyMs: number;
  lastPrice: number | null;
  error: string | null;
  testedAt: string;
};

type QualityRow = {
  symbol: string;
  cls: string;
  bars: number;
  gaps: number;
  lastBarAgeSeconds: number;
  stale: boolean;
  source: string;
  asOf: string | null;
};

type FamilyRow = {
  cls: string;
  instrumentCount: number;
  adapter: string;
  reachable: boolean;
};

type HealthData = {
  adapters: AdapterCheck[];
  quality: QualityRow[];
  families: FamilyRow[];
  storage: { status: string; note: string };
  eventProcessing: { status: string; note: string };
};

function fmtAge(seconds: number): string {
  if (seconds < 60) return seconds + 's';
  if (seconds < 3600) return Math.floor(seconds / 60) + 'm';
  if (seconds < 86400) return (seconds / 3600).toFixed(1) + 'h';
  return (seconds / 86400).toFixed(1) + 'd';
}

export default function DataCentrePage() {
  const live = useLive<HealthData>('/api/data-centre/health', 30000);
  const d = live.data;

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Data Centre"
        description="Data infrastructure monitoring. Adapter pings and per-instrument candle quality checks execute at request time against live public APIs. Storage and event processing services are not yet deployed."
        right={live.provenance ? <ProvenanceBadge p={live.provenance} showSource /> : null}
      />

      {live.loading && !d ? (
        <Panel title="Health check" density="tight">
          <div className="py-8 text-center text-xs text-t2">Pinging adapters...</div>
        </Panel>
      ) : live.error || !d ? (
        <Panel title="Health check" density="tight">
          <EmptyState title="Health check unavailable" message={live.error ?? 'No response from /api/data-centre/health'} />
        </Panel>
      ) : (
        <>
          <Panel title="Adapter status" subtitle="Live ping per adapter at request time" density="tight">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line">
                    <th className="cf-label px-2 py-1.5 text-left">Adapter</th>
                    <th className="cf-label px-2 py-1.5 text-left">Kind</th>
                    <th className="cf-label px-2 py-1.5 text-right">Symbols</th>
                    <th className="cf-label px-2 py-1.5 text-left">Sample</th>
                    <th className="cf-label px-2 py-1.5 text-left">Status</th>
                    <th className="cf-label px-2 py-1.5 text-right">Latency</th>
                    <th className="cf-label px-2 py-1.5 text-right">Last</th>
                    <th className="cf-label px-2 py-1.5 text-left">Tested</th>
                  </tr>
                </thead>
                <tbody>
                  {d.adapters.map((a) => (
                    <tr key={a.id} className="border-b border-line/60">
                      <td className="px-2 py-1 font-semibold text-t0">{a.name}</td>
                      <td className="px-2 py-1">
                        <Badge tone={a.kind === 'live' ? 'accent' : 'warn'}>{a.kind.toUpperCase()}</Badge>
                      </td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{a.symbolCount}</td>
                      <td className="px-2 py-1 cf-num text-t1">{a.sampleSymbol}</td>
                      <td className="px-2 py-1">
                        <Badge tone={a.ok ? 'pos' : 'neg'}>{a.ok ? 'OK' : 'FAIL'}</Badge>
                      </td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{a.latencyMs} ms</td>
                      <td className="px-2 py-1 cf-num text-right text-t0">
                        {a.lastPrice != null ? fmtPrice(a.lastPrice, a.lastPrice > 500 ? 2 : 4) : '—'}
                      </td>
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(a.testedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {d.adapters.some((a) => !a.ok) ? (
              <div className="mt-2 border border-neg/40 bg-neg/10 px-2 py-1.5 text-2xs text-neg">
                One or more adapters failed their ping. Errors:{' '}
                {d.adapters.filter((a) => !a.ok).map((a) => a.id + ': ' + a.error).join('; ')}
              </div>
            ) : null}
          </Panel>

          <Panel title="Adapter families" subtitle="Five market adapter families as required by the platform specification" density="tight">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line">
                    <th className="cf-label px-2 py-1.5 text-left">Family</th>
                    <th className="cf-label px-2 py-1.5 text-left">Adapter</th>
                    <th className="cf-label px-2 py-1.5 text-right">Instruments</th>
                    <th className="cf-label px-2 py-1.5 text-left">Reachability</th>
                  </tr>
                </thead>
                <tbody>
                  {d.families.map((f) => (
                    <tr key={f.cls} className="border-b border-line/60">
                      <td className="px-2 py-1 font-semibold uppercase text-t0">{f.cls}</td>
                      <td className="px-2 py-1 text-t1">{f.adapter}</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{f.instrumentCount}</td>
                      <td className="px-2 py-1">
                        <Badge tone={f.reachable ? 'pos' : 'neg'}>{f.reachable ? 'REACHABLE' : 'UNREACHABLE'}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-2xs text-t2">
              All five families are supported by the adapter layer. Crypto is real-time from Binance; FX, equities, commodities and indices are indicative from Yahoo Finance.
            </p>
          </Panel>

          <Panel title="Historical data quality" subtitle="Sample of 9 instruments; 24 x 1h candle fetch per instrument" density="tight">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line">
                    <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1.5 text-left">Class</th>
                    <th className="cf-label px-2 py-1.5 text-right">Bars</th>
                    <th className="cf-label px-2 py-1.5 text-right">Gaps</th>
                    <th className="cf-label px-2 py-1.5 text-right">Last bar age</th>
                    <th className="cf-label px-2 py-1.5 text-left">Freshness</th>
                    <th className="cf-label px-2 py-1.5 text-left">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {d.quality.map((q) => (
                    <tr key={q.symbol} className="border-b border-line/60">
                      <td className="px-2 py-1 font-semibold text-t0">{q.symbol}</td>
                      <td className="px-2 py-1 text-2xs uppercase text-t2">{q.cls || 'unknown'}</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{q.bars}</td>
                      <td className={cn('px-2 py-1 cf-num text-right', q.gaps > 3 ? 'text-warn' : 'text-t1')}>{q.gaps}</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{fmtAge(q.lastBarAgeSeconds)}</td>
                      <td className="px-2 py-1">
                        <Badge tone={q.stale ? 'warn' : 'pos'}>{q.stale ? 'STALE' : 'FRESH'}</Badge>
                      </td>
                      <td className="px-2 py-1 text-2xs text-t2">{q.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-2xs text-t2">
              Gaps include expected session closures for non-crypto instruments (equities and commodities close overnight and on weekends). Stale threshold: last bar older than 2x timeframe (2h for 1h bars).
            </p>
          </Panel>

          <div className="grid gap-3 lg:grid-cols-2">
            <Panel title="Storage" subtitle="Persistence layer" density="tight">
              <div className="border border-line bg-bg1 p-3">
                <div className="flex items-center gap-2">
                  <Badge tone="neg">{d.storage.status.replace('_', ' ').toUpperCase()}</Badge>
                </div>
                <p className="mt-2 text-xs text-t1">{d.storage.note}</p>
              </div>
            </Panel>
            <Panel title="Event processing" subtitle="Event bus" density="tight">
              <div className="border border-line bg-bg1 p-3">
                <div className="flex items-center gap-2">
                  <Badge tone="neg">{d.eventProcessing.status.replace('_', ' ').toUpperCase()}</Badge>
                </div>
                <p className="mt-2 text-xs text-t1">{d.eventProcessing.note}</p>
              </div>
            </Panel>
          </div>

          <Panel title="Ingestion latency" subtitle="From adapter ping" density="tight">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {d.adapters.map((a) => (
                <div key={a.id} className="border border-line bg-bg1 px-2 py-1.5">
                  <div className="cf-label">{a.id}</div>
                  <div className="cf-num text-sm text-t0">{a.latencyMs} ms</div>
                  <div className="text-2xs text-t2">{a.symbolCount} symbols</div>
                </div>
              ))}
            </div>
            <p className="mt-2 text-2xs text-t2">
              Latency is the round-trip from CODE-F server to the public API for a single quote request. Not a measure of streaming ingestion (no streaming exists at this phase).
            </p>
          </Panel>
        </>
      )}
    </div>
  );
}