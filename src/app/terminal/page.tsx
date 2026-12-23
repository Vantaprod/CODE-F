'use client';

import { Fragment, useEffect, useState } from 'react';
import { Panel, Badge, ProvenanceBadge, SectionHeader, EmptyState, Stat } from '@/components/ui/primitives';
import { CandleChart } from '@/components/terminal/CandleChart';
import { OrderBookPanel } from '@/components/terminal/OrderBook';
import { Select } from '@/components/ui/Select';
import { INSTRUMENTS, INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';
import { useLive } from '@/lib/use-live';
import { useMarketStream, useBookStream, useTradeStream } from '@/lib/use-market-stream';
import type { Candle } from '@/lib/adapters/types';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';

const TFS = ['1s','5s','10s','20s','30s','40s','50s','1m','3m','5m','15m','30m','1h','2h','4h','6h','8h','12h','1d','3d','1w','1M','3M','1y'];

function refreshMs(tf: string): number {
  if (tf.endsWith('s')) return 2_000;
  if (tf.endsWith('m')) return 10_000;
  if (tf.endsWith('h')) return 30_000;
  return 60_000;
}

type AccountData = {
  account: {
    id: string; name: string; currency: string;
    initial_balance: number; cash: number; peak_equity: number; realized_pnl: number;
  };
  positions: Array<{
    symbol: string; qty: number; avg_price: number;
    opened_at?: string; updated_at?: string;
  }>;
};

type ModeResponse = { mode: string };

export default function TerminalPage() {
  const [symbol, setSymbol] = useState('BTCUSD');
  const [tf, setTf] = useState('15m');
  const instrument = INSTRUMENT_BY_SYMBOL[symbol];
  const digits = instrument?.digits ?? 2;
  const isCrypto = instrument?.cls === 'crypto';

  useEffect(() => {
    if (!isCrypto && tf.endsWith('s')) setTf('15m');
  }, [isCrypto, tf]);

  // ---- account (bust forces refetch after a close) ----
  const [bust, setBust] = useState(0);
  const account = useLive<AccountData>('/api/account?b=' + bust, 8_000);
  const modeLive = useLive<ModeResponse>('/api/mode', 5_000);
  const candles = useLive<Candle[]>(`/api/candles?symbol=${symbol}&tf=${tf}&limit=500`, refreshMs(tf));

  const positions = account.data?.positions ?? [];
  const positionSymbols = positions.map((p) => p.symbol);

  // ---- streaming quotes for current symbol + all held positions ----
  const streamSymbols = Array.from(new Set([symbol, ...positionSymbols]));
  const quotesStream = useMarketStream(streamSymbols, 5000);
  const bookStream = useBookStream(symbol, 3000);
  const tradesStream = useTradeStream(symbol, 3000);

  const activeQuoteResult = quotesStream.results.find((r) => r.symbol === symbol && r.ok && r.data);
  const quote = activeQuoteResult?.data ?? null;
  const quoteProv = activeQuoteResult?.provenance ?? null;
  const mode = modeLive.data?.mode ?? 'observe';
  const modeOk = mode === 'paper';

  // ---- order ticket state ----
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('limit');
  const [quantity, setQuantity] = useState('');
  const [limitPrice, setLimitPrice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{ ok: boolean; message: string; orderId?: string } | null>(null);

  // ---- close position state ----
  const [closingSymbol, setClosingSymbol] = useState<string | null>(null);
  const [closeFeedback, setCloseFeedback] = useState<{ symbol: string; ok: boolean; message: string } | null>(null);
  const [expandedPosition, setExpandedPosition] = useState<string | null>(null);

  const qtyNum = parseFloat(quantity) || 0;
  const limitNum = parseFloat(limitPrice) || 0;
  const refPrice = orderType === 'limit' ? limitNum : (quote?.last ?? 0);
  const notional = qtyNum * refPrice;

  const quoteOk = quote != null && quote.last > 0;
  const inputOk = qtyNum > 0 && (orderType === 'market' || limitNum > 0);
  const canSubmit = modeOk && quoteOk && inputOk && !submitting;

  const modeHint = mode === 'observe' ? 'OBSERVE ONLY — change mode in the top bar to PAPER TRADING to submit.'
    : mode === 'paper' ? 'PAPER TRADING — orders route to the paper engine.'
    : mode === 'supervised' ? 'SUPERVISED LIVE requires an approval queue that is not deployed.'
    : 'AUTONOMOUS LIVE requires explicit authorisation — not granted.';

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitResult(null);
    try {
      const clientOrderId = 'ord-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      const res = await fetch('/api/orders/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientOrderId, symbol,
          side: side === 'buy' ? 'BUY' : 'SELL',
          type: orderType === 'market' ? 'MARKET' : 'LIMIT',
          qty: qtyNum,
          limitPrice: orderType === 'limit' ? limitNum : undefined,
        }),
      });
      const body = await res.json();
      if (body.ok && body.order) {
        const fill = body.fill;
        setSubmitResult({
          ok: true,
          message: fill
            ? 'Order filled: ' + fill.qty + ' ' + symbol + ' @ ' + fmtPrice(fill.price, digits) + ' (fee ' + fmtPrice(fill.fee, 2) + ')'
            : 'Order accepted — status ' + body.order.status,
          orderId: body.order.id,
        });
        setQuantity('');
      } else {
        setSubmitResult({ ok: false, message: body.error || 'Order rejected' });
      }
    } catch (e) {
      setSubmitResult({ ok: false, message: 'Request failed: ' + String(e) });
    } finally {
      setSubmitting(false);
    }
  };

  const closePosition = async (
    pos: { symbol: string; qty: number; avg_price: number },
    fraction: 1 | 0.5,
  ) => {
    if (!modeOk) return;
    setClosingSymbol(pos.symbol);
    setCloseFeedback(null);
    try {
      const closeQty = Math.abs(pos.qty * fraction);
      const closeSide: 'BUY' | 'SELL' = pos.qty > 0 ? 'SELL' : 'BUY';
      const clientOrderId = 'close-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      const res = await fetch('/api/orders/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientOrderId,
          symbol: pos.symbol,
          side: closeSide,
          type: 'MARKET',
          qty: closeQty,
        }),
      });
      const body = await res.json();
      const d = INSTRUMENT_BY_SYMBOL[pos.symbol]?.digits ?? 2;
      if (body.ok && body.order) {
        const fill = body.fill;
        let msg: string;
        if (fill) {
          const realizedDelta = pos.qty > 0
            ? fill.qty * (fill.price - pos.avg_price) - fill.fee
            : fill.qty * (pos.avg_price - fill.price) - fill.fee;
          msg =
            'Closed ' + fill.qty + ' ' + pos.symbol +
            ' @ ' + fmtPrice(fill.price, d) +
            ' · fee ' + fmtPrice(fill.fee, 2) +
            ' · P&L ' + fmtPrice(realizedDelta, 2);
        } else {
          msg = 'Close order accepted — status ' + body.order.status;
        }
        setCloseFeedback({ symbol: pos.symbol, ok: true, message: msg });
        setBust((b) => b + 1);
      } else {
        setCloseFeedback({ symbol: pos.symbol, ok: false, message: body.error || 'Close rejected' });
      }
    } catch (e) {
      setCloseFeedback({ symbol: pos.symbol, ok: false, message: String(e) });
    } finally {
      setClosingSymbol((cur) => (cur === pos.symbol ? null : cur));
      setTimeout(() => setCloseFeedback((cur) => (cur && cur.symbol === pos.symbol ? null : cur)), 6000);
    }
  };

  const acct = account.data?.account;
  const posForSymbol = positions.find((p) => p.symbol === symbol);
  const equityApprox = acct ? acct.cash + positions.reduce((s, p) => {
    const livePrice = quotesStream.results.find((r) => r.symbol === p.symbol && r.ok && r.data)?.data?.last;
    return s + p.qty * (livePrice ?? p.avg_price);
  }, 0) : 0;

  const tfOptions = TFS.map((t) => ({
    value: t,
    label: t + (t.endsWith('s') && !isCrypto ? ' (crypto only)' : ''),
    disabled: t.endsWith('s') && !isCrypto,
  }));

  const transportLabel = quotesStream.transport === 'ws' ? 'WS LIVE'
    : quotesStream.transport === 'sse' ? 'SSE LIVE'
    : quotesStream.transport === 'poll' ? 'POLLED'
    : 'CONNECTING';
  const transportTone = quotesStream.transport === 'ws' ? 'accent' : quotesStream.transport === 'sse' ? 'accent' : 'warn';

  const bookTransport = bookStream.transport === 'ws' ? 'WS' : bookStream.transport === 'poll' ? 'POLL' : 'OFF';
  const tradesTransport = tradesStream.transport === 'ws' ? 'WS' : tradesStream.transport === 'poll' ? 'POLL' : 'OFF';

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Trading Terminal"
        description="Live market data over WebSocket. Order submission enabled in PAPER TRADING mode — routes through the fail-closed risk engine to the paper broker. Close any open position with 100% or 50% of its size; closed positions realise P&L to the paper account."
        right={
          <div className="flex items-center gap-2">
            <Badge tone={transportTone}>{transportLabel}</Badge>
            {quoteProv ? <ProvenanceBadge p={{ kind: quoteProv.kind as any, source: quoteProv.source, asOf: null, note: quoteProv.note }} showSource /> : null}
          </div>
        }
      />

      {acct ? (
        <Panel title="Paper account" subtitle={acct.name + ' · ' + acct.id} density="tight">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Stat label="Cash" value={fmtPrice(acct.cash, 2)} unit={acct.currency} />
            <Stat label="Equity (approx)" value={fmtPrice(equityApprox, 2)} unit={acct.currency} hint="cash + live mark" />
            <Stat label="Realised P&L" value={fmtPrice(acct.realized_pnl, 2)} unit={acct.currency} tone={acct.realized_pnl >= 0 ? 'pos' : 'neg'} />
            <Stat label="Positions" value={String(positions.length)} />
            <Stat label="Peak equity" value={fmtPrice(acct.peak_equity, 2)} unit={acct.currency} />
          </div>
        </Panel>
      ) : null}

      <div className="grid gap-3 xl:grid-cols-[240px_minmax(0,1fr)_320px]">
        <Panel title="Instruments" subtitle={`${INSTRUMENTS.length} instruments`} density="tight">
          <ul>
            {INSTRUMENTS.map((i) => {
              const active = i.symbol === symbol;
              return (
                <li key={i.symbol}>
                  <button
                    type="button"
                    onClick={() => setSymbol(i.symbol)}
                    className={cn('cf-focus w-full border-b border-line/50 px-2 py-1 text-left cf-row-hover', active ? 'bg-accent/10' : '')}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-t0">{i.symbol}</span>
                      <span className="text-2xs text-t2">{i.cls.toUpperCase()}</span>
                    </div>
                    <div className="text-2xs text-t2 truncate">{i.name}</div>
                  </button>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel
          title={instrument ? `${instrument.symbol} -- ${instrument.name}` : symbol}
          subtitle={`${tf} candles -- wheel zoom, drag pan, double-click reset`}
          right={
            <div className="flex items-center gap-2">
              {candles.provenance ? <ProvenanceBadge p={candles.provenance} /> : null}
              <Select value={tf} onChange={setTf} options={tfOptions} size="xs" ariaLabel="Timeframe" className="min-w-[90px]" />
            </div>
          }
          bodyClassName="!p-0 !overflow-hidden"
          className="min-h-[380px]"
        >
          {candles.loading && !candles.data ? (
            <div className="flex h-full items-center justify-center text-xs text-t2">Loading candles...</div>
          ) : candles.error ? (
            <div className="p-4"><EmptyState title="Chart unavailable" message={candles.error} /></div>
          ) : candles.data && candles.data.length > 0 ? (
            <CandleChart key={`${symbol}-${tf}`} candles={candles.data} digits={digits} />
          ) : (
            <div className="p-4"><EmptyState title="No candles" message="Empty series from adapter." /></div>
          )}
        </Panel>

        <Panel title="Order ticket" subtitle={modeHint} density="tight">
          <div className="space-y-2">
            <div className="flex gap-1">
              {(['buy','sell'] as const).map((s) => (
                <button key={s} type="button" onClick={() => setSide(s)}
                  className={cn('cf-focus flex-1 border px-2 py-1 text-2xs font-semibold uppercase tracking-wider',
                    side === s ? (s === 'buy' ? 'border-pos bg-pos/10 text-pos' : 'border-neg bg-neg/10 text-neg') : 'border-line bg-bg2 text-t1 hover:text-t0')}>
                  {s}
                </button>
              ))}
            </div>
            <div>
              <label className="cf-label">Type</label>
              <Select value={orderType} onChange={(v) => setOrderType(v as 'market' | 'limit')}
                options={[{ value: 'limit', label: 'LIMIT' }, { value: 'market', label: 'MARKET' }]}
                size="sm" className="mt-1 w-full" ariaLabel="Order type" />
            </div>
            {orderType === 'limit' ? (
              <div>
                <label className="cf-label">Limit price</label>
                <input type="number" step="any" value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)}
                  placeholder={quote ? fmtPrice(quote.last, digits) : '—'}
                  className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0" />
              </div>
            ) : null}
            <div>
              <label className="cf-label">Quantity</label>
              <input type="number" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)}
                placeholder="0.00"
                className="cf-focus mt-1 w-full border border-line bg-bg2 px-2 py-1 cf-num text-xs text-t0" />
            </div>
            <dl className="grid grid-cols-2 gap-x-2 gap-y-1 border-t border-line pt-2 text-2xs">
              <dt className="cf-label">Reference</dt>
              <dd className="cf-num text-right text-t1">{fmtPrice(refPrice, digits)}</dd>
              <dt className="cf-label">Notional</dt>
              <dd className="cf-num text-right text-t1">{fmtPrice(notional, 2)}</dd>
              {posForSymbol ? (
                <>
                  <dt className="cf-label">Current position</dt>
                  <dd className="cf-num text-right text-t1">{posForSymbol.qty} @ {fmtPrice(posForSymbol.avg_price, digits)}</dd>
                </>
              ) : null}
            </dl>

            <button type="button" disabled={!canSubmit} onClick={handleSubmit}
              className={cn('w-full px-2 py-2 text-2xs font-semibold uppercase tracking-wider border',
                canSubmit ? 'border-accent bg-accent/10 text-accent hover:bg-accent/20' : 'cursor-not-allowed border-line bg-bg1 text-t2')}
              title={!modeOk ? modeHint : !quoteOk ? 'No live quote' : !inputOk ? 'Enter quantity and price' : 'Submit paper order'}>
              {submitting ? 'SUBMITTING...' : modeOk ? 'SUBMIT PAPER ORDER' : 'SUBMIT — ' + mode.toUpperCase()}
            </button>

            {!modeOk ? <p className="text-2xs text-warn">{modeHint}</p> : null}
            <p className="text-2xs text-t2">Server-side risk engine evaluates every order against persisted limits. Nothing is sent to a live broker.</p>

            {submitResult ? (
              <div className={cn('border px-2 py-1.5 text-2xs',
                submitResult.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
                <div className="font-semibold">{submitResult.ok ? 'ORDER ACCEPTED' : 'ORDER REJECTED'}</div>
                <div className="mt-0.5">{submitResult.message}</div>
                {submitResult.orderId ? <div className="cf-num mt-0.5 text-t2">order {submitResult.orderId}</div> : null}
              </div>
            ) : null}
          </div>
        </Panel>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel
          title="Order book"
          subtitle="Level-2 depth"
          right={
            <div className="flex items-center gap-2">
              <Badge tone={bookTransport === 'WS' ? 'accent' : 'muted'}>{bookTransport}</Badge>
              {bookStream.provenance ? <ProvenanceBadge p={{ kind: bookStream.provenance.kind as any, source: bookStream.provenance.source, asOf: null, note: bookStream.provenance.note }} /> : null}
            </div>
          }
          density="tight"
        >
          {bookStream.data ? (
            <OrderBookPanel book={bookStream.data} digits={digits} symbol={symbol} />
          ) : bookStream.error ? (
            <EmptyState title="No depth" message={bookStream.error} />
          ) : (
            <div className="py-4 text-center text-2xs text-t2">Loading...</div>
          )}
        </Panel>

        <Panel
          title="Recent trades"
          subtitle="Time and sales"
          right={
            <div className="flex items-center gap-2">
              <Badge tone={tradesTransport === 'WS' ? 'accent' : 'muted'}>{tradesTransport}</Badge>
              {tradesStream.provenance ? <ProvenanceBadge p={{ kind: tradesStream.provenance.kind as any, source: tradesStream.provenance.source, asOf: null, note: tradesStream.provenance.note }} /> : null}
            </div>
          }
          density="tight"
        >
          {tradesStream.data.length > 0 ? (
            <ul className="space-y-[1px]">
              {tradesStream.data.slice(0, 14).map((t, i) => (
                <li key={i} className="flex items-center justify-between gap-2 cf-num text-2xs">
                  <span className={t.side === 'buy' ? 'text-pos' : 'text-neg'}>{t.side.toUpperCase()}</span>
                  <span className="text-t0">{fmtPrice(t.price, digits)}</span>
                  <span className="text-t1">{t.size.toFixed(4)}</span>
                </li>
              ))}
            </ul>
          ) : tradesStream.error ? (
            <EmptyState title="No tape" message={tradesStream.error} />
          ) : (
            <div className="py-4 text-center text-2xs text-t2">Loading...</div>
          )}
        </Panel>
      </div>

      <Panel
        title="Open positions"
        subtitle={positions.length === 0 ? 'No positions' : `${positions.length} position(s) · click symbol to expand · close 100% or 50%`}
        density="tight"
      >
        {closeFeedback ? (
          <div className={cn(
            'mb-2 border px-2 py-1.5 text-2xs',
            closeFeedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg',
          )}>
            <span className="font-semibold">{closeFeedback.symbol}: </span>
            <span>{closeFeedback.message}</span>
          </div>
        ) : null}

        {positions.length === 0 ? (
          <p className="text-xs text-t2">
            No positions. Submit a paper order in PAPER TRADING mode to open one.
            {!modeOk ? ' Current mode is ' + mode.toUpperCase() + ' — switch to PAPER TRADING to close positions.' : ''}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                  <th className="cf-label px-2 py-1.5 text-right">Qty</th>
                  <th className="cf-label px-2 py-1.5 text-right">Avg Price</th>
                  <th className="cf-label px-2 py-1.5 text-right">Mark (live)</th>
                  <th className="cf-label px-2 py-1.5 text-right">Unrealised P&L</th>
                  <th className="cf-label px-2 py-1.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((p) => {
                  const d = INSTRUMENT_BY_SYMBOL[p.symbol]?.digits ?? 2;
                  const liveQ = quotesStream.results.find((r) => r.symbol === p.symbol && r.ok && r.data)?.data?.last;
                  const mark = liveQ ?? p.avg_price;
                  const costBasis = p.qty * p.avg_price;
                  const marketValue = p.qty * mark;
                  const unreal = marketValue - costBasis;
                  const unrealPct = costBasis > 0 ? (unreal / costBasis) * 100 : 0;
                  const isExpanded = expandedPosition === p.symbol;
                  const isClosing = closingSymbol === p.symbol;
                  return (
                    <Fragment key={p.symbol}>
                      <tr className="border-b border-line/60">
                        <td className="px-2 py-1">
                          <button
                            type="button"
                            onClick={() => setExpandedPosition(isExpanded ? null : p.symbol)}
                            className="cf-focus flex items-center gap-1 font-semibold text-t0 hover:text-accent"
                            aria-expanded={isExpanded}
                          >
                            <span className="text-2xs">{isExpanded ? '▾' : '▸'}</span>
                            <span>{p.symbol}</span>
                          </button>
                        </td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{p.qty}</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(p.avg_price, d)}</td>
                        <td className="px-2 py-1 cf-num text-right text-t0">
                          {fmtPrice(mark, d)}
                          {!liveQ ? <span className="ml-1 text-2xs text-warn">stale</span> : null}
                        </td>
                        <td className={cn('px-2 py-1 cf-num text-right', unreal >= 0 ? 'text-pos' : 'text-neg')}>
                          {fmtPrice(unreal, 2)}
                          <span className="ml-1 text-2xs">({fmtPct(unrealPct)})</span>
                        </td>
                        <td className="px-2 py-1 text-right">
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              disabled={isClosing || !modeOk}
                              onClick={() => closePosition(p, 1)}
                              className="cf-focus border border-neg/60 bg-neg/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-neg hover:bg-neg/20 disabled:cursor-not-allowed disabled:opacity-40"
                              title={!modeOk ? 'PAPER mode required to close' : 'Close 100% of position via MARKET order'}
                            >
                              {isClosing ? '…' : 'CLOSE 100%'}
                            </button>
                            <button
                              type="button"
                              disabled={isClosing || !modeOk}
                              onClick={() => closePosition(p, 0.5)}
                              className="cf-focus border border-line bg-bg2 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0 disabled:cursor-not-allowed disabled:opacity-40"
                              title={!modeOk ? 'PAPER mode required to close' : 'Close 50% of position via MARKET order'}
                            >
                              50%
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded ? (
                        <tr className="border-b border-line/60 bg-bg1">
                          <td colSpan={6} className="px-3 py-2">
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-2xs md:grid-cols-3">
                              <div><span className="cf-label">Name: </span><span className="text-t1">{INSTRUMENT_BY_SYMBOL[p.symbol]?.name ?? '—'}</span></div>
                              <div><span className="cf-label">Class: </span><span className="text-t1">{INSTRUMENT_BY_SYMBOL[p.symbol]?.cls.toUpperCase() ?? '—'}</span></div>
                              <div><span className="cf-label">Venue: </span><span className="text-t1">{INSTRUMENT_BY_SYMBOL[p.symbol]?.venue ?? '—'}</span></div>
                              <div><span className="cf-label">Opened: </span><span className="cf-num text-t1">{p.opened_at ? fmtTime(p.opened_at) : '—'}</span></div>
                              <div><span className="cf-label">Cost basis: </span><span className="cf-num text-t1">{fmtPrice(costBasis, 2)}</span></div>
                              <div><span className="cf-label">Market value: </span><span className="cf-num text-t1">{fmtPrice(marketValue, 2)}</span></div>
                              <div><span className="cf-label">Unrealised: </span><span className={cn('cf-num', unreal >= 0 ? 'text-pos' : 'text-neg')}>{fmtPrice(unreal, 2)} ({fmtPct(unrealPct)})</span></div>
                              <div><span className="cf-label">Mark source: </span><span className="text-t1">{liveQ ? 'streaming (' + quotesStream.transport.toUpperCase() + ')' : 'avg_price (stale)'}</span></div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}