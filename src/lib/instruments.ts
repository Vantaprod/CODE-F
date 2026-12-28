export type MarketCategory = 'crypto' | 'fx' | 'equity' | 'commodity' | 'index';
export type InstrumentClass = MarketCategory;

export type Instrument = {
  cls: InstrumentClass;
  digits: number;
  venue: string;
  id: string;
  symbol: string;
  name: string;
  category: MarketCategory;
  provider: string;
  exchange: string;
  base?: string;
  quote?: string;
  tickSize: number;
  lotSize: number;
  minOrderSize: number;
  tradingHours: string;
  orderTypes: string[];
  availability: {
    analysis: boolean;
    backtest: boolean;
    paper: boolean;
    live: boolean;
  };
  tradingStatus: 'open' | 'closed' | 'unknown';
};

function mk(
  symbol: string,
  name: string,
  category: MarketCategory,
  provider: string,
  exchange: string,
  opts?: Partial<Instrument>,
): Instrument {
  return {
    id: category + ':' + symbol,
    symbol,
    name,
    category,
    cls: category,
    digits: opts?.digits ?? (category === 'fx' ? (symbol.includes('JPY') ? 3 : 5) : 2),
    venue: opts?.venue ?? exchange,
    provider,
    exchange,
    tickSize: opts?.tickSize ?? 0.01,
    lotSize: opts?.lotSize ?? 0.0001,
    minOrderSize: opts?.minOrderSize ?? 0.0001,
    tradingHours: opts?.tradingHours ?? '24/7',
    orderTypes: opts?.orderTypes ?? ['MARKET', 'LIMIT'],
    availability: {
      analysis: true,
      backtest: true,
      paper: true,
      live: opts?.availability?.live ?? false,
      ...opts?.availability,
    },
    tradingStatus: opts?.tradingStatus ?? 'open',
    base: opts?.base,
    quote: opts?.quote,
  };
}

export const INSTRUMENTS: Instrument[] = [
  // Crypto
  mk('BTCUSD', 'Bitcoin / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'BTC', quote: 'USD', tickSize: 0.1, lotSize: 0.0001 }),
  mk('ETHUSD', 'Ethereum / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'ETH', quote: 'USD', tickSize: 0.01, lotSize: 0.001 }),
  mk('SOLUSD', 'Solana / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'SOL', quote: 'USD' }),
  mk('BNBUSD', 'BNB / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'BNB', quote: 'USD' }),
  mk('XRPUSD', 'XRP / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'XRP', quote: 'USD' }),
  mk('ADAUSD', 'Cardano / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'ADA', quote: 'USD' }),
  mk('DOGEUSD', 'Dogecoin / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'DOGE', quote: 'USD' }),
  mk('AVAXUSD', 'Avalanche / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'AVAX', quote: 'USD' }),
  mk('LINKUSD', 'Chainlink / US Dollar', 'crypto', 'binance', 'Binance Spot', { base: 'LINK', quote: 'USD' }),

  // Forex
  mk('EURUSD', 'Euro / US Dollar', 'fx', 'frankfurter', 'ECB / Interbank', { base: 'EUR', quote: 'USD', tickSize: 0.0001, lotSize: 1000, minOrderSize: 1000 }),
  mk('GBPUSD', 'British Pound / US Dollar', 'fx', 'frankfurter', 'Interbank', { base: 'GBP', quote: 'USD', tickSize: 0.0001 }),
  mk('USDJPY', 'US Dollar / Japanese Yen', 'fx', 'frankfurter', 'Interbank', { base: 'USD', quote: 'JPY', tickSize: 0.01 }),
  mk('AUDUSD', 'Australian Dollar / US Dollar', 'fx', 'frankfurter', 'Interbank', { base: 'AUD', quote: 'USD', tickSize: 0.0001 }),
  mk('USDCAD', 'US Dollar / Canadian Dollar', 'fx', 'frankfurter', 'Interbank', { base: 'USD', quote: 'CAD', tickSize: 0.0001 }),
  mk('NZDUSD', 'New Zealand Dollar / US Dollar', 'fx', 'frankfurter', 'Interbank', { base: 'NZD', quote: 'USD', tickSize: 0.0001 }),
  mk('USDCHF', 'US Dollar / Swiss Franc', 'fx', 'frankfurter', 'Interbank', { base: 'USD', quote: 'CHF', tickSize: 0.0001 }),
  mk('USDCNY', 'US Dollar / Chinese Yuan', 'fx', 'frankfurter', 'Interbank', { base: 'USD', quote: 'CNY', tickSize: 0.0001 }),
  mk('EURGBP', 'Euro / British Pound', 'fx', 'frankfurter', 'Interbank', { base: 'EUR', quote: 'GBP', tickSize: 0.0001 }),
  mk('EURJPY', 'Euro / Japanese Yen', 'fx', 'frankfurter', 'Interbank', { base: 'EUR', quote: 'JPY', tickSize: 0.01 }),
  mk('GBPJPY', 'British Pound / Japanese Yen', 'fx', 'frankfurter', 'Interbank', { base: 'GBP', quote: 'JPY', tickSize: 0.01 }),
  mk('USDNGN', 'US Dollar / Nigerian Naira', 'fx', 'frankfurter', 'Interbank', { base: 'USD', quote: 'NGN', tickSize: 0.1 }),
  mk('USDZAR', 'US Dollar / South African Rand', 'fx', 'frankfurter', 'Interbank', { base: 'USD', quote: 'ZAR', tickSize: 0.001 }),

  // Commodities
  mk('XAUUSD', 'Gold / US Dollar', 'commodity', 'yahoo', 'COMEX / Spot', { base: 'XAU', quote: 'USD', tickSize: 0.1 }),
  mk('XAGUSD', 'Silver / US Dollar', 'commodity', 'yahoo', 'COMEX / Spot', { base: 'XAG', quote: 'USD', tickSize: 0.01 }),
  mk('XPTUSD', 'Platinum / US Dollar', 'commodity', 'yahoo', 'NYMEX', { base: 'XPT', quote: 'USD', tickSize: 0.1 }),
  mk('XPDUSD', 'Palladium / US Dollar', 'commodity', 'yahoo', 'NYMEX', { base: 'XPD', quote: 'USD', tickSize: 0.1 }),
  mk('USOIL', 'WTI Crude Oil', 'commodity', 'yahoo', 'NYMEX', { base: 'CL', quote: 'USD', tickSize: 0.01 }),
  mk('UKOIL', 'Brent Crude Oil', 'commodity', 'yahoo', 'ICE', { base: 'BRN', quote: 'USD', tickSize: 0.01 }),
  mk('NATGAS', 'Natural Gas', 'commodity', 'yahoo', 'NYMEX', { tickSize: 0.001 }),
  mk('COPPER', 'Copper', 'commodity', 'yahoo', 'COMEX', { tickSize: 0.001 }),
  mk('CORN', 'Corn', 'commodity', 'yahoo', 'CBOT', { tickSize: 0.01 }),
  mk('WHEAT', 'Wheat', 'commodity', 'yahoo', 'CBOT', { tickSize: 0.01 }),

  // Indices
  mk('SPX', 'S&P 500 Index', 'index', 'yahoo', 'CBOE / US', { tickSize: 0.1, tradingHours: 'Mon-Fri 09:30-16:00 ET' }),
  mk('NDX', 'Nasdaq 100 Index', 'index', 'yahoo', 'NASDAQ', { tickSize: 0.1, tradingHours: 'Mon-Fri 09:30-16:00 ET' }),
  mk('DJI', 'Dow Jones Industrial Average', 'index', 'yahoo', 'NYSE', { tickSize: 1 }),
  mk('RUT', 'Russell 2000 Index', 'index', 'yahoo', 'CBOE', { tickSize: 0.1 }),
  mk('VIX', 'S&P 500 Volatility Index', 'index', 'yahoo', 'CBOE', { tickSize: 0.01 }),
  mk('FTSE', 'FTSE 100 Index', 'index', 'yahoo', 'LSE', { tickSize: 0.1 }),
  mk('DAX', 'DAX 40 Index', 'index', 'yahoo', 'XETRA', { tickSize: 0.1 }),
  mk('N225', 'Nikkei 225 Index', 'index', 'yahoo', 'TSE', { tickSize: 1 }),
  mk('JSE', 'JSE All Share Index', 'index', 'yahoo', 'JSE', { tickSize: 1 }),
  mk('NGX30', 'NGX 30 Index', 'index', 'yahoo', 'NGX', { tickSize: 1 }),

  // Equities (US / Europe / Asia / Africa)
  mk('AAPL', 'Apple Inc.', 'equity', 'yahoo', 'NASDAQ'),
  mk('MSFT', 'Microsoft Corp.', 'equity', 'yahoo', 'NASDAQ'),
  mk('NVDA', 'NVIDIA Corp.', 'equity', 'yahoo', 'NASDAQ'),
  mk('TSLA', 'Tesla Inc.', 'equity', 'yahoo', 'NASDAQ'),
  mk('AMZN', 'Amazon.com Inc.', 'equity', 'yahoo', 'NASDAQ'),
  mk('GOOGL', 'Alphabet Inc.', 'equity', 'yahoo', 'NASDAQ'),
  mk('META', 'Meta Platforms Inc.', 'equity', 'yahoo', 'NASDAQ'),
  mk('JPM', 'JPMorgan Chase & Co.', 'equity', 'yahoo', 'NYSE'),
  mk('XOM', 'Exxon Mobil Corp.', 'equity', 'yahoo', 'NYSE'),
  mk('JNJ', 'Johnson & Johnson', 'equity', 'yahoo', 'NYSE'),
  mk('SAP', 'SAP SE', 'equity', 'yahoo', 'XETRA'),
  mk('ASML', 'ASML Holding N.V.', 'equity', 'yahoo', 'Euronext'),
  mk('SONY', 'Sony Group Corp.', 'equity', 'yahoo', 'TSE'),
  mk('TM', 'Toyota Motor Corp.', 'equity', 'yahoo', 'TSE'),
  mk('DANGCEM', 'Dangote Cement Plc', 'equity', 'yahoo', 'NGX'),
  mk('GTCO', 'Guaranty Trust Holding Co.', 'equity', 'yahoo', 'NGX'),
  mk('MTNN', 'MTN Nigeria Communications', 'equity', 'yahoo', 'NGX'),
  mk('NESTLE', 'Nestle Nigeria Plc', 'equity', 'yahoo', 'NGX'),
];

export const INSTRUMENT_BY_SYMBOL: Record<string, Instrument> = Object.fromEntries(
  INSTRUMENTS.map((i) => [i.symbol, i]),
);

export function getInstrumentBySymbol(symbol: string): Instrument | undefined {
  return INSTRUMENT_BY_SYMBOL[symbol.toUpperCase()];
}

export function listInstruments(filter?: { category?: MarketCategory; q?: string; mode?: 'analysis' | 'backtest' | 'paper' | 'live' }): Instrument[] {
  let list = INSTRUMENTS;
  if (filter?.category) list = list.filter((i) => i.category === filter.category);
  if (filter?.mode) { const m = filter.mode; list = list.filter((i) => i.availability[m]); }
  if (filter?.q) {
    const q = filter.q.toUpperCase();
    list = list.filter((i) => i.symbol.toUpperCase().includes(q) || i.name.toUpperCase().includes(q));
  }
  return list;
}

export function availableTimeframes(symbol: string): string[] {
  const inst = INSTRUMENT_BY_SYMBOL[symbol.toUpperCase()];
  if (inst?.cls === 'crypto') {
    return ['5s', '15s', '20s', '30s', '1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M', '1y'];
  }
  return ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M', '1y'];
}
