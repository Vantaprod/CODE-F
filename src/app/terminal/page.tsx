'use client';

import { useEffect, useRef, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { Dropdown } from '@/components/ui/Dropdown';
import { cn, fmtPrice, fmtPct } from '@/lib/format';
import { INSTRUMENTS, INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';

type Candle = { t?: any; time?: any; o: number; h: number; l: number; c: number; v?: number };
type Quote = { symbol: string; last: number; changePct?: number };
type OrderBook = { bids?: any[]; asks?: any[]; bidsList?: any[]; asksList?: any[] };

const LAYOUTS = ['Default', 'Scalping', 'Swing', 'Multi-Chart'] as const;

function availableTimeframes(symbol: string): string[] {
  const inst = INSTRUMENT_BY_SYMBOL[symbol];
  if (inst?.cls === 'crypto') {
    return ['5s', '15s', '20s', '30s', '1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M', '1y'];
  }
  return ['1m', '5m', '15m', '30m', '1h', '4h', '1d', '1w', '1M', '1y'];
}

async function getJson(url: string): Promise<any> {
  try { const r = await fetch(url, { cache: 'no-store' }); return await r.json(); } catch { return null; }
}

function ChartSvg({ candles, showSma, showBB, digits }: { candles: Candle[]; showSma: boolean; showBB: boolean; digits: number }) {
  const W = 760, H = 320, PAD = 24;
  const data = candles.slice(-120);
  if (data.length < 2) return <div className="flex h-56 items-center justify-center text-xs text-t2">Waiting for candles...</div>;
  const closes = data.map((c) => c.c);
  const sma20 = closes.map((_, i) => {
    if (i < 19) return null;
    let s = 0; for (let j = i - 19; j <= i; j++) s += closes[j];
    return s / 20;
  });
  const bb = closes.map((_, i) => {
    if (i < 19) return null;
    let s = 0; for (let j = i - 19; j <= i; j++) s += closes[j];
    const mean = s / 20;
    let v = 0; for (let j = i - 19; j <= i; j++) v += (closes[j] - mean) ** 2;
    const sd = Math.sqrt(v / 20);
    return { u: mean + 2 * sd, l: mean - 2 * sd };
  });

  const vals: number[] = [];
  data.forEach((c) => { vals.push(c.h, c.l); });
  if (showSma) sma20.forEach((s) => s != null && vals.push(s));
  if (showBB) bb.forEach((b) => b && vals.push(b.u, b.l));
  const max = Math.max(...vals), min = Math.min(...vals);
  const span = max - min || 1;
  const y = (p: number) => H - PAD - ((p - min) / span) * (H - PAD * 2);
  const cw = (W - PAD * 2) / data.length;
  const bodyW = Math.max(2, cw * 0.65);

  const pathOf = (arr: (number | null)[]) => arr
    .map((v, i) => v == null ? null : (PAD + i * cw + cw / 2).toFixed(1) + ',' + y(v).toFixed(1))
    .filter((x) => x != null).join(' ');

  return (
    <svg viewBox={'0 0 ' + W + ' ' + H} className="w-full">
      <line x1={PAD} y1={y(max)} x2={W - PAD} y2={y(max)} stroke="#1e335c" strokeWidth="1" />
      <line x1={PAD} y1={y(min)} x2={W - PAD} y2={y(min)} stroke="#1e335c" strokeWidth="1" />
      <text x={PAD + 2} y={y(max) - 4} fontSize="10" fill="#94a3b8">{fmtPrice(max, digits)}</text>
      <text x={PAD + 2} y={y(min) + 12} fontSize="10" fill="#94a3b8">{fmtPrice(min, digits)}</text>

      {showBB ? bb.map((b, i) => b && (
        <g key={'bb-' + i}>
          <line x1={PAD + i * cw + cw / 2} y1={y(b.u)} x2={PAD + i * cw + cw / 2} y2={y(b.l)} stroke="#a855f7" strokeWidth="0.5" opacity="0.3" />
        </g>
      )) : null}

      {showBB && bb.filter(Boolean).length > 2 ? (
        <>
          <polyline points={pathOf(bb.map((b) => b?.u ?? null))} fill="none" stroke="#a855f7" strokeWidth="1" opacity="0.6" />
          <polyline points={pathOf(bb.map((b) => b?.l ?? null))} fill="none" stroke="#a855f7" strokeWidth="1" opacity="0.6" />
        </>
      ) : null}

      {showSma ? <polyline points={pathOf(sma20)} fill="none" stroke="#38bdf8" strokeWidth="1.5" /> : null}

      {data.map((c, i) => {
        const x = PAD + i * cw + cw / 2;
        const up = c.c >= c.o;
        const color = up ? '#22c55e' : '#ef4444';
        const top = Math.min(y(c.o), y(c.c));
        const h = Math.max(1, Math.abs(y(c.c) - y(c.o)));
        return (
          <g key={i}>
            <line x1={x} y1={y(c.h)} x2={x} y2={y(c.l)} stroke={color} strokeWidth="1" />
            <rect x={x - bodyW / 2} y={top} width={bodyW} height={h} fill={color} />
          </g>
        );
      })}
    </svg>
  );
}

const SYMBOL_OPTIONS = INSTRUMENTS.map((i) => ({
  value: i.symbol,
  label: i.symbol + ' - ' + i.name,
  sublabel: i.cls,
}));

const SYMBOL2_OPTIONS = INSTRUMENTS.slice(0, 20).map((i) => ({
  value: i.symbol,
  label: i.symbol,
  sublabel: i.cls,
}));

export default function TerminalPage() {
  const [symbol, setSymbol] = useState('BTCUSD');
  const [tf, setTf] = useState('1h');
  const [layout, setLayout] = useState<(typeof LAYOUTS)[number]>('Default');
  const [showSma, setShowSma] = useState(true);
  const [showBB, setShowBB] = useState(false);
  const [multiChart, setMultiChart] = useState(false);
  const [symbol2, setSymbol2] = useState('ETHUSD');

  const [candles, setCandles] = useState<Candle[]>([]);
  const [candles2, setCandles2] = useState<Candle[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [orderBook, setOrderBook] = useState<OrderBook | null>(null);

  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [qty, setQty] = useState('0.01');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [tif, setTif] = useState<'GTC' | 'IOC' | 'FOK'>('GTC');
  const [submitting, setSubmitting] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [positions, setPositions] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [trades, setTrades] = useState<any[]>([]);
  const [tab, setTab] = useState<'positions' | 'orders' | 'history'>('positions');

  const [leftW, setLeftW] = useState(280);
  const [rightW, setRightW] = useState(300);
  const dragRef = useRef<{ side: 'left' | 'right'; startX: number; startW: number } | null>(null);

  const inst = INSTRUMENT_BY_SYMBOL[symbol];
  const digits = inst?.digits ?? 2;
  const tfs = availableTimeframes(symbol);

  useEffect(() => {
    if (!tfs.includes(tf)) {
      setTf(tfs.includes('1h') ? '1h' : tfs[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  const load = async () => {
    const c = await getJson('/api/candles?symbol=' + symbol + '&tf=' + tf + '&limit=200');
    const arr = c?.data?.candles ?? c?.candles ?? c?.data ?? [];
    setCandles(Array.isArray(arr) ? arr : []);
    if (multiChart) {
      const c2 = await getJson('/api/candles?symbol=' + symbol2 + '&tf=' + tf + '&limit=200');
      const arr2 = c2?.data?.candles ?? c2?.candles ?? c2?.data ?? [];
      setCandles2(Array.isArray(arr2) ? arr2 : []);
    }
    const q = await getJson('/api/quotes?symbols=' + symbol);
    const qlist = Array.isArray(q) ? q : (q?.data ?? q?.quotes ?? []);
    if (Array.isArray(qlist) && qlist[0]) setQuote(qlist.find((x: any) => x.symbol === symbol) ?? qlist[0]);
    const ob = await getJson('/api/orderbook?symbol=' + symbol);
    setOrderBook(ob?.data ?? ob ?? null);
    const acct = await getJson('/api/account');
    setPositions(acct?.data?.positions ?? acct?.positions ?? []);
    setOrders(acct?.data?.orders ?? acct?.orders ?? []);
    const tr = await getJson('/api/trades');
    const trArr = tr?.data?.trades ?? tr?.trades ?? (Array.isArray(tr?.data) ? tr.data : []);
    setTrades(Array.isArray(trArr) ? trArr : []);
  };

  useEffect(() => { load(); const t = setInterval(load, 2000); return () => clearInterval(t); }, [symbol, tf, multiChart, symbol2]);

  useEffect(() => {
    const mm = (e: MouseEvent) => {
      if (!dragRef.current) return;
      const { side: sd, startX, startW } = dragRef.current;
      const dx = e.clientX - startX;
      if (sd === 'left') setLeftW(Math.max(220, Math.min(480, startW + dx)));
      else setRightW(Math.max(220, Math.min(480, startW - dx)));
    };
    const mu = () => { dragRef.current = null; };
    window.addEventListener('mousemove', mm);
    window.addEventListener('mouseup', mu);
    return () => { window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', mu); };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderFeedback(null);
    const q = Number(qty);
    if (!q || q <= 0) { setOrderFeedback({ ok: false, message: 'Quantity must be > 0' }); return; }
    setSubmitting(true);
    try {
      const clientOrderId = 'web-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      const body: any = {
        clientOrderId,
        symbol,
        side: side.toLowerCase(),
        type: orderType.toLowerCase(),
        qty: q,
      };
      if (orderType === 'LIMIT') {
        const lp = Number(limitPrice);
        if (!lp) { setOrderFeedback({ ok: false, message: 'Limit price required' }); setSubmitting(false); return; }
        body.limitPrice = lp;
      }
      body.timeInForce = tif;
      if (stopLoss) body.stopLoss = Number(stopLoss);
      if (takeProfit) body.takeProfit = Number(takeProfit);

      const res = await fetch('/api/orders/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const resp = await res.json();
      if (resp.ok) {
        setOrderFeedback({ ok: true, message: 'Order submitted: ' + (resp.data?.id ?? clientOrderId) });
        await load();
      } else {
        setOrderFeedback({ ok: false, message: resp.error || 'Order rejected' });
      }
    } catch (e2) { setOrderFeedback({ ok: false, message: String(e2) }); }
    finally { setSubmitting(false); }
  };

  const bids: any[] = ((orderBook?.bids ?? (orderBook as any)?.bidsList ?? []) as any[]).slice(0, 8);
  const asks: any[] = ((orderBook?.asks ?? (orderBook as any)?.asksList ?? []) as any[]).slice(0, 8);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-2">
        <div>
          <div className="cf-label text-2xs text-t2">XYROX-F - TRADING TERMINAL</div>
          <div className="flex flex-wrap items-center gap-2">
            <Dropdown
              value={symbol}
              options={SYMBOL_OPTIONS}
              onChange={setSymbol}
              ariaLabel="Symbol"
              width={320}
              className="min-w-[260px]"
            />
            <div className="flex flex-wrap gap-1">
              {tfs.map((t) => (
                <button key={t} type="button" onClick={() => setTf(t)} className={cn('cf-focus border px-2 py-1 text-2xs', tf === t ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2 hover:text-t0')}>{t}</button>
              ))}
            </div>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {LAYOUTS.map((l) => (
            <button key={l} type="button" onClick={() => { setLayout(l); setMultiChart(l === 'Multi-Chart'); }}
              className={cn('cf-focus border px-2 py-1 text-2xs', layout === l ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2 hover:text-t0')}>
              {l}
            </button>
          ))}
          <button type="button" onClick={() => setShowSma((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showSma ? 'border-accent text-accent' : 'border-line text-t2')}>SMA20</button>
          <button type="button" onClick={() => setShowBB((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showBB ? 'border-accent text-accent' : 'border-line text-t2')}>BB</button>
        </div>
      </div>

      <div className="flex" style={{ gap: 8 }}>
        <div style={{ width: leftW, minWidth: 220 }} className="shrink-0">
          <Panel density="tight" title="Order Ticket">
            <form onSubmit={submit} className="space-y-2">
              <div className="grid grid-cols-2 gap-1">
                <button type="button" onClick={() => setSide('BUY')} className={cn('cf-focus border py-1 text-2xs font-semibold uppercase tracking-wider', side === 'BUY' ? 'border-pos bg-pos/10 text-pos' : 'border-line text-t2')}>BUY</button>
                <button type="button" onClick={() => setSide('SELL')} className={cn('cf-focus border py-1 text-2xs font-semibold uppercase tracking-wider', side === 'SELL' ? 'border-neg bg-neg/10 text-neg' : 'border-line text-t2')}>SELL</button>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(['MARKET', 'LIMIT'] as const).map((t) => (
                  <button key={t} type="button" onClick={() => setOrderType(t)} className={cn('cf-focus border py-1 text-2xs', orderType === t ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2')}>{t}</button>
                ))}
              </div>
              <div>
                <label className="cf-label text-2xs">Quantity</label>
                <input value={qty} onChange={(e) => setQty(e.target.value)} className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0" />
              </div>
              {orderType === 'LIMIT' ? (
                <div>
                  <label className="cf-label text-2xs">Limit price</label>
                  <input value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} placeholder={quote?.last != null ? String(quote.last) : ''} className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0" />
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-1">
                <div>
                  <label className="cf-label text-2xs">Stop Loss</label>
                  <input value={stopLoss} onChange={(e) => setStopLoss(e.target.value)} placeholder="optional" className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-neg" />
                </div>
                <div>
                  <label className="cf-label text-2xs">Take Profit</label>
                  <input value={takeProfit} onChange={(e) => setTakeProfit(e.target.value)} placeholder="optional" className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-pos" />
                </div>
              </div>
              <div>
                <label className="cf-label text-2xs">Time in force</label>
                <select value={tif} onChange={(e) => setTif(e.target.value as any)} className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0">
                  <option value="GTC">GTC</option>
                  <option value="IOC">IOC</option>
                  <option value="FOK">FOK</option>
                </select>
              </div>
              {orderFeedback ? (
                <div className={cn('border px-2 py-1 text-2xs', orderFeedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>{orderFeedback.message}</div>
              ) : null}
              <button type="submit" disabled={submitting} className="cf-focus w-full border border-accent bg-accent/10 py-1.5 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50">
                {submitting ? 'SUBMITTING...' : side + ' ' + symbol}
              </button>
            </form>
          </Panel>
        </div>

        <div
          onMouseDown={(e) => { dragRef.current = { side: 'left', startX: e.clientX, startW: leftW }; }}
          className="w-1 cursor-col-resize bg-line hover:bg-accent"
        />

        <div className="min-w-0 flex-1">
          <Panel density="tight" title={symbol + ' - ' + tf + (quote?.last != null ? ' - ' + fmtPrice(quote.last, digits) + (quote.changePct != null ? ' (' + fmtPct(quote.changePct) + ')' : '') : '')}>
            <div className={multiChart ? 'grid grid-cols-2 gap-2' : ''}>
              <div className="border border-line bg-bg1">
                <ChartSvg candles={candles} showSma={showSma} showBB={showBB} digits={digits} />
              </div>
              {multiChart ? (
                <div className="border border-line bg-bg1">
                  <div className="flex items-center justify-between p-2">
                    <Dropdown
                      value={symbol2}
                      options={SYMBOL2_OPTIONS}
                      onChange={setSymbol2}
                      ariaLabel="Second symbol"
                      width={200}
                    />
                  </div>
                  <ChartSvg candles={candles2} showSma={showSma} showBB={showBB} digits={INSTRUMENT_BY_SYMBOL[symbol2]?.digits ?? 2} />
                </div>
              ) : null}
            </div>

            <div className="mt-2 flex gap-1 border-b border-line">
              {(['positions', 'orders', 'history'] as const).map((t) => (
                <button key={t} type="button" onClick={() => setTab(t)} className={cn('cf-focus border-b-2 px-2 py-1 text-2xs uppercase tracking-wider', tab === t ? 'border-accent text-accent' : 'border-transparent text-t2')}>{t}</button>
              ))}
            </div>

            {tab === 'positions' ? (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead><tr className="border-b border-line">
                    <th className="cf-label px-2 py-1 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1 text-right">Qty</th>
                    <th className="cf-label px-2 py-1 text-right">Avg</th>
                    <th className="cf-label px-2 py-1 text-right">P&L</th>
                  </tr></thead>
                  <tbody>
                    {positions.length === 0 ? <tr><td colSpan={4} className="px-2 py-2 text-t2">No open positions.</td></tr> : positions.map((p, i) => {
                      const d = INSTRUMENT_BY_SYMBOL[p.symbol]?.digits ?? 2;
                      const pnl = p.unrealizedPnl ?? p.pnl ?? 0;
                      return (
                        <tr key={i} className="border-b border-line/60">
                          <td className="px-2 py-1 text-t0">{p.symbol}</td>
                          <td className="px-2 py-1 text-right cf-num">{p.qty}</td>
                          <td className="px-2 py-1 text-right cf-num text-t2">{p.avgPrice != null ? fmtPrice(p.avgPrice, d) : '-'}</td>
                          <td className={cn('px-2 py-1 text-right cf-num', pnl >= 0 ? 'text-pos' : 'text-neg')}>{pnl ? fmtPrice(pnl) : '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}

            {tab === 'orders' ? (
              <div className="mt-2 text-xs text-t2">
                {orders.length === 0 ? <div>No open orders.</div> : (
                  <ul className="space-y-1">{orders.map((o, i) => <li key={i} className="cf-num">{o.symbol} {o.side} {o.qty} @ {o.limitPrice ?? 'mkt'}</li>)}</ul>
                )}
              </div>
            ) : null}

            {tab === 'history' ? (
              <div className="mt-2 overflow-x-auto">
                {trades.length === 0 ? <div className="text-xs text-t2">No trades yet.</div> : (
                  <table className="w-full border-collapse text-xs">
                    <thead><tr className="border-b border-line">
                      <th className="cf-label px-2 py-1 text-left">Time</th>
                      <th className="cf-label px-2 py-1 text-left">Symbol</th>
                      <th className="cf-label px-2 py-1 text-left">Side</th>
                      <th className="cf-label px-2 py-1 text-right">Qty</th>
                      <th className="cf-label px-2 py-1 text-right">Price</th>
                      <th className="cf-label px-2 py-1 text-right">P&L</th>
                    </tr></thead>
                    <tbody>
                      {trades.slice(0, 50).map((t: any, i: number) => {
                        const d = INSTRUMENT_BY_SYMBOL[t.symbol]?.digits ?? 2;
                        const pnl = t.pnl ?? t.realizedPnl ?? null;
                        return (
                          <tr key={t.id ?? i} className="border-b border-line/60">
                            <td className="px-2 py-1 cf-num text-2xs text-t2">{t.created_at ?? t.time ?? '-'}</td>
                            <td className="px-2 py-1 text-t0">{t.symbol}</td>
                            <td className="px-2 py-1 text-t2">{t.side ?? '-'}</td>
                            <td className="px-2 py-1 text-right cf-num">{t.qty ?? '-'}</td>
                            <td className="px-2 py-1 text-right cf-num text-t2">{t.price != null ? fmtPrice(t.price, d) : '-'}</td>
                            <td className={cn('px-2 py-1 text-right cf-num', (pnl ?? 0) >= 0 ? 'text-pos' : 'text-neg')}>{pnl != null ? fmtPrice(pnl) : '-'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            ) : null}
          </Panel>
        </div>

        <div
          onMouseDown={(e) => { dragRef.current = { side: 'right', startX: e.clientX, startW: rightW }; }}
          className="w-1 cursor-col-resize bg-line hover:bg-accent"
        />

        <div style={{ width: rightW, minWidth: 220 }} className="shrink-0">
          <Panel density="tight" title="Order Book">
            <div className="space-y-0.5">
              {asks.slice().reverse().map((row, i) => {
                const price = Array.isArray(row) ? row[0] : (row as any).price;
                const size = Array.isArray(row) ? row[1] : (row as any).size;
                return (
                  <div key={'a' + i} className="flex justify-between text-2xs">
                    <span className="cf-num text-neg">{fmtPrice(price, digits)}</span>
                    <span className="cf-num text-t2">{size}</span>
                  </div>
                );
              })}
              <div className="border-y border-line py-1 text-center cf-num text-2xs text-t0">{quote?.last != null ? fmtPrice(quote.last, digits) : '-'}</div>
              {bids.map((row, i) => {
                const price = Array.isArray(row) ? row[0] : (row as any).price;
                const size = Array.isArray(row) ? row[1] : (row as any).size;
                return (
                  <div key={'b' + i} className="flex justify-between text-2xs">
                    <span className="cf-num text-pos">{fmtPrice(price, digits)}</span>
                    <span className="cf-num text-t2">{size}</span>
                  </div>
                );
              })}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}