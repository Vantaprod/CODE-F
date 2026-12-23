import { NextResponse } from 'next/server';
import { getQuote, getCandles } from '@/lib/adapters/registry';
import { binanceSymbol } from '@/lib/adapters/binance';
import { yahooSymbol } from '@/lib/adapters/yahoo';
import { INSTRUMENTS } from '@/lib/instruments';
import type { InstrumentClass } from '@/lib/instruments';

export const dynamic = 'force-dynamic';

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
  cls: InstrumentClass | '';
  bars: number;
  gaps: number;
  lastBarAgeSeconds: number;
  stale: boolean;
  source: string;
  asOf: string | null;
};

type FamilyRow = {
  cls: InstrumentClass;
  instrumentCount: number;
  adapter: 'BINANCE' | 'YAHOO' | 'MIXED' | 'NONE';
  reachable: boolean;
};

const SAMPLE_SYMBOLS = ['BTCUSD', 'ETHUSD', 'SOLUSD', 'SPX', 'NDX', 'EURUSD', 'XAUUSD', 'WTI', 'VIX'];
const STALE_FACTOR = 2; // stale if age > 2 x 1h

export async function GET() {
  try {
    // Adapter ping
    const adapters: AdapterCheck[] = [];

    {
      const t0 = Date.now();
      const res = await getQuote('BTCUSD');
      adapters.push({
        id: 'binance',
        name: 'Binance public API',
        kind: 'live',
        symbolCount: INSTRUMENTS.filter((i) => binanceSymbol(i.symbol)).length,
        sampleSymbol: 'BTCUSD',
        ok: res.ok,
        latencyMs: Date.now() - t0,
        lastPrice: res.ok && res.data ? res.data.last : null,
        error: res.ok ? null : res.error,
        testedAt: new Date().toISOString(),
      });
    }

    {
      const t0 = Date.now();
      const res = await getQuote('SPX');
      adapters.push({
        id: 'yahoo',
        name: 'Yahoo Finance (unofficial)',
        kind: 'delayed',
        symbolCount: INSTRUMENTS.filter((i) => yahooSymbol(i.symbol)).length,
        sampleSymbol: 'SPX',
        ok: res.ok,
        latencyMs: Date.now() - t0,
        lastPrice: res.ok && res.data ? res.data.last : null,
        error: res.ok ? null : res.error,
        testedAt: new Date().toISOString(),
      });
    }

    // Data quality across a sample of instruments
    const quality: QualityRow[] = [];
    await Promise.all(
      SAMPLE_SYMBOLS.map(async (sym) => {
        const inst = INSTRUMENTS.find((i) => i.symbol === sym);
        const res = await getCandles(sym, '1h', 24);
        if (!res.ok || !res.data || res.data.length === 0) {
          quality.push({
            symbol: sym,
            cls: inst?.cls ?? '',
            bars: 0,
            gaps: 0,
            lastBarAgeSeconds: 0,
            stale: true,
            source: res.provenance.source,
            asOf: null,
          });
          return;
        }
        const candles = res.data;
        const expectedStep = 3600000;
        let gaps = 0;
        for (let i = 1; i < candles.length; i++) {
          const step = candles[i].t - candles[i - 1].t;
          if (step > expectedStep * 1.5) gaps++;
        }
        const lastT = candles[candles.length - 1].t;
        const ageSec = Math.max(0, (Date.now() - lastT) / 1000);
        quality.push({
          symbol: sym,
          cls: inst?.cls ?? '',
          bars: candles.length,
          gaps,
          lastBarAgeSeconds: Math.round(ageSec),
          stale: ageSec > (expectedStep / 1000) * STALE_FACTOR,
          source: res.provenance.source,
          asOf: new Date(lastT).toISOString(),
        });
      }),
    );

    // Family summary
    const familyGroups: Record<InstrumentClass, { count: number; adapters: Set<string> }> = {
      crypto: { count: 0, adapters: new Set() },
      fx: { count: 0, adapters: new Set() },
      equity: { count: 0, adapters: new Set() },
      commodity: { count: 0, adapters: new Set() },
      index: { count: 0, adapters: new Set() },
    };
    for (const i of INSTRUMENTS) {
      familyGroups[i.cls].count++;
      if (binanceSymbol(i.symbol)) familyGroups[i.cls].adapters.add('BINANCE');
      else if (yahooSymbol(i.symbol)) familyGroups[i.cls].adapters.add('YAHOO');
    }
    const families: FamilyRow[] = (Object.keys(familyGroups) as InstrumentClass[]).map((cls) => {
      const g = familyGroups[cls];
      const adapterNames = Array.from(g.adapters);
      const adapter: FamilyRow['adapter'] =
        adapterNames.length === 0 ? 'NONE' :
        adapterNames.length > 1 ? 'MIXED' :
        (adapterNames[0] as FamilyRow['adapter']);
      const reachable = adapterNames.some((a) => adapters.find((chk) => chk.id === a.toLowerCase())?.ok);
      return { cls, instrumentCount: g.count, adapter, reachable };
    });

    return NextResponse.json({
      ok: true,
      data: {
        adapters,
        quality,
        families,
        storage: {
          status: 'not_provisioned' as const,
          note: 'Phase 5 deploys ClickHouse for time-series and Postgres for transactional storage. No historical persistence exists at this phase.',
        },
        eventProcessing: {
          status: 'not_deployed' as const,
          note: 'Phase 5 introduces the event bus. Adapter health is currently checked synchronously on each request.',
        },
      },
      provenance: {
        kind: 'live' as const,
        source: 'CODE-F adapter health check',
        note: 'Adapter pings and quality checks execute at request time. Result reflects real reachability at the time of the call.',
      },
      asOf: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}