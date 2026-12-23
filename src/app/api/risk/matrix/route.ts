import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getCandles } from '@/lib/adapters/registry';
import type { Candle } from '@/lib/adapters/types';
import { returnsOf, correlation, annualizedVol, atr } from '@/lib/quant';

export const dynamic = 'force-dynamic';

const DEFAULT_SYMBOLS = ['BTCUSD', 'ETHUSD', 'SPX', 'NDX', 'EURUSD', 'XAUUSD', 'WTI', 'VIX'];

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const raw = req.nextUrl.searchParams.get('symbols') ?? '';
    const requested = raw
      ? raw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 20)
      : DEFAULT_SYMBOLS;

    const candleMap = new Map<string, Candle[]>();
    const sourceMap = new Map<string, string>();
    await Promise.all(
      requested.map(async (sym) => {
        const res = await getCandles(sym, '1h', 200);
        if (res.ok && res.data && res.data.length > 30) {
          candleMap.set(sym, res.data);
          sourceMap.set(sym, res.provenance.source);
        }
      }),
    );

    const symbols = requested.filter((s) => candleMap.has(s));
    if (symbols.length === 0) {
      return NextResponse.json({ ok: false, error: 'No live candles available for requested symbols.' }, { status: 503 });
    }

    const retMaps = new Map<string, Map<number, number>>();
    const vol: Record<string, { vol20: number; vol60: number; atrPct: number; last: number }> = {};

    for (const sym of symbols) {
      const candles = candleMap.get(sym)!;
      const closes = candles.map((c) => c.c);
      const rets = returnsOf(closes);
      const map = new Map<number, number>();
      for (let i = 1; i < candles.length; i++) {
        const prev = candles[i - 1].c;
        if (prev > 0) {
          const bucket = Math.floor(candles[i].t / 3600000) * 3600000;
          map.set(bucket, (candles[i].c - prev) / prev);
        }
      }
      retMaps.set(sym, map);

      const vol20 = annualizedVol(rets.slice(-60), 8760) * 100;
      const vol60 = annualizedVol(rets.slice(-120), 8760) * 100;
      const a = atr(candles, 14);
      const last = closes[closes.length - 1];
      const atrLast = a[a.length - 1];
      const atrPct = last > 0 && atrLast != null ? (atrLast / last) * 100 : 0;
      vol[sym] = {
        vol20: Number(vol20.toFixed(1)),
        vol60: Number(vol60.toFixed(1)),
        atrPct: Number(atrPct.toFixed(2)),
        last: Number(last),
      };
    }

    const correlation_matrix: Record<string, Record<string, number>> = {};
    const commonBars: Record<string, number> = {};
    for (const a of symbols) {
      correlation_matrix[a] = {};
      for (const b of symbols) {
        if (a === b) { correlation_matrix[a][b] = 1; continue; }
        const mapA = retMaps.get(a)!;
        const mapB = retMaps.get(b)!;
        const xs: number[] = [];
        const ys: number[] = [];
        const smaller = mapA.size <= mapB.size ? mapA : mapB;
        const larger = mapA.size <= mapB.size ? mapB : mapA;
        const swapped = mapA.size > mapB.size;
        for (const [k, v] of smaller) {
          const other = larger.get(k);
          if (other != null) {
            if (swapped) { xs.push(other); ys.push(v); } else { xs.push(v); ys.push(other); }
          }
        }
        commonBars[a + '|' + b] = xs.length;
        correlation_matrix[a][b] = xs.length >= 10 ? Number(correlation(xs, ys).toFixed(2)) : 0;
      }
    }

    return NextResponse.json({
      ok: true,
      data: { symbols, correlation: correlation_matrix, vol, commonBars },
      provenance: {
        kind: 'live',
        source: Array.from(new Set(sourceMap.values())).join(' / '),
        note: 'Correlation is pairwise timestamp-aligned over common hourly buckets; vol is annualized from hourly returns.',
      },
      asOf: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}