import { cached } from '@/lib/cache';
import type { Quote, Candle } from './types';
import { aggregateCandles } from './aggregate';

const SYMBOL_MAP: Record<string, string> = {
  EURUSD: 'EURUSD=X', GBPUSD: 'GBPUSD=X', USDJPY: 'USDJPY=X',
  AUDUSD: 'AUDUSD=X', USDCHF: 'USDCHF=X', USDCAD: 'USDCAD=X', NZDUSD: 'NZDUSD=X',
  AAPL: 'AAPL', NVDA: 'NVDA', MSFT: 'MSFT', GOOGL: 'GOOGL',
  AMZN: 'AMZN', TSLA: 'TSLA', META: 'META', JPM: 'JPM',
  XAUUSD: 'GC=F', XAGUSD: 'SI=F', WTI: 'CL=F', BRENT: 'BZ=F', NATGAS: 'NG=F',
  SPX: '^GSPC', NDX: '^NDX', DJI: '^DJI', VIX: '^VIX',
  FTSE: '^FTSE', DAX: '^GDAXI', NKY: '^N225', HSI: '^HSI',
};

export function yahooSymbol(symbol: string): string | null { return SYMBOL_MAP[symbol] ?? null; }

type YSpec = { interval: string; range: string; seconds: number; aggregateFrom?: YSpec };

const YSPECS: Record<string, YSpec> = {
  '1m':  { interval: '1m',  range: '1d',  seconds: 60 },
  '3m':  { interval: '1m',  range: '5d',  seconds: 180, aggregateFrom: { interval: '1m', range: '5d', seconds: 60 } },
  '5m':  { interval: '5m',  range: '5d',  seconds: 300 },
  '15m': { interval: '15m', range: '5d',  seconds: 900 },
  '30m': { interval: '30m', range: '1mo', seconds: 1800 },
  '1h':  { interval: '60m', range: '1mo', seconds: 3600 },
  '2h':  { interval: '60m', range: '3mo', seconds: 7200,  aggregateFrom: { interval: '60m', range: '3mo', seconds: 3600 } },
  '4h':  { interval: '60m', range: '3mo', seconds: 14400, aggregateFrom: { interval: '60m', range: '3mo', seconds: 3600 } },
  '6h':  { interval: '60m', range: '3mo', seconds: 21600, aggregateFrom: { interval: '60m', range: '3mo', seconds: 3600 } },
  '8h':  { interval: '60m', range: '6mo', seconds: 28800, aggregateFrom: { interval: '60m', range: '6mo', seconds: 3600 } },
  '12h': { interval: '60m', range: '6mo', seconds: 43200, aggregateFrom: { interval: '60m', range: '6mo', seconds: 3600 } },
  '1d':  { interval: '1d',  range: '1y',  seconds: 86400 },
  '3d':  { interval: '1d',  range: '5y',  seconds: 259200, aggregateFrom: { interval: '1d', range: '5y', seconds: 86400 } },
  '1w':  { interval: '1wk', range: '5y',  seconds: 604800 },
  '1M':  { interval: '1mo', range: '10y', seconds: 2592000 },
  '3M':  { interval: '1mo', range: '10y', seconds: 7776000, aggregateFrom: { interval: '1mo', range: '10y', seconds: 2592000 } },
  '1y':  { interval: '1mo', range: '10y', seconds: 31536000, aggregateFrom: { interval: '1mo', range: '10y', seconds: 2592000 } },
};

export const YAHOO_TIMEFRAMES = Object.keys(YSPECS);
export function yahooSupportsTimeframe(tf: string): boolean { return tf in YSPECS; }

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

async function fetchChart(ySymbol: string, range: string, interval: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ySymbol)}?range=${range}&interval=${interval}&includePrePost=false`;
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/json,text/plain,*/*' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Yahoo ${res.status} ${res.statusText}`);
  return res.json();
}

export async function yahooQuote(symbol: string): Promise<Quote> {
  const ys = yahooSymbol(symbol);
  if (!ys) throw new Error(`No Yahoo mapping for ${symbol}`);
  return cached(`yahoo:quote:${ys}`, 30_000, async () => {
    const data = await fetchChart(ys, '1d', '5m');
    const result = data?.chart?.result?.[0];
    if (!result) throw new Error('Yahoo: empty result');
    const meta = result.meta ?? {};
    const last = Number(meta.regularMarketPrice ?? meta.previousClose ?? 0);
    const prev = Number(meta.chartPreviousClose ?? meta.previousClose ?? last);
    if (!Number.isFinite(last) || last <= 0) throw new Error('Yahoo: no price');
    const change = last - prev;
    const changePct = prev > 0 ? (change / prev) * 100 : 0;
    return {
      symbol, last,
      bid: Number(meta.bid) > 0 ? Number(meta.bid) : null,
      ask: Number(meta.ask) > 0 ? Number(meta.ask) : null,
      change, changePct,
      volume: Number(meta.regularMarketVolume) > 0 ? Number(meta.regularMarketVolume) : null,
      asOf: new Date(Number(meta.regularMarketTime ?? Date.now() / 1000) * 1000).toISOString(),
    };
  });
}

export async function yahooCandles(symbol: string, tf: string, limit: number): Promise<Candle[]> {
  const ys = yahooSymbol(symbol);
  if (!ys) throw new Error(`No Yahoo mapping for ${symbol}`);
  const spec = YSPECS[tf];
  if (!spec) {
    throw new Error(`Sub-minute candles are unavailable for ${symbol}. Yahoo Finance provides no tick-level data. Only crypto has second-level candles from the current adapter.`);
  }
  const want = Math.min(Math.max(limit, 10), 1000);
  return cached(`yahoo:candles:${ys}:${tf}:${want}`, 60_000, async () => {
    const data = await fetchChart(ys, spec.range, spec.interval);
    const result = data?.chart?.result?.[0];
    if (!result) throw new Error('Yahoo: empty result');
    const ts: number[] = result.timestamp ?? [];
    const q = result.indicators?.quote?.[0] ?? {};
    const out: Candle[] = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i], v = q.volume?.[i];
      if (o == null || h == null || l == null || c == null) continue;
      out.push({ t: ts[i] * 1000, o, h, l, c, v: v ?? 0 });
    }
    const base = out.slice(-Math.max(want * 2, 500));
    const aggregated = spec.aggregateFrom ? aggregateCandles(base, spec.seconds) : base;
    return aggregated.slice(-want);
  });
}