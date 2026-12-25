'use client';

import { useMemo, useState } from 'react';
import { WorldMap, type IntelEvent } from '@/components/intelligence/WorldMap';
import { CENTRES, REGIONS, type LonLat } from '@/lib/geo';
import { Badge, EmptyState, Panel, ProvenanceBadge, SectionHeader } from '@/components/ui/primitives';
import { simulated } from '@/lib/provenance';
import { fmtTime } from '@/lib/format';

const CATEGORY_LABEL: Record<IntelEvent['category'], string> = {
  release: 'ECONOMIC RELEASE',
  'central-bank': 'CENTRAL BANK',
  news: 'BREAKING NEWS',
  geopolitical: 'GEOPOLITICAL',
  flow: 'CAPITAL FLOW',
  supply: 'SUPPLY CHAIN',
};

const SEVERITIES: IntelEvent['severity'][] = ['low', 'medium', 'high', 'critical'];
const SEVERITY_RANK: Record<IntelEvent['severity'], number> = { critical: 4, high: 3, medium: 2, low: 1 };

function severityTone(s: IntelEvent['severity']): 'pos' | 'neg' | 'warn' | 'accent' | 'muted' {
  switch (s) {
    case 'critical': return 'neg';
    case 'high': return 'warn';
    case 'medium': return 'accent';
    default: return 'muted';
  }
}

function buildSimulatedEvents(): IntelEvent[] {
  const base: Array<Omit<IntelEvent, 'id' | 'publishedAt' | 'eventAt' | 'verification'>> = [
    {
      headline: 'Consumer price index release scheduled for the US session',
      country: 'United States',
      centreId: 'nyc',
      category: 'release',
      severity: 'high',
      source: 'SIM:statistics-agency',
      assets: ['SPX', 'USD', 'US10Y'],
      aiAnalysis: 'Probabilistic assessment: higher-than-consensus prints historically widen index dispersion. Model confidence is low because no live feed is attached.',
      historicalContext: 'Analogous releases in the last 24 months produced an average 0.8 sigma intraday index move in simulated replay.',
      marketReaction: 'Simulated reaction: index futures -0.3%, front-end yields +4bp.',
    },
    {
      headline: 'Central bank policy statement window opens',
      country: 'Euro Area',
      centreId: 'fra',
      category: 'central-bank',
      severity: 'medium',
      source: 'SIM:central-bank-wire',
      assets: ['EURUSD', 'DAX'],
      aiAnalysis: 'Rate-path uncertainty is elevated in the simulated regime model. Assessment is probabilistic, not directional.',
      historicalContext: 'Statement windows in simulated history show compressed realised volatility until the press conference.',
      marketReaction: 'Simulated reaction: EURUSD unchanged, implied vol +0.4 points.',
    },
    {
      headline: 'Regional equity exchange reports connectivity degradation',
      country: 'Japan',
      centreId: 'tok',
      category: 'supply',
      severity: 'medium',
      source: 'SIM:exchange-status',
      assets: ['NKY', 'USDJPY'],
      aiAnalysis: 'Operational event, not a price event. Impact model assigns low confidence.',
      historicalContext: 'Comparable simulated outages resolved within 40 minutes and left no persistent price imprint.',
      marketReaction: 'Simulated reaction: no material move recorded.',
    },
    {
      headline: 'Cross-border capital flow monitor flags elevated outbound activity',
      country: 'China',
      centreId: 'sha',
      category: 'flow',
      severity: 'low',
      source: 'SIM:flow-monitor',
      assets: ['CNH', 'HK50'],
      aiAnalysis: 'Flow anomaly is within the simulated two-sigma band. No escalation recommended.',
      historicalContext: 'Simulated flow anomalies of this magnitude have not preceded sustained dislocations.',
      marketReaction: 'Simulated reaction: offshore currency -0.1%.',
    },
    {
      headline: 'Geopolitical risk index ticks higher on regional shipping advisory',
      country: 'United Arab Emirates',
      centreId: 'dub',
      category: 'geopolitical',
      severity: 'high',
      source: 'SIM:risk-index',
      assets: ['BRENT', 'XAUUSD'],
      aiAnalysis: 'Energy and precious-metals sensitivity is elevated in the simulated correlation matrix. Confidence moderate.',
      historicalContext: 'Advisory-level events in simulated history produced transient energy premia of 1-2%.',
      marketReaction: 'Simulated reaction: crude +0.6%, gold +0.2%.',
    },
    {
      headline: 'Commodity export volumes revised for the quarter',
      country: 'Brazil',
      centreId: 'sao',
      category: 'release',
      severity: 'low',
      source: 'SIM:trade-statistics',
      assets: ['BRL', 'SOY'],
      aiAnalysis: 'Revision is within the simulated noise band. Impact model confidence low.',
      historicalContext: 'Simulated revisions of this size rarely move the currency beyond 0.2%.',
      marketReaction: 'Simulated reaction: currency unchanged.',
    },
    {
      headline: 'Interbank funding market reports tighter overnight conditions',
      country: 'United Kingdom',
      centreId: 'lon',
      category: 'flow',
      severity: 'medium',
      source: 'SIM:funding-monitor',
      assets: ['GBPUSD', 'GILT'],
      aiAnalysis: 'Tightening is modest in the simulated series. Assessment is probabilistic.',
      historicalContext: 'Simulated analogues resolved within three sessions.',
      marketReaction: 'Simulated reaction: front-end gilt yield +2bp.',
    },
    {
      headline: 'Critical infrastructure alert issued for a major clearing venue',
      country: 'Hong Kong SAR',
      centreId: 'hkg',
      category: 'geopolitical',
      severity: 'critical',
      source: 'SIM:infra-alert',
      assets: ['HSI', 'HKD'],
      aiAnalysis: 'Highest-severity simulated event in the current set. Model recommends operator review, not automated action.',
      historicalContext: 'Simulated critical alerts have no historical basis for automated trading; treat as a drill.',
      marketReaction: 'Simulated reaction: index -0.9%, volatility +1.8 points.',
    },
  ];

  const now = Date.now();
  return base.map((e, i) => ({
    ...e,
    id: `sim-intel-${i + 1}`,
    publishedAt: new Date(now - (i + 1) * 47 * 60_000).toISOString(),
    eventAt: new Date(now + (i - 3) * 22 * 60_000).toISOString(),
    verification: 'simulated' as const,
  }));
}

function EventDetail({ event, onBack }: { event: IntelEvent; onBack: () => void }) {
  const centre = CENTRES.find((c) => c.id === event.centreId);
  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={onBack}
        className="cf-focus border border-line px-2 py-1 text-2xs text-t1 hover:text-t0"
      >
        BACK TO QUEUE
      </button>

      <div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={severityTone(event.severity)}>{event.severity}</Badge>
          <Badge tone="accent">{CATEGORY_LABEL[event.category]}</Badge>
          <Badge tone="warn">SIMULATED</Badge>
        </div>
        <h2 className="mt-2 text-sm font-semibold leading-snug text-t0">{event.headline}</h2>
        <p className="mt-1 text-2xs text-t2">
          {event.country} - {centre?.exchange ?? 'Unknown venue'} - {centre?.name ?? ''}
        </p>
      </div>

      <dl className="grid grid-cols-[92px_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs">
        <dt className="cf-label">Source</dt>
        <dd className="text-t1">{event.source}</dd>

        <dt className="cf-label">Published</dt>
        <dd className="cf-num text-t1">{fmtTime(event.publishedAt)}</dd>

        <dt className="cf-label">Event time</dt>
        <dd className="cf-num text-t1">{fmtTime(event.eventAt)}</dd>

        <dt className="cf-label">Verification</dt>
        <dd className="text-warn">SIMULATED</dd>

        <dt className="cf-label">Assets</dt>
        <dd>
          <div className="flex flex-wrap gap-1">
            {event.assets.map((a) => (
              <Badge key={a} tone="muted">{a}</Badge>
            ))}
          </div>
        </dd>
      </dl>

      <div>
        <div className="cf-label mb-1">AI analysis</div>
        <p className="text-xs leading-relaxed text-t1">{event.aiAnalysis}</p>
      </div>

      <div>
        <div className="cf-label mb-1">Historical context</div>
        <p className="text-xs leading-relaxed text-t1">{event.historicalContext}</p>
      </div>

      <div>
        <div className="cf-label mb-1">Current market reaction</div>
        <p className="text-xs leading-relaxed text-t1">{event.marketReaction}</p>
      </div>
    </div>
  );
}

export default function IntelligencePage() {
  const events = useMemo(() => buildSimulatedEvents(), []);
  const prov = useMemo(() => simulated('Global Intelligence UI'), []);

  const [selected, setSelected] = useState<IntelEvent | null>(null);
  const [showFlows, setShowFlows] = useState(true);
  const [showCentres, setShowCentres] = useState(true);
  const [showBorders, setShowBorders] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [showGraticule, setShowGraticule] = useState(true);
  const [focusRegion, setFocusRegion] = useState<{ center: LonLat; zoom: number; key: string } | null>(null);
  const [severityFilter, setSeverityFilter] = useState<Set<IntelEvent['severity']>>(() => new Set(SEVERITIES));

  const toggleSeverity = (s: IntelEvent['severity']) => {
    setSeverityFilter((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  };

  const orderedEvents = useMemo(
    () => [...events].sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]),
    [events],
  );
  const filteredEvents = orderedEvents.filter((e) => severityFilter.has(e.severity));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SectionHeader
        title="Global Intelligence"
        description="Worldwide economic events, financial centres, capital flows and simulated AI impact analysis. Real 50m-resolution world geometry with country borders, exact coordinates, scroll-wheel zoom and drag pan."
        right={<ProvenanceBadge p={prov} showSource />}
      />

      <div className="grid min-h-[420px] flex-1 gap-3 xl:grid-cols-[230px_minmax(0,1fr)_330px]">
        <Panel
          title="Controls"
          subtitle="Filters and map layers"
          density="tight"
          className="min-h-0"
          bodyClassName="overflow-auto"
        >
          <div className="space-y-4">
            <div>
              <div className="cf-label mb-1">Severity</div>
              <ul className="space-y-1">
                {SEVERITIES.map((s) => (
                  <li key={s}>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-t1">
                      <input
                        type="checkbox"
                        checked={severityFilter.has(s)}
                        onChange={() => toggleSeverity(s)}
                        className="accent-[var(--cf-accent)]"
                      />
                      <span className="capitalize">{s}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="cf-label mb-1">Map layers</div>
              <ul className="space-y-1">
                {[
                  ['Financial centres', showCentres, setShowCentres] as const,
                  ['Country borders', showBorders, setShowBorders] as const,
                  ['Centre labels', showLabels, setShowLabels] as const,
                  ['Lat/Lon grid', showGraticule, setShowGraticule] as const,
                  ['Flow overlays', showFlows, setShowFlows] as const,
                ].map(([label, checked, setter]) => (
                  <li key={label}>
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-t1">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => setter(e.target.checked)}
                        className="accent-[var(--cf-accent)]"
                      />
                      {label}
                    </label>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="cf-label mb-1">Regional focus</div>
              <div className="flex flex-wrap gap-1">
                {REGIONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      setFocusRegion({
                        center: r.center,
                        zoom: r.zoom,
                        key: `${r.id}-${Date.now()}`,
                      })
                    }
                    className="cf-focus border border-line bg-bg1 px-1.5 py-0.5 text-2xs text-t1 hover:border-accent hover:text-accent"
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="cf-label mb-1">Market clock</div>
              <ul className="space-y-1 text-2xs">
                {['Sydney', 'Tokyo', 'London', 'New York'].map((city) => (
                  <li key={city} className="flex items-center justify-between gap-2">
                    <span className="text-t1">{city}</span>
                    <span className="text-warn">SIMULATED</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-line pt-2 text-2xs text-t2">
              Coastlines and borders are real (world-atlas 50m). Events, flows and AI analyses are simulated.
            </div>
          </div>
        </Panel>

        <Panel
          title="Global financial intelligence map"
          subtitle="50m world geometry - scroll wheel zoom - drag pan - click markers"
          right={<Badge tone="warn">EVENTS SIMULATED</Badge>}
          className="min-h-0"
          bodyClassName="!p-0 !overflow-hidden"
        >
          <WorldMap
            events={events}
            selectedId={selected?.id ?? null}
            onSelect={(e) => setSelected(e)}
            showFlows={showFlows}
            severityFilter={severityFilter}
            showCentres={showCentres}
            showBorders={showBorders}
            showLabels={showLabels}
            showGraticule={showGraticule}
            focusRegion={focusRegion}
          />
        </Panel>

        <Panel
          title={selected ? 'Event detail' : 'Intelligence queue'}
          subtitle={selected ? 'Simulated event' : `${filteredEvents.length} simulated event(s)`}
          density="tight"
          className="min-h-0"
          bodyClassName="overflow-auto"
        >
          {selected ? (
            <EventDetail event={selected} onBack={() => setSelected(null)} />
          ) : filteredEvents.length === 0 ? (
            <EmptyState title="No events" message="No simulated events match the current severity filter." />
          ) : (
            <ul className="space-y-1">
              {filteredEvents.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(e)}
                    className="cf-focus w-full border border-line bg-bg1 px-2 py-1.5 text-left cf-row-hover"
                  >
                    <div className="flex items-center gap-1.5">
                      <Badge tone={severityTone(e.severity)}>{e.severity}</Badge>
                      <span className="text-2xs text-t2">{CATEGORY_LABEL[e.category]}</span>
                    </div>
                    <div className="mt-1 text-xs leading-snug text-t0">{e.headline}</div>
                    <div className="mt-0.5 text-2xs text-t2">
                      {e.country} - {fmtTime(e.publishedAt)}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}