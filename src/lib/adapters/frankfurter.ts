import { cached } from '@/lib/cache';
import type { Quote } from './types';

const PAIRS: Array<{ symbol: string; to: string; invert: boolean }> = [
  { symbol: 'EURUSD', to: 'EUR', invert: true  },
  { symbol: 'GBPUSD', to: 'GBP', invert: true  },
  { symbol: 'USDJPY', to: 'JPY', invert: false },
];

async function fetchLatest(): Promise<{ date: string; rates: Record<string, number> }> {
  const res = await fetch('https://api.frankfurter.app/latest?from=USD&to=EUR,GBP,JPY', {
    headers: { 'User-Agent': 'CODE-F/1.0' },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Frankfurter ${res.status}`);
  return res.json();
}

export async function frankfurterQuote(symbol: string): Promise<Quote> {
  const pair = PAIRS.find((p) => p.symbol === symbol);
  if (!pair) throw new Error(`No Frankfurter mapping for ${symbol}`);
  return cached(`frankfurter:quote:${symbol}`, 6 * 3600_000, async () => {
    const data = await fetchLatest();
    const raw = Number(data.rates[pair.to]);
    if (!Number.isFinite(raw) || raw <= 0) throw new Error('Frankfurter: bad rate');
    const last = pair.invert ? 1 / raw : raw;
    return {
      symbol,
      last,
      bid: null,
      ask: null,
      change: 0,
      changePct: 0,
      volume: null,
      asOf: new Date(data.date + 'T16:00:00Z').toISOString(),
    };
  });
}