export type InstrumentClass = 'crypto' | 'fx' | 'equity' | 'commodity' | 'index';

export type Instrument = {
  symbol: string;
  name: string;
  cls: InstrumentClass;
  venue: string;
  digits: number;
};

export const INSTRUMENTS: Instrument[] = [
  // Crypto -- Binance spot (live)
  { symbol: 'BTCUSD', name: 'Bitcoin',            cls: 'crypto',    venue: 'BINANCE', digits: 1 },
  { symbol: 'ETHUSD', name: 'Ethereum',           cls: 'crypto',    venue: 'BINANCE', digits: 2 },
  { symbol: 'SOLUSD', name: 'Solana',             cls: 'crypto',    venue: 'BINANCE', digits: 2 },
  { symbol: 'BNBUSD', name: 'BNB',                cls: 'crypto',    venue: 'BINANCE', digits: 2 },
  { symbol: 'XRPUSD', name: 'XRP',                cls: 'crypto',    venue: 'BINANCE', digits: 4 },

  // FX -- Yahoo Finance indicative (delayed)
  { symbol: 'EURUSD', name: 'Euro / US Dollar',       cls: 'fx', venue: 'YAHOO', digits: 5 },
  { symbol: 'GBPUSD', name: 'Sterling / US Dollar',   cls: 'fx', venue: 'YAHOO', digits: 5 },
  { symbol: 'USDJPY', name: 'US Dollar / Yen',        cls: 'fx', venue: 'YAHOO', digits: 3 },
  { symbol: 'AUDUSD', name: 'Australian / US Dollar', cls: 'fx', venue: 'YAHOO', digits: 5 },
  { symbol: 'USDCHF', name: 'US Dollar / Franc',      cls: 'fx', venue: 'YAHOO', digits: 5 },
  { symbol: 'USDCAD', name: 'US Dollar / Canadian',   cls: 'fx', venue: 'YAHOO', digits: 5 },
  { symbol: 'NZDUSD', name: 'NZ Dollar / US Dollar',  cls: 'fx', venue: 'YAHOO', digits: 5 },

  // Equities -- Yahoo Finance indicative (delayed)
  { symbol: 'AAPL', name: 'Apple Inc.',           cls: 'equity', venue: 'YAHOO', digits: 2 },
  { symbol: 'NVDA', name: 'NVIDIA Corp.',         cls: 'equity', venue: 'YAHOO', digits: 2 },
  { symbol: 'MSFT', name: 'Microsoft Corp.',      cls: 'equity', venue: 'YAHOO', digits: 2 },
  { symbol: 'GOOGL', name: 'Alphabet Inc.',       cls: 'equity', venue: 'YAHOO', digits: 2 },
  { symbol: 'AMZN', name: 'Amazon.com Inc.',      cls: 'equity', venue: 'YAHOO', digits: 2 },
  { symbol: 'TSLA', name: 'Tesla Inc.',           cls: 'equity', venue: 'YAHOO', digits: 2 },
  { symbol: 'META', name: 'Meta Platforms Inc.',  cls: 'equity', venue: 'YAHOO', digits: 2 },
  { symbol: 'JPM',  name: 'JPMorgan Chase & Co.', cls: 'equity', venue: 'YAHOO', digits: 2 },

  // Commodities -- Yahoo Finance futures proxies (delayed)
  { symbol: 'XAUUSD', name: 'Gold Futures (COMEX)',    cls: 'commodity', venue: 'YAHOO', digits: 2 },
  { symbol: 'XAGUSD', name: 'Silver Futures (COMEX)',  cls: 'commodity', venue: 'YAHOO', digits: 3 },
  { symbol: 'WTI',    name: 'Crude Oil WTI (NYMEX)',   cls: 'commodity', venue: 'YAHOO', digits: 2 },
  { symbol: 'BRENT',  name: 'Brent Crude (ICE)',       cls: 'commodity', venue: 'YAHOO', digits: 2 },
  { symbol: 'NATGAS', name: 'Natural Gas (NYMEX)',     cls: 'commodity', venue: 'YAHOO', digits: 3 },

  // Indices -- Yahoo Finance indicative (delayed)
  { symbol: 'SPX',  name: 'S&P 500 Index',          cls: 'index', venue: 'YAHOO', digits: 2 },
  { symbol: 'NDX',  name: 'Nasdaq 100 Index',       cls: 'index', venue: 'YAHOO', digits: 2 },
  { symbol: 'DJI',  name: 'Dow Jones Industrial',   cls: 'index', venue: 'YAHOO', digits: 2 },
  { symbol: 'VIX',  name: 'CBOE Volatility Index',  cls: 'index', venue: 'YAHOO', digits: 2 },
  { symbol: 'FTSE', name: 'FTSE 100 Index',         cls: 'index', venue: 'YAHOO', digits: 2 },
  { symbol: 'DAX',  name: 'DAX Index',              cls: 'index', venue: 'YAHOO', digits: 2 },
  { symbol: 'NKY',  name: 'Nikkei 225',             cls: 'index', venue: 'YAHOO', digits: 2 },
  { symbol: 'HSI',  name: 'Hang Seng Index',        cls: 'index', venue: 'YAHOO', digits: 2 },
];

export const INSTRUMENT_BY_SYMBOL: Record<string, Instrument> = Object.fromEntries(
  INSTRUMENTS.map((i) => [i.symbol, i]),
);