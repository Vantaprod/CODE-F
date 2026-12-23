import { cached } from '@/lib/cache';
import type { Quote, Candle, OrderBook, Trade } from './types';
import { aggregateCandles } from './aggregate';

const BASE = 'https://api.binance.com/api/v3';

const SYMBOL_MAP: Record<string, string> = {
  BTCUSD: 'BTCUSDT',
  ETHUSD: 'ETHUSDT',
  SOLUSD: 'SOLUSDT',
  BNBUSD: 'BNBUSDT',
  XRPUSD: 'XRPUSDT',
};

export function binanceSymbol(symbol: string): string | null {
  return SYMBOL_MAP[symbol] ?? null;
}

type TfSpec = { seconds: number; native?: string; aggregateFrom?: string };

const TF_SPECS: Record<string, TfSpec> = {
  '1s':  { seconds: 1,    native: '1s' },
  '5s':  { seconds: 5,    aggregateFrom: '1s' },
  '10s': { seconds: 10,   aggregateFrom: '1s' },
  '20s': { seconds: 20,   aggregateFrom: '1s' },
  '30s': { seconds: 30,   aggregateFrom: '1s' },
  '40s': { seconds: 40,   aggregateFrom: '1s' },
  '50s': { seconds: 50,   aggregateFrom: '1s' },
  '1m':  { seconds: 60,   native: '1m' },
  '3m':  { seconds: 180,  native: '3m' },
  '5m':  { seconds: 300,  native: '5m' },
  '15m': { seconds: 900,  native: '15m' },
  '30m': { seconds: 1800, native: '30m' },
  '1h':  { seconds: 3600,   native: '1h' },
  '2h':  { seconds: 7200,   native: '2h' },
  '4h':  { seconds: 14400,  native: '4h' },
  '6h':  { seconds: 21600,  native: '6h' },
  '8h':  { seconds: 28800,  native: '8h' },
  '12h': { seconds: 43200,  native: '12h' },
  '1d':  { seconds: 86400,   native: '1d' },
  '3d':  { seconds: 259200,  native: '3d' },
  '1w':  { seconds: 604800,    native: '1w' },
  '1M':  { seconds: 2592000,   native: '1M' },
  '3M':  { seconds: 7776000,   aggregateFrom: '1M' },
  '1y':  { seconds: 31536000,  aggregateFrom: '1M' },
};

export const BINANCE_TIMEFRAMES = Object.keys(TF_SPECS);
export function binanceSupportsTimeframe(tf: string): boolean { return tf in TF_SPECS; }

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'CODE-F/1.0' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Binance ${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

function rowToCandle(r: any[]): Candle {
  return {
    t: Number(r[0]), o: Number(r[1]), h: Number(r[2]),
    l: Number(r[3]), c: Number(r[4]), v: Number(r[5]),
  };
}

export async function binanceQuote(symbol: string): Promise<Quote> {
  const pair = binanceSymbol(symbol);
  if (!pair) throw new Error(`No Binance mapping for ${symbol}`);
  return cached(`binance:quote:${pair}`, 5_000, async () => {
    const t = await fetchJson<any>(`${BASE}/ticker/24hr?symbol=${pair}`);
    const last = Number(t.lastPrice);
    const open = Number(t.openPrice);
    const change = last - open;
    const changePct = open > 0 ? (change / open) * 100 : 0;
    return {
      symbol, last,
      bid: Number(t.bidPrice) || null,
      ask: Number(t.askPrice) || null,
      change, changePct,
      volume: Number(t.quoteVolume) || null,
      asOf: new Date().toISOString(),
    };
  });
}

function ttlForTf(tf: string): number {
  if (tf.endsWith('s')) return 1_500;
  if (tf.endsWith('m')) return 5_000;
  if (tf.endsWith('h')) return 15_000;
  return 60_000;
}

export async function binanceCandles(symbol: string, tf: string, limit: number): Promise<Candle[]> {
  const pair = binanceSymbol(symbol);
  if (!pair) throw new Error(`No Binance mapping for ${symbol}`);
  const spec = TF_SPECS[tf];
  if (!spec) throw new Error(`Unsupported timeframe '${tf}' for Binance`);
  const want = Math.min(Math.max(limit, 10), 1000);

  if (spec.native) {
    return cached(`binance:candles:${pair}:${tf}:${want}`, ttlForTf(tf), async () => {
      const rows = await fetchJson<any[]>(`${BASE}/klines?symbol=${pair}&interval=${spec.native}&limit=${want}`);
      return rows.map(rowToCandle);
    });
  }

  const source = spec.aggregateFrom!;
  const sourceSpec = TF_SPECS[source];
  const mult = Math.max(1, Math.ceil(spec.seconds / sourceSpec.seconds));
  const sourceLimit = Math.min(1000, Math.max(want * mult, 100));

  return cached(`binance:candles:${pair}:${tf}:${want}`, ttlForTf(tf), async () => {
    const rows = await fetchJson<any[]>(
      `${BASE}/klines?symbol=${pair}&interval=${sourceSpec.native ?? source}&limit=${sourceLimit}`,
    );
    const base = rows.map(rowToCandle);
    const agg = aggregateCandles(base, spec.seconds);
    return agg.slice(-want);
  });
}

export async function binanceOrderBook(symbol: string, depth = 20): Promise<OrderBook> {
  const pair = binanceSymbol(symbol);
  if (!pair) throw new Error(`No Binance mapping for ${symbol}`);
  const d = Math.min(Math.max(depth, 5), 100);
  return cached(`binance:book:${pair}:${d}`, 3_000, async () => {
    const b = await fetchJson<any>(`${BASE}/depth?symbol=${pair}&limit=${d}`);
    return {
      bids: (b.bids as string[][]).map((r) => ({ price: Number(r[0]), size: Number(r[1]) })),
      asks: (b.asks as string[][]).map((r) => ({ price: Number(r[0]), size: Number(r[1]) })),
    };
  });
}

export async function binanceTrades(symbol: string, limit = 20): Promise<Trade[]> {
  const pair = binanceSymbol(symbol);
  if (!pair) throw new Error(`No Binance mapping for ${symbol}`);
  const l = Math.min(Math.max(limit, 5), 100);
  return cached(`binance:trades:${pair}:${l}`, 5_000, async () => {
    const rows = await fetchJson<any[]>(`${BASE}/trades?symbol=${pair}&limit=${l}`);
    return rows.map((r) => ({
      t: Number(r.time),
      price: Number(r.price),
      size: Number(r.qty),
      side: r.isBuyerMaker ? ('sell' as const) : ('buy' as const),
      venue: 'BINANCE',
    }));
  });
}