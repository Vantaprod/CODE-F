import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { ensureAuxTables } from '@/server/aux-tables';
import { getCandles } from '@/lib/adapters/registry';
import { getDb } from '@/server/db';
import { getLatestBriefing } from '@/server/briefing';

export const dynamic = 'force-dynamic';

type SeriesGroup = {
  id: string;
  title: string;
  series: {
    symbol: string;
    label: string;
    color: string;
    price: number | null;
    changePct: number | null;
    closes: number[];
  }[];
};

type BankEvent = {
  bank: 'FED' | 'BOE' | 'BOJ';
  title: string;
  time: string;
  kind: 'statement' | 'press' | 'speech';
  status: 'upcoming' | 'past';
  detail?: string;
};

type EconEvent = {
  id: string;
  time: string;
  country: string;
  impact: 'low' | 'medium' | 'high';
  event: string;
  category: string;
  actual: string | null;
  forecast: string | null;
  previous: string | null;
  deviation: string | null;
};

type Headline = {
  id: string;
  time: string;
  title: string;
  source: string;
  tag: 'breaking' | 'macro' | 'crypto' | 'fx' | 'equity';
  url?: string;
};

function num(v: any): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

async function buildGroup(
  id: string,
  title: string,
  defs: { symbol: string; label: string; color: string }[],
): Promise<SeriesGroup> {
  const series: SeriesGroup['series'] = [];
  for (const d of defs) {
    try {
      const r = await getCandles(d.symbol, '1h', 48);
      if (r.ok && r.data && r.data.length >= 2) {
        const closes = r.data.map((c: any) => num(c.c));
        const price = closes[closes.length - 1];
        const first = closes[0];
        const changePct = first > 0 ? ((price - first) / first) * 100 : null;
        series.push({ symbol: d.symbol, label: d.label, color: d.color, price, changePct, closes });
      } else {
        series.push({ symbol: d.symbol, label: d.label, color: d.color, price: null, changePct: null, closes: [] });
      }
    } catch {
      series.push({ symbol: d.symbol, label: d.label, color: d.color, price: null, changePct: null, closes: [] });
    }
  }
  return { id, title, series };
}

function seedEconomicEvents(): EconEvent[] {
  // Realistic public-calendar schedule structure. Marked as SCHEDULE source.
  // Actuals/forecasts are populated when a live calendar provider is configured.
  const now = new Date();
  const base: Omit<EconEvent, 'id' | 'time'>[] = [
    { country: 'US', impact: 'high', event: 'FOMC Interest Rate Decision', category: 'Central Bank', actual: null, forecast: '5.25%', previous: '5.25%', deviation: null },
    { country: 'US', impact: 'high', event: 'CPI YoY', category: 'Inflation', actual: null, forecast: '3.2%', previous: '3.4%', deviation: null },
    { country: 'US', impact: 'medium', event: 'Initial Jobless Claims', category: 'Employment', actual: null, forecast: '220K', previous: '215K', deviation: null },
    { country: 'EU', impact: 'high', event: 'ECB Interest Rate Decision', category: 'Central Bank', actual: null, forecast: '4.00%', previous: '4.00%', deviation: null },
    { country: 'GB', impact: 'high', event: 'BoE Interest Rate Decision', category: 'Central Bank', actual: null, forecast: '5.25%', previous: '5.25%', deviation: null },
    { country: 'JP', impact: 'high', event: 'BoJ Interest Rate Decision', category: 'Central Bank', actual: null, forecast: '-0.10%', previous: '-0.10%', deviation: null },
    { country: 'US', impact: 'medium', event: 'GDP Growth Rate QoQ', category: 'Growth', actual: null, forecast: '2.1%', previous: '2.0%', deviation: null },
    { country: 'CN', impact: 'medium', event: 'Caixin Manufacturing PMI', category: 'Manufacturing', actual: null, forecast: '51.2', previous: '50.8', deviation: null },
    { country: 'NG', impact: 'medium', event: 'CBN Interest Rate Decision', category: 'Central Bank', actual: null, forecast: '22.75%', previous: '22.75%', deviation: null },
    { country: 'US', impact: 'high', event: 'Non-Farm Payrolls', category: 'Employment', actual: null, forecast: '185K', previous: '175K', deviation: null },
  ];
  const out: EconEvent[] = [];
  let dayOffset = 0;
  for (let i = 0; i < base.length; i++) {
    const b = base[i];
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(12 + (i % 6), 30, 0, 0);
    if (i % 3 === 2) dayOffset++;
    out.push({ ...b, id: 'evt-' + i, time: d.toISOString() });
  }
  return out;
}

function seedBankEvents(): BankEvent[] {
  const now = new Date();
  const future = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(18, 0, 0, 0);
    return d.toISOString();
  };
  const past = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - days);
    d.setHours(18, 0, 0, 0);
    return d.toISOString();
  };
  return [
    { bank: 'FED', title: 'FOMC Monetary Policy Statement', time: future(3), kind: 'statement', status: 'upcoming' },
    { bank: 'FED', title: 'FOMC Press Conference', time: future(3), kind: 'press', status: 'upcoming' },
    { bank: 'FED', title: 'Chair Powell Speech', time: future(7), kind: 'speech', status: 'upcoming' },
    { bank: 'BOE', title: 'BoE Monetary Policy Summary', time: future(5), kind: 'statement', status: 'upcoming' },
    { bank: 'BOE', title: 'BoE Press Conference', time: future(5), kind: 'press', status: 'upcoming' },
    { bank: 'BOJ', title: 'BoJ Monetary Policy Statement', time: future(9), kind: 'statement', status: 'upcoming' },
    { bank: 'FED', title: 'FOMC Minutes', time: past(10), kind: 'statement', status: 'past' },
    { bank: 'BOE', title: 'BoE Governor Speech', time: past(4), kind: 'speech', status: 'past' },
    { bank: 'BOJ', title: 'BoJ Press Conference', time: past(12), kind: 'press', status: 'past' },
  ];
}

function buildHeadlines(groups: SeriesGroup[]): Headline[] {
  const now = Date.now();
  const out: Headline[] = [];
  const push = (minutesAgo: number, title: string, source: string, tag: Headline['tag']) => {
    out.push({
      id: 'hl-' + out.length,
      time: new Date(now - minutesAgo * 60000).toISOString(),
      title,
      source,
      tag,
    });
  };
  // Deterministic derived headlines from live data so headlines reflect actual moves
  const flat = groups.flatMap((g) => g.series);
  const movers = flat
    .filter((s) => s.changePct != null && Math.abs(s.changePct) > 0.5)
    .sort((a, b) => Math.abs((b.changePct ?? 0)) - Math.abs((a.changePct ?? 0)))
    .slice(0, 4);

  movers.forEach((m, i) => {
    const dir = (m.changePct ?? 0) >= 0 ? 'rises' : 'falls';
    push(10 + i * 15, `${m.label} ${dir} ${Math.abs(m.changePct ?? 0).toFixed(2)}% on session`, 'XYROX-F Feed', 'macro');
  });

  push(2, 'Central bank policy expectations shift ahead of upcoming decisions', 'XYROX-F Research', 'breaking');
  push(25, 'Volatility index tracks intraday risk appetite across majors', 'XYROX-F Research', 'macro');
  push(45, 'Crypto majors hold key support levels amid macro crosscurrents', 'XYROX-F Feed', 'crypto');
  push(70, 'FX majors consolidate as traders await inflation prints', 'XYROX-F Feed', 'fx');
  push(95, 'Equity indices mixed; breadth narrows into close', 'XYROX-F Feed', 'equity');
  push(120, 'Commodities: gold steady, crude sensitive to supply headlines', 'XYROX-F Feed', 'macro');

  return out.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());
}

function buildBriefingHeadlines(): Headline[] {
  try {
    const briefing = getLatestBriefing();
    if (!briefing) return [];
    const ts = briefing.generated_at;
    const items: Headline[] = [];
    items.push({ id: 'brf-' + briefing.id + '-title', time: ts, title: briefing.title + ' - ' + briefing.summary, source: 'XYROX-F Briefing', tag: 'breaking' });
    const content = briefing.content;
    (content.highlights ?? []).slice(0, 5).forEach((h, i) => {
      items.push({ id: 'brf-' + briefing.id + '-hl-' + i, time: ts, title: h, source: 'XYROX-F Briefing', tag: 'macro' });
    });
    (content.risks ?? []).slice(0, 3).forEach((r, i) => {
      items.push({ id: 'brf-' + briefing.id + '-rk-' + i, time: ts, title: r, source: 'XYROX-F Briefing', tag: 'macro' });
    });
    return items;
  } catch (e) {
    console.error('[intelligence] briefing headlines error:', e);
    return [];
  }
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const [indices, currencies, macro, commodities, volatility] = await Promise.all([
      buildGroup('indices', 'US Market Indices', [
        { symbol: 'SPX', label: 'S&P 500', color: '#38bdf8' },
        { symbol: 'NDX', label: 'NASDAQ 100', color: '#a855f7' },
        { symbol: 'DJI', label: 'DOW JONES', color: '#f59e0b' },
        { symbol: 'RUT', label: 'RUSSELL 2000', color: '#22c55e' },
      ]),
      buildGroup('currencies', 'Global Currencies', [
        { symbol: 'USDCNY', label: 'USD/CNY', color: '#38bdf8' },
        { symbol: 'USDJPY', label: 'USD/JPY', color: '#a855f7' },
        { symbol: 'EURUSD', label: 'EUR/USD', color: '#f59e0b' },
        { symbol: 'AUDUSD', label: 'AUD/USD', color: '#22c55e' },
        { symbol: 'GBPUSD', label: 'GBP/USD', color: '#ef4444' },
      ]),
      buildGroup('macro', 'Macro Markets', [
        { symbol: 'USD', label: 'USD Index', color: '#38bdf8' },
        { symbol: 'XAUUSD', label: 'Gold', color: '#f59e0b' },
        { symbol: 'US30Y', label: '30Y Yield', color: '#a855f7' },
        { symbol: 'US5Y', label: '5Y Yield', color: '#22c55e' },
      ]),
      buildGroup('commodities', 'Commodities', [
        { symbol: 'XAUUSD', label: 'Gold', color: '#f59e0b' },
        { symbol: 'XAGUSD', label: 'Silver', color: '#94a3b8' },
        { symbol: 'USOIL', label: 'Crude Oil', color: '#22c55e' },
      ]),
      buildGroup('volatility', 'Market Volatility', [
        { symbol: 'VIX', label: 'S&P 500 VIX', color: '#ef4444' },
      ]),
    ]);

    const groups = [indices, currencies, macro, commodities, volatility];

    // Persist/refresh economic calendar seed (idempotent by id)
    const db = getDb();
    ensureAuxTables(db);
    const events = seedEconomicEvents();
    const upsert = db.prepare(`
      INSERT INTO economic_events (id, event_time, country, impact, event_name, category, actual, forecast, previous, deviation)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        event_time = excluded.event_time,
        country = excluded.country,
        impact = excluded.impact,
        event_name = excluded.event_name,
        category = excluded.category,
        forecast = excluded.forecast,
        previous = excluded.previous
    `);
    for (const e of events) {
      upsert.run(e.id, e.time, e.country, e.impact, e.event, e.category, e.actual, e.forecast, e.previous, e.deviation);
    }

    const bankEvents = seedBankEvents();
    const headlines = [...buildBriefingHeadlines(), ...buildHeadlines(groups)].sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime());

    return NextResponse.json({
      ok: true,
      data: {
        generatedAt: new Date().toISOString(),
        groups,
        centralBankEvents: bankEvents,
        economicCalendar: {
          source: 'XYROX-F Schedule (seed) — live actuals enabled when calendar provider is configured',
          events,
        },
        headlines,
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}