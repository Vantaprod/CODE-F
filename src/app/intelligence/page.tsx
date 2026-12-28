'use client';

import { useEffect, useMemo, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';

type Series = { symbol: string; label: string; color: string; price: number | null; changePct: number | null; closes: number[] };
type Group = { id: string; title: string; series: Series[] };
type BankEvent = { bank: string; title: string; time: string; kind: string; status: string };
type EconEvent = { id: string; time: string; country: string; impact: string; event: string; category: string; actual: string | null; forecast: string | null; previous: string | null; deviation: string | null };
type Headline = { id: string; time: string; title: string; source: string; tag: string };
type Intel = {
  generatedAt: string;
  groups: Group[];
  centralBankEvents: BankEvent[];
  economicCalendar: { source: string; events: EconEvent[] };
  headlines: Headline[];
};
type ResearchNote = { at: string; text: string };

const K_SEARCH = 'intel.search';
const K_TAB = 'intel.tab';
const K_DAILY = 'intel.dailyOnly';
const K_RESEARCH = 'intel.research';
const RANGES = ['1D', '1W', '1M', '3M', '1Y', 'ALL'] as const;

function Sparkline({ values, color }: { values: number[]; color: string }) {
  if (!values || values.length < 2) return <div className="h-8 text-2xs text-t2">no data</div>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const w = 120, h = 32;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = h - ((v - min) / span) * h;
    return x.toFixed(1) + ',' + y.toFixed(1);
  }).join(' ');
  return (
    <svg viewBox={'0 0 ' + w + ' ' + h} className="h-8 w-full" preserveAspectRatio="none">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.5" />
    </svg>
  );
}

function SeriesCard({ group }: { group: Group }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>('1D');
  const sliceCount = range === '1D' ? 24 : range === '1W' ? 48 : 48;
  return (
    <Panel density="tight" title={group.title}>
      <div className="mb-2 flex flex-wrap gap-1">
        {RANGES.map((r) => (
          <button key={r} type="button" onClick={() => setRange(r)}
            className={cn('cf-focus border px-1.5 py-0.5 text-2xs',
              range === r ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2 hover:text-t0')}>
            {r}
          </button>
        ))}
      </div>
      <div className="space-y-2">
        {group.series.map((s) => {
          const closes = s.closes.slice(-sliceCount);
          return (
            <div key={s.symbol} className="border border-line bg-bg1 p-2">
              <div className="flex items-center justify-between text-2xs">
                <span className="font-semibold text-t0">{s.label}</span>
                <span className={cn('cf-num', (s.changePct ?? 0) >= 0 ? 'text-pos' : 'text-neg')}>
                  {s.price != null ? fmtPrice(s.price) : '-'} {s.changePct != null ? '(' + fmtPct(s.changePct) + ')' : ''}
                </span>
              </div>
              <Sparkline values={closes} color={s.color} />
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

export default function IntelligencePage() {
  const [data, setData] = useState<Intel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'market' | 'sentiment' | 'currencies' | 'commodities' | 'economy'>('market');
  const [search, setSearch] = useState('');
  const [headlineTab, setHeadlineTab] = useState<'headlines' | 'articles'>('headlines');
  const [aiHighlights, setAiHighlights] = useState(true);
  const [dailyOnly, setDailyOnly] = useState(false);
  const [showResearch, setShowResearch] = useState(false);
  const [researchNote, setResearchNote] = useState('');
  const [savedNotes, setSavedNotes] = useState<ResearchNote[]>([]);
  const [filtersSavedAt, setFiltersSavedAt] = useState<number | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/intelligence', { cache: 'no-store' });
      const body = await res.json();
      if (body.ok) { setData(body.data as Intel); setError(null); }
      else setError(body.error || 'Failed to load intelligence');
    } catch (e) { setError(String(e)); }
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const s = localStorage.getItem(K_SEARCH);
      const t = localStorage.getItem(K_TAB);
      const d = localStorage.getItem(K_DAILY);
      const r = localStorage.getItem(K_RESEARCH);
      if (s) setSearch(s);
      if (t && ['market', 'sentiment', 'currencies', 'commodities', 'economy'].includes(t)) setTab(t as any);
      if (d === 'true') setDailyOnly(true);
      if (r) { const parsed = JSON.parse(r); if (Array.isArray(parsed)) setSavedNotes(parsed); }
    } catch {}
  }, []);

  const filteredEvents = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    if (!q) return data.economicCalendar.events;
    return data.economicCalendar.events.filter((e) =>
      e.event.toLowerCase().includes(q) || e.country.toLowerCase().includes(q) || e.category.toLowerCase().includes(q),
    );
  }, [data, search]);

  const filteredHeadlines = useMemo(() => {
    if (!data) return [];
    let list = data.headlines;
    if (dailyOnly) {
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      list = list.filter((h) => new Date(h.time).getTime() >= cutoff);
    }
    if (aiHighlights) {
      list = list.filter((h) => h.tag === 'breaking' || h.tag === 'macro');
    }
    if (headlineTab === 'articles') {
      list = list.filter((h) => h.tag !== 'breaking');
    }
    return list;
  }, [data, dailyOnly, aiHighlights, headlineTab]);

  const saveFilters = () => {
    try {
      localStorage.setItem(K_SEARCH, search);
      localStorage.setItem(K_TAB, tab);
      localStorage.setItem(K_DAILY, dailyOnly ? 'true' : 'false');
      setFiltersSavedAt(Date.now());
    } catch {}
  };

  const saveResearchNote = () => {
    const text = researchNote.trim();
    if (!text) return;
    const at = new Date().toISOString();
    const next = [{ at, text }, ...savedNotes].slice(0, 50);
    setSavedNotes(next);
    try { localStorage.setItem(K_RESEARCH, JSON.stringify(next)); } catch {}
    setResearchNote('');
  };

  const deleteResearchNote = (idx: number) => {
    const next = savedNotes.filter((_, i) => i !== idx);
    setSavedNotes(next);
    try { localStorage.setItem(K_RESEARCH, JSON.stringify(next)); } catch {}
  };

  if (error) return <div className="p-4 text-xs text-neg">{error}</div>;
  if (!data) return <div className="p-4 text-xs text-t2">Loading Global Intelligence...</div>;

  const now = new Date();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <div className="cf-label text-2xs text-t2">XYROX-F - GLOBAL INTELLIGENCE</div>
          <h1 className="text-lg font-semibold text-t0">Welcome, Trader</h1>
          <div className="cf-num text-2xs text-t2">{now.toUTCString()}</div>
        </div>
        <div className="flex flex-wrap gap-1">
          {(['market', 'sentiment', 'currencies', 'commodities', 'economy'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setTab(t)}
              className={cn('cf-focus border px-2 py-1 text-2xs uppercase tracking-wider',
                tab === t ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2 hover:text-t0')}>
              {t === 'market' ? 'Global Markets' : t === 'sentiment' ? 'Market Sentiment' : t === 'currencies' ? 'Currencies' : t === 'commodities' ? 'Commodities' : 'Global Economy'}
            </button>
          ))}
          <button type="button" onClick={() => setShowResearch((v) => !v)}
            className={cn('cf-focus border px-2 py-1 text-2xs font-semibold uppercase tracking-wider',
              showResearch ? 'border-accent bg-accent/10 text-accent' : 'border-accent bg-accent/10 text-accent hover:bg-accent/20')}>
            {showResearch ? 'Close Research' : 'Create Research'}
          </button>
        </div>
      </div>

      {showResearch ? (
        <Panel density="tight" title="Create Research">
          <div className="space-y-2">
            <textarea
              value={researchNote}
              onChange={(e) => setResearchNote(e.target.value)}
              placeholder="Notes, observations, thesis, key levels..."
              className="cf-focus w-full border border-line bg-bg2 p-2 text-xs text-t0"
              rows={4}
            />
            <div className="flex items-center gap-2">
              <button type="button" onClick={saveResearchNote}
                className="cf-focus border border-accent bg-accent/10 px-3 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">
                Save Note
              </button>
              <button type="button" onClick={() => setResearchNote('')}
                className="cf-focus border border-line px-3 py-1 text-2xs text-t2 hover:text-t0">
                Clear
              </button>
              <span className="cf-label text-2xs text-t2 ml-auto">{savedNotes.length} saved note(s)</span>
            </div>
          </div>
        </Panel>
      ) : null}

      {savedNotes.length > 0 ? (
        <Panel density="tight" title="Saved Research">
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {savedNotes.map((n, i) => (
              <div key={i} className="flex items-start gap-2 border-b border-line/60 pb-2">
                <div className="flex-1">
                  <div className="cf-num text-2xs text-t2">{fmtTime(n.at)}</div>
                  <div className="text-xs text-t0 whitespace-pre-wrap">{n.text}</div>
                </div>
                <button type="button" onClick={() => deleteResearchNote(i)}
                  className="cf-focus border border-line px-2 py-0.5 text-2xs text-t2 hover:text-neg">
                  Delete
                </button>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {tab === 'market' ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.groups.map((g) => <SeriesCard key={g.id} group={g} />)}
          <Panel density="tight" title="Central Bank Events">
            <div className="space-y-1">
              {data.centralBankEvents.slice(0, 9).map((e, i) => (
                <div key={i} className="flex items-start justify-between gap-2 border-b border-line/60 pb-1 text-2xs">
                  <div>
                    <div className="font-semibold text-t0">{e.bank} - {e.title}</div>
                    <div className="cf-num text-t2">{fmtTime(e.time)}</div>
                  </div>
                  <Badge tone={e.status === 'upcoming' ? 'accent' : 'muted'}>{e.status.toUpperCase()}</Badge>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.groups.map((g) => <SeriesCard key={g.id} group={g} />)}
        </div>
      )}

      <div className="flex items-center justify-between border-b border-line pt-3 pb-1">
        <div>
          <div className="text-sm font-semibold text-t0">Economic Calendar</div>
          <div className="text-2xs text-t2">{data.economicCalendar.source}</div>
        </div>
      </div>
      <Panel density="tight" title="Economic Calendar">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search events, countries, categories..."
            className="cf-focus flex-1 border border-line bg-bg2 px-2 py-1 text-xs text-t0" />
          <Badge tone="muted">Countries</Badge>
          <Badge tone="muted">Impact</Badge>
          <Badge tone="muted">Categories</Badge>
          <Badge tone="muted">Date</Badge>
          <button type="button" onClick={saveFilters}
            className={cn('cf-focus border px-2 py-1 text-2xs',
              filtersSavedAt ? 'border-pos text-pos' : 'border-line text-t2 hover:text-t0')}>
            {filtersSavedAt ? 'Filters Saved' : 'Save Filters'}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead><tr className="border-b border-line">
              <th className="cf-label px-2 py-1 text-left">Time</th>
              <th className="cf-label px-2 py-1 text-left">Country</th>
              <th className="cf-label px-2 py-1 text-left">Impact</th>
              <th className="cf-label px-2 py-1 text-left">Event</th>
              <th className="cf-label px-2 py-1 text-right">Actual</th>
              <th className="cf-label px-2 py-1 text-right">Forecast</th>
              <th className="cf-label px-2 py-1 text-right">Previous</th>
              <th className="cf-label px-2 py-1 text-right">Deviation</th>
            </tr></thead>
            <tbody>
              {filteredEvents.length === 0 ? <tr><td colSpan={8} className="px-2 py-2 text-t2">No events match current filters.</td></tr> : null}
              {filteredEvents.map((e) => (
                <tr key={e.id} className="border-b border-line/60">
                  <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(e.time)}</td>
                  <td className="px-2 py-1 text-t0">{e.country}</td>
                  <td className="px-2 py-1">
                    <Badge tone={e.impact === 'high' ? 'neg' : e.impact === 'medium' ? 'warn' : 'muted'}>{e.impact.toUpperCase()}</Badge>
                  </td>
                  <td className="px-2 py-1 text-t1">{e.event}</td>
                  <td className="px-2 py-1 text-right cf-num text-t0">{e.actual ?? '-'}</td>
                  <td className="px-2 py-1 text-right cf-num text-t2">{e.forecast ?? '-'}</td>
                  <td className="px-2 py-1 text-right cf-num text-t2">{e.previous ?? '-'}</td>
                  <td className="px-2 py-1 text-right cf-num text-t2">{e.deviation ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="flex items-center justify-between border-b border-line pt-3 pb-1">
        <div className="text-sm font-semibold text-t0">Market Updates</div>
        <div className="text-2xs text-t2">Headlines and breaking news</div>
      </div>
      <Panel density="tight" title="Market Updates">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {(['headlines', 'articles'] as const).map((t) => (
            <button key={t} type="button" onClick={() => setHeadlineTab(t)}
              className={cn('cf-focus border px-2 py-1 text-2xs uppercase tracking-wider',
                headlineTab === t ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2 hover:text-t0')}>
              {t}
            </button>
          ))}
          <button type="button" onClick={() => setDailyOnly((v) => !v)}
            className={cn('cf-focus border px-2 py-1 text-2xs',
              dailyOnly ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2 hover:text-t0')}>
            {dailyOnly ? 'Daily Only ON' : 'View Daily Headlines'}
          </button>
          <button type="button" onClick={() => setAiHighlights((v) => !v)}
            className={cn('cf-focus border px-2 py-1 text-2xs uppercase tracking-wider',
              aiHighlights ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2')}>
            AI Highlights {aiHighlights ? 'ON' : 'OFF'}
          </button>
          <span className="cf-label text-2xs text-t2 ml-auto">{filteredHeadlines.length} shown</span>
        </div>
        <div className="space-y-2">
          {filteredHeadlines.length === 0 ? (
            <div className="text-xs text-t2">No headlines match current filters. Try toggling AI Highlights or Daily Only.</div>
          ) : filteredHeadlines.map((h) => (
            <div key={h.id} className="flex items-start gap-2 border-b border-line/60 pb-2">
              <span className={cn('mt-1 h-2 w-2 rounded-full',
                h.tag === 'breaking' ? 'bg-neg' : h.tag === 'macro' ? 'bg-accent' : h.tag === 'crypto' ? 'bg-warn' : 'bg-pos')} />
              <div className="flex-1">
                <div className="text-xs text-t0">{h.title}</div>
                <div className="cf-num text-2xs text-t2">{h.source} - {fmtTime(h.time)}</div>
              </div>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}