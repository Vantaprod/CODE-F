'use client';

import { useEffect, useMemo, useState } from 'react';
import { Panel, Badge, ProvenanceBadge, SectionHeader, EmptyState } from '@/components/ui/primitives';
import { CandleChart } from '@/components/terminal/CandleChart';
import { OrderBookPanel } from '@/components/terminal/OrderBook';
import { INSTRUMENTS, INSTRUMENT_BY_SYMBOL, type InstrumentClass } from '@/lib/instruments';
import { useLive } from '@/lib/use-live';
import { Select } from '@/components/ui/Select';
import type { Quote, Candle, OrderBook, Trade } from '@/lib/adapters/types';
import { cn, fmtPrice, fmtPct } from '@/lib/format';

const CLASS_LABEL: Record<InstrumentClass, string> = {
  crypto: 'CRYPTO',
  fx: 'FX',
  equity: 'EQUITY',
  commodity: 'COMMODITY',
  index: 'INDEX',
};
const CLASSES: InstrumentClass[] = ['crypto', 'fx', 'equity', 'commodity', 'index'];

type TfOption = { label: string; name: string; subminute: boolean };

const TIMEFRAMES: Array<{ group: string; items: TfOption[] }> = [
  {
    group: 'Seconds',
    items: [
      { label: '1s',  name: '1 second',    subminute: true },
      { label: '5s',  name: '5 seconds',   subminute: true },
      { label: '10s', name: '10 seconds',  subminute: true },
      { label: '20s', name: '20 seconds',  subminute: true },
      { label: '30s', name: '30 seconds',  subminute: true },
      { label: '40s', name: '40 seconds',  subminute: true },
      { label: '50s', name: '50 seconds',  subminute: true },
    ],
  },
  {
    group: 'Minutes',
    items: [
      { label: '1m',  name: '1 minute',   subminute: false },
      { label: '3m',  name: '3 minutes',  subminute: false },
      { label: '5m',  name: '5 minutes',  subminute: false },
      { label: '15m', name: '15 minutes', subminute: false },
      { label: '30m', name: '30 minutes', subminute: false },
    ],
  },
  {
    group: 'Hours',
    items: [
      { label: '1h',  name: '1 hour',    subminute: false },
      { label: '2h',  name: '2 hours',   subminute: false },
      { label: '4h',  name: '4 hours',   subminute: false },
      { label: '6h',  name: '6 hours',   subminute: false },
      { label: '8h',  name: '8 hours',   subminute: false },
      { label: '12h', name: '12 hours',  subminute: false },
    ],
  },
  {
    group: 'Days',
    items: [
      { label: '1d', name: '1 day',  subminute: false },
      { label: '3d', name: '3 days', subminute: false },
    ],
  },
  {
    group: 'Weeks / Months / Years',
    items: [
      { label: '1w', name: '1 week',    subminute: false },
      { label: '1M', name: '1 month',   subminute: false },
      { label: '3M', name: '3 months',  subminute: false },
      { label: '1y', name: '1 year',    subminute: false },
    ],
  },
];

const ALL_TFS = TIMEFRAMES.flatMap((g) => g.items);

function refreshMs(tf: string): number {
  if (tf.endsWith('s')) return 2_000;
  if (tf.endsWith('m')) return 10_000;
  if (tf.endsWith('h')) return 30_000;
  return 60_000;
}

type QuotesResponse = {
  ok: true;
  results: Array<{
    symbol: string;
    ok: boolean;
    data?: Quote;
    error?: string;
    provenance?: { kind: string; source: string; note?: string };
    asOf?: string;
  }>;
};

export default function MarketsPage() {
  const [cls, setCls] = useState<InstrumentClass>('crypto');
  const [symbol, setSymbol] = useState<string>('BTCUSD');
  const [tf, setTf] = useState<string>('15m');

  const instruments = useMemo(() => INSTRUMENTS.filter((i) => i.cls === cls), [cls]);
  const instrument = INSTRUMENT_BY_SYMBOL[symbol];
  const digits = instrument?.digits ?? 2;
  const isCrypto = cls === 'crypto';

  // If the current timeframe is a second-level one and class isn't crypto, fall back.
  useEffect(() => {
    if (!isCrypto && tf.endsWith('s')) {
      setTf('15m');
    }
  }, [isCrypto, tf]);

  const watchlistUrl = useMemo(
    () => '/api/quotes?symbols=' + instruments.map((i) => i.symbol).join(','),
    [instruments],
  );
  const watchlist = useLive<QuotesResponse>(watchlistUrl, 15_000);

  const candles = useLive<Candle[]>(
    `/api/candles?symbol=${symbol}&tf=${tf}&limit=500`,
    refreshMs(tf),
  );

  const book = useLive<OrderBook>(
    `/api/orderbook?symbol=${symbol}&depth=20`,
    5_000,
  );

  const trades = useLive<Trade[]>(
    `/api/trades?symbol=${symbol}&limit=20`,
    5_000,
  );

  const quoteById = useMemo(() => {
    const m = new Map<string, Quote>();
    for (const r of watchlist.data?.results ?? []) {
      if (r.ok && r.data) m.set(r.symbol, r.data);
    }
    return m;
  }, [watchlist.data]);

  const activeQuote = quoteById.get(symbol);
  const activeProvenance = watchlist.data?.results.find((r) => r.symbol === symbol)?.provenance ?? null;

  const handleClassChange = (c: InstrumentClass) => {
    setCls(c);
    const first = INSTRUMENTS.find((i) => i.cls === c);
    if (first) setSymbol(first.symbol);
  };

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Markets"
        description="Live quotes and candles from CODE-F server-side adapters. Crypto is real-time from Binance; FX, equities, indices and commodities are indicative from Yahoo Finance and may be delayed. Not licensed market data."
        right={
          activeProvenance ? (
            <ProvenanceBadge
              p={{
                kind: activeProvenance.kind as any,
                source: activeProvenance.source,
                asOf: null,
                note: activeProvenance.note,
              }}
              showSource
            />
          ) : null
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          {CLASSES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => handleClassChange(c)}
              className={cn(
                'cf-focus border px-2 py-1 text-2xs font-semibold uppercase tracking-wider',
                cls === c
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-line bg-bg2 text-t1 hover:text-t0',
              )}
            >
              {CLASS_LABEL[c]}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <span className="cf-label">Timeframe</span>
          <Select
            value={tf}
            onChange={setTf}
            options={TIMEFRAMES.map((g) => ({
              label: g.group,
              options: g.items.map((t) => ({
                value: t.label,
                label: t.name + (t.subminute && !isCrypto ? ' (crypto only)' : ''),
                disabled: t.subminute && !isCrypto,
              })),
            }))}
            size="sm"
            ariaLabel="Candle timeframe"
            className="min-w-[160px]"
          />
          {!isCrypto ? (
            <span className="text-2xs text-t2">Sub-minute data available for crypto only.</span>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 xl:grid-cols-[280px_minmax(0,1fr)_320px]">
        <Panel
          title="Watchlist"
          subtitle={`${instruments.length} instrument(s)`}
          right={
            watchlist.loading ? <Badge tone="muted">LOADING</Badge>
            : watchlist.error ? <Badge tone="neg">UNAVAILABLE</Badge>
            : <Badge tone="accent">REAL</Badge>
          }
          density="tight"
        >
          <ul>
            {instruments.map((inst) => {
              const q = quoteById.get(inst.symbol);
              const active = inst.symbol === symbol;
              return (
                <li key={inst.symbol}>
                  <button
                    type="button"
                    onClick={() => setSymbol(inst.symbol)}
                    className={cn(
                      'cf-focus w-full border-b border-line/50 px-2 py-1.5 text-left cf-row-hover',
                      active ? 'bg-accent/10' : '',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-t0">{inst.symbol}</span>
                      <span className="cf-num text-xs text-t0">
                        {q ? fmtPrice(q.last, inst.digits) : '—'}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-2xs text-t2">
                      <span className="truncate">{inst.name}</span>
                      {q ? (
                        <span className={cn('cf-num', q.changePct >= 0 ? 'text-pos' : 'text-neg')}>
                          {fmtPct(q.changePct)}
                        </span>
                      ) : (
                        <span className="text-2xs text-t2">—</span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel
          title={instrument ? `${instrument.symbol} - ${instrument.name}` : symbol}
          subtitle={`${tf} candles`}
          right={candles.provenance ? <ProvenanceBadge p={candles.provenance} /> : null}
          bodyClassName="!p-0 !overflow-hidden"
          className="min-h-[520px]"
        >
          {candles.loading && !candles.data ? (
            <div className="flex h-full items-center justify-center text-xs text-t2">Loading candles…</div>
          ) : candles.error ? (
            <div className="p-4">
              <EmptyState title="Chart unavailable" message={candles.error} />
            </div>
          ) : candles.data && candles.data.length > 0 ? (
            <CandleChart
              key={`${symbol}-${tf}`}
              candles={candles.data}
              digits={digits}
              maPeriods={[20, 50]}
            />
          ) : (
            <div className="p-4">
              <EmptyState title="No candles" message="The adapter returned an empty series for this instrument and timeframe." />
            </div>
          )}
        </Panel>

        <div className="flex flex-col gap-3">
          <Panel
            title="Order book"
            subtitle="Level-2 depth"
            right={book.provenance ? <ProvenanceBadge p={book.provenance} /> : null}
            density="tight"
          >
            {book.loading && !book.data ? (
              <div className="py-4 text-center text-2xs text-t2">Loading depth…</div>
            ) : book.error ? (
              <EmptyState title="No depth" message={book.error} />
            ) : book.data ? (
              <OrderBookPanel book={book.data} digits={digits} symbol={symbol} />
            ) : null}
          </Panel>

          <Panel
            title="Recent trades"
            subtitle="Time and sales"
            right={trades.provenance ? <ProvenanceBadge p={trades.provenance} /> : null}
            density="tight"
          >
            {trades.loading && !trades.data ? (
              <div className="py-4 text-center text-2xs text-t2">Loading tape…</div>
            ) : trades.error ? (
              <EmptyState title="No tape" message={trades.error} />
            ) : trades.data ? (
              <ul className="space-y-[1px]">
                {trades.data.slice(0, 14).map((t, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 cf-num text-2xs">
                    <span className={t.side === 'buy' ? 'text-pos' : 'text-neg'}>
                      {t.side.toUpperCase()}
                    </span>
                    <span className="text-t0">{fmtPrice(t.price, digits)}</span>
                    <span className="text-t1">{t.size.toFixed(4)}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Panel>
        </div>
      </div>

      <Panel title="Market statistics" subtitle="From live quote" density="tight">
        {activeQuote ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div>
              <div className="cf-label">Last</div>
              <div className="cf-num text-sm text-t0">{fmtPrice(activeQuote.last, digits)}</div>
            </div>
            <div>
              <div className="cf-label">Change</div>
              <div className={cn('cf-num text-sm', activeQuote.changePct >= 0 ? 'text-pos' : 'text-neg')}>
                {fmtPct(activeQuote.changePct)}
              </div>
            </div>
            <div>
              <div className="cf-label">Bid / Ask</div>
              <div className="cf-num text-sm text-t0">
                {activeQuote.bid != null ? fmtPrice(activeQuote.bid, digits) : '—'}
                {' / '}
                {activeQuote.ask != null ? fmtPrice(activeQuote.ask, digits) : '—'}
              </div>
            </div>
            <div>
              <div className="cf-label">Volume</div>
              <div className="cf-num text-sm text-t0">
                {activeQuote.volume != null ? activeQuote.volume.toLocaleString() : '—'}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-t2">No quote for {symbol} yet.</p>
        )}
      </Panel>
    </div>
  );
}