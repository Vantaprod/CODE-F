import type {
  Quote, Candle, OrderBook, Trade, AdapterResult, AdapterProvenance,
} from './types';
import {
  binanceSymbol, binanceQuote, binanceCandles, binanceOrderBook, binanceTrades,
} from './binance';
import { yahooSymbol, yahooQuote, yahooCandles } from './yahoo';
import { frankfurterQuote } from './frankfurter';

export const PROV_BINANCE: AdapterProvenance = {
  kind: 'live',
  source: 'Binance public API',
  note: 'Real-time spot market. Crypto pairs priced in USDT.',
};
export const PROV_YAHOO: AdapterProvenance = {
  kind: 'delayed',
  source: 'Yahoo Finance (unofficial)',
  note: 'Indicative pricing. Not licensed data. May be delayed.',
};
export const PROV_FRANKFURTER: AdapterProvenance = {
  kind: 'delayed',
  source: 'ECB via Frankfurter',
  note: 'Reference rate, published once per business day at 16:00 CET.',
};
export const PROV_NONE: AdapterProvenance = {
  kind: 'unavailable',
  source: 'no adapter',
};

function isCrypto(symbol: string) { return binanceSymbol(symbol) !== null; }

export async function getQuote(symbol: string): Promise<AdapterResult<Quote>> {
  if (isCrypto(symbol)) {
    try {
      const data = await binanceQuote(symbol);
      return { ok: true, data, provenance: PROV_BINANCE, asOf: data.asOf };
    } catch (e) {
      return { ok: false, error: String(e), provenance: PROV_BINANCE };
    }
  }
  if (yahooSymbol(symbol)) {
    try {
      const data = await yahooQuote(symbol);
      return { ok: true, data, provenance: PROV_YAHOO, asOf: data.asOf };
    } catch (e) {
      try {
        const data = await frankfurterQuote(symbol);
        return { ok: true, data, provenance: PROV_FRANKFURTER, asOf: data.asOf };
      } catch {
        return { ok: false, error: String(e), provenance: PROV_YAHOO };
      }
    }
  }
  return { ok: false, error: `No adapter for ${symbol}`, provenance: PROV_NONE };
}

export async function getCandles(symbol: string, tf: string, limit: number): Promise<AdapterResult<Candle[]>> {
  if (isCrypto(symbol)) {
    try {
      const data = await binanceCandles(symbol, tf, limit);
      return { ok: true, data, provenance: PROV_BINANCE, asOf: new Date().toISOString() };
    } catch (e) {
      return { ok: false, error: String(e), provenance: PROV_BINANCE };
    }
  }
  if (yahooSymbol(symbol)) {
    try {
      const data = await yahooCandles(symbol, tf, limit);
      return { ok: true, data, provenance: PROV_YAHOO, asOf: new Date().toISOString() };
    } catch (e) {
      return { ok: false, error: String(e), provenance: PROV_YAHOO };
    }
  }
  return { ok: false, error: `No adapter for ${symbol}`, provenance: PROV_NONE };
}

export async function getOrderBook(symbol: string, depth = 20): Promise<AdapterResult<OrderBook>> {
  if (isCrypto(symbol)) {
    try {
      const data = await binanceOrderBook(symbol, depth);
      return { ok: true, data, provenance: PROV_BINANCE, asOf: new Date().toISOString() };
    } catch (e) {
      return { ok: false, error: String(e), provenance: PROV_BINANCE };
    }
  }
  return {
    ok: false,
    error: 'Level-2 order book not available from current adapter for this instrument. Requires licensed market depth feed.',
    provenance: PROV_NONE,
  };
}

export async function getTrades(symbol: string, limit = 20): Promise<AdapterResult<Trade[]>> {
  if (isCrypto(symbol)) {
    try {
      const data = await binanceTrades(symbol, limit);
      return { ok: true, data, provenance: PROV_BINANCE, asOf: new Date().toISOString() };
    } catch (e) {
      return { ok: false, error: String(e), provenance: PROV_BINANCE };
    }
  }
  return {
    ok: false,
    error: 'Time-and-sales not available from current adapter for this instrument. Requires licensed tick stream.',
    provenance: PROV_NONE,
  };
}