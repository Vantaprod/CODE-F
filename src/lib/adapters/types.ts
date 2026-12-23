export type AdapterKind = 'live' | 'delayed' | 'unavailable';

export type AdapterProvenance = {
  kind: AdapterKind;
  source: string;
  note?: string;
};

export type Quote = {
  symbol: string;
  last: number;
  bid: number | null;
  ask: number | null;
  change: number;
  changePct: number;
  volume: number | null;
  asOf: string;
};

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

export type OrderBookLevel = { price: number; size: number };
export type OrderBook = { bids: OrderBookLevel[]; asks: OrderBookLevel[] };

export type Trade = { t: number; price: number; size: number; side: 'buy' | 'sell'; venue: string };

export type AdapterResult<T> =
  | { ok: true;  data: T; provenance: AdapterProvenance; asOf: string }
  | { ok: false; error: string; provenance: AdapterProvenance };