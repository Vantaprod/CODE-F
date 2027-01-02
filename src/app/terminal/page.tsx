'use client';

import { useEffect, useRef, useState } from 'react';
import { Panel } from '@/components/ui/primitives';
import { Dropdown } from '@/components/ui/Dropdown';
import { cn, fmtPrice, fmtPct } from '@/lib/format';
import { INSTRUMENTS, INSTRUMENT_BY_SYMBOL, availableTimeframes } from '@/lib/instruments';

type Candle = { t?: any; time?: any; o: number; h: number; l: number; c: number; v?: number };
type Quote = { symbol: string; last: number; changePct?: number };
type OrderBook = { bids?: any[]; asks?: any[]; bidsList?: any[]; asksList?: any[] };
type Annotation = {
  id: string; kind: string; label: string;
  price1: number; price2?: number | null;
  time1?: string | null; time2?: string | null;
  color?: string | null; confidence?: number | null;
};

const LAYOUTS = ['Default', 'Scalping', 'Swing', 'Multi-Chart'] as const;
type DrawingTool = 'none' | 'trendline' | 'horizontal' | 'rectangle' | 'fib';
type ChartType = 'candles' | 'line';

const TOOL_COLORS: Record<string, string> = {
  trendline: '#38bdf8',
  horizontal: '#f59e0b',
  rectangle: '#a855f7',
  fib: '#22c55e',
};

const W = 760;
const H = 320;
const PAD = 24;

function sma(closes: number[], p: number): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (i < p - 1) { out.push(null); continue; }
    let s = 0; for (let j = i - p + 1; j <= i; j++) s += closes[j];
    out.push(s / p);
  }
  return out;
}

function ema(closes: number[], p: number): (number | null)[] {
  const out: (number | null)[] = [];
  const k = 2 / (p + 1);
  let prev: number | null = null;
  for (let i = 0; i < closes.length; i++) {
    if (i < p - 1) { out.push(null); continue; }
    if (prev == null) {
      let s = 0; for (let j = i - p + 1; j <= i; j++) s += closes[j];
      prev = s / p;
    } else {
      prev = closes[i] * k + prev * (1 - k);
    }
    out.push(prev);
  }
  return out;
}

function rsi(closes: number[], p = 14): (number | null)[] {
  const out: (number | null)[] = [];
  let avgGain = 0, avgLoss = 0;
  for (let i = 0; i < closes.length; i++) {
    if (i === 0 || i < p) { out.push(null); continue; }
    if (i === p) {
      let sg = 0, sl = 0;
      for (let j = 1; j <= p; j++) {
        const dd = closes[j] - closes[j - 1];
        sg += dd > 0 ? dd : 0;
        sl += dd < 0 ? -dd : 0;
      }
      avgGain = sg / p;
      avgLoss = sl / p;
    } else {
      const dd = closes[i] - closes[i - 1];
      const gain = dd > 0 ? dd : 0;
      const loss = dd < 0 ? -dd : 0;
      avgGain = (avgGain * (p - 1) + gain) / p;
      avgLoss = (avgLoss * (p - 1) + loss) / p;
    }
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    out.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + rs));
  }
  return out;
}

function macd(closes: number[]): { macd: (number | null)[]; signal: (number | null)[]; hist: (number | null)[] } {
  const e12 = ema(closes, 12);
  const e26 = ema(closes, 26);
  const macdLine = e12.map((v, i) => (v == null || e26[i] == null ? null : v - e26[i]));
  const valid = macdLine.filter((v) => v != null) as number[];
  const sig = ema(valid, 9);
  const signal: (number | null)[] = [];
  let sigIdx = 0;
  for (let i = 0; i < macdLine.length; i++) {
    if (macdLine[i] == null) { signal.push(null); continue; }
    signal.push(sig[sigIdx] ?? null);
    sigIdx++;
  }
  const hist = macdLine.map((v, i) => (v == null || signal[i] == null ? null : v - (signal[i] as number)));
  return { macd: macdLine, signal, hist };
}

function atr(candles: Candle[], p = 14): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i < p) { out.push(null); continue; }
    let s = 0;
    for (let j = i - p + 1; j <= i; j++) {
      const c = candles[j];
      const pc = candles[j - 1]?.c ?? c.c;
      const tr = Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc));
      s += tr;
    }
    out.push(s / p);
  }
  return out;
}

function vwap(candles: Candle[]): (number | null)[] {
  const out: (number | null)[] = [];
  let cumPV = 0, cumV = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const v = c.v ?? 1;
    const tp = (c.h + c.l + c.c) / 3;
    cumPV += tp * v;
    cumV += v;
    out.push(cumV > 0 ? cumPV / cumV : null);
  }
  return out;
}

function bb(closes: number[], period: number, mult: number): ({ upper: number; mid: number; lower: number } | null)[] {
  const out: ({ upper: number; mid: number; lower: number } | null)[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (i < period - 1) { out.push(null); continue; }
    let s = 0; for (let j = i - period + 1; j <= i; j++) s += closes[j];
    const mean = s / period;
    let v = 0; for (let j = i - period + 1; j <= i; j++) v += (closes[j] - mean) ** 2;
    const sd = Math.sqrt(v / period);
    out.push({ upper: mean + mult * sd, mid: mean, lower: mean - mult * sd });
  }
  return out;
}

type ChartProps = {
  candles: Candle[];
  annotations: Annotation[];
  digits: number;
  chartType: ChartType;
  showSma: boolean;
  showBB: boolean;
  showVwap: boolean;
  showVolume: boolean;
  tool: DrawingTool;
  visibleCount: number;
  onZoom: (dir: 1 | -1) => void;
  onComplete: (data: {
    kind: 'trendline' | 'horizontal' | 'rectangle' | 'fib';
    price1: number;
    price2?: number;
    time1?: number;
    time2?: number;
  }) => void;
};

function Chart({
  candles, annotations, digits, chartType,
  showSma, showBB, showVwap, showVolume,
  tool, onComplete, visibleCount, onZoom,
}: ChartProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [drawing, setDrawing] = useState<{ tool: DrawingTool; x1: number; y1: number; x2: number; y2: number } | null>(null);

  const data = candles.slice(-visibleCount);
  if (data.length < 2) {
    return <div className="flex h-56 items-center justify-center text-xs text-t2">Waiting for candles...</div>;
  }

  const closes = data.map((c) => c.c);
  const smaArr = showSma ? sma(closes, 20) : null;
  const bbArr = showBB ? bb(closes, 20, 2) : null;
  const vwapArr = showVwap ? vwap(data) : null;

  const vals: number[] = [];
  data.forEach((c) => { vals.push(c.h, c.l); });
  if (smaArr) smaArr.forEach((s) => { if (s != null) vals.push(s); });
  if (bbArr) bbArr.forEach((b) => { if (b) { vals.push(b.upper, b.lower); } });
  if (vwapArr) vwapArr.forEach((v) => { if (v != null) vals.push(v); });
  annotations.forEach((a) => {
    if (Number.isFinite(a.price1)) vals.push(a.price1);
    if (a.price2 != null && Number.isFinite(a.price2)) vals.push(a.price2);
  });

  const max = Math.max(...vals);
  const min = Math.min(...vals);
  const span = max - min || 1;
  const y = (p: number) => H - PAD - ((p - min) / span) * (H - PAD * 2);
  const cw = (W - PAD * 2) / data.length;
  const bodyW = Math.max(2, cw * 0.65);
  const xOf = (idx: number) => PAD + idx * cw + cw / 2;

  const priceFromY = (py: number) => min + (span * (H - PAD - py)) / (H - PAD * 2);
  const idxFromX = (px: number) => {
    const i = (px - PAD - cw / 2) / cw;
    return Math.max(0, Math.min(data.length - 1, Math.round(i)));
  };

  const timeToIdx = (t: any): number | null => {
    if (t == null) return null;
    const n = Number(t);
    if (!Number.isFinite(n)) return null;
    if (n > 1e12) {
      let best = -1;
      let bestDiff = Infinity;
      for (let i = 0; i < data.length; i++) {
        const ct = (data[i] as any).t ?? (data[i] as any).time ?? 0;
        if (!ct) continue;
        const diff = Math.abs(Number(ct) - n);
        if (diff < bestDiff) { bestDiff = diff; best = i; }
      }
      return best >= 0 ? best : null;
    }
    if (n >= 0 && n < data.length) return Math.floor(n);
    return null;
  };

  const svgCoords = (e: React.MouseEvent) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) * W) / r.width,
      y: ((e.clientY - r.top) * H) / r.height,
    };
  };

  const onDown = (e: React.MouseEvent) => {
    if (tool === 'none') return;
    const p = svgCoords(e);
    if (!p) return;
    setDrawing({ tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y });
  };
  const onMove = (e: React.MouseEvent) => {
    if (!drawing) return;
    const p = svgCoords(e);
    if (!p) return;
    setDrawing({ ...drawing, x2: p.x, y2: p.y });
  };
  const onCancel = () => setDrawing(null);
  const onUp = () => {
    if (!drawing) return;
    const { tool: t, x1, y1, x2, y2 } = drawing;
    setDrawing(null);
    if (t === 'none') return;
    const dx = Math.abs(x2 - x1);
    const dy = Math.abs(y2 - y1);
    if (dx < 5 && dy < 5) return;
    const i1 = idxFromX(x1);
    const i2 = idxFromX(x2);
    const p1 = priceFromY(y1);
    const p2 = priceFromY(y2);
    const t1 = Number((data[i1] as any).t ?? (data[i1] as any).time ?? i1);
    const t2 = Number((data[i2] as any).t ?? (data[i2] as any).time ?? i2);
    if (t === 'horizontal') {
      onComplete({ kind: 'horizontal', price1: p1, time1: t1 });
    } else if (t === 'trendline' || t === 'rectangle' || t === 'fib') {
      onComplete({ kind: t, price1: p1, price2: p2, time1: t1, time2: t2 });
    }
  };

  const pathOf = (arr: (number | null)[]) => arr
    .map((v, i) => (v == null ? null : xOf(i).toFixed(1) + ',' + y(v).toFixed(1)))
    .filter((x) => x != null)
    .join(' ');

  const renderAnnotation = (a: Annotation, idx: number) => {
    const color = a.color ?? '#38bdf8';
    const p1 = a.price1;
    const p2 = a.price2;
    const t1 = timeToIdx(a.time1);
    const t2 = timeToIdx(a.time2);

    if (a.kind === 'trendline' && t1 != null && t2 != null && p2 != null) {
      return (
        <line key={a.id || idx} x1={xOf(t1)} y1={y(p1)} x2={xOf(t2)} y2={y(p2)}
          stroke={color} strokeWidth="2" />
      );
    }
    if (a.kind === 'rectangle' && p2 != null && t1 != null && t2 != null) {
      const x1 = Math.min(xOf(t1), xOf(t2));
      const x2 = Math.max(xOf(t1), xOf(t2));
      const top = Math.min(y(p1), y(p2));
      const height = Math.abs(y(p2) - y(p1));
      return (
        <rect key={a.id || idx} x={x1} y={top} width={Math.max(1, x2 - x1)} height={Math.max(1, height)}
          fill={color} opacity="0.15" stroke={color} strokeWidth="1" />
      );
    }
    if (a.kind === 'fib' && p2 != null) {
      const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
      const x1 = t1 != null ? xOf(t1) : PAD;
      const x2 = t2 != null ? xOf(t2) : W - PAD;
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      return (
        <g key={a.id || idx}>
          {levels.map((r, i) => {
            const price = p1 + (p2 - p1) * r;
            return (
              <g key={i}>
                <line x1={left} y1={y(price)} x2={right} y2={y(price)}
                  stroke={color} strokeWidth="1" strokeDasharray="3 3" />
                <text x={right + 2} y={y(price) - 2} fontSize="9" fill={color}>{r.toFixed(3)}</text>
              </g>
            );
          })}
        </g>
      );
    }
    if (p2 != null && (a.kind === 'order_block' || a.kind === 'fvg')) {
      const top = Math.min(y(p1), y(p2));
      const height = Math.abs(y(p2) - y(p1));
      return (
        <g key={a.id || idx}>
          <rect x={PAD} y={top} width={W - PAD * 2} height={Math.max(1, height)} fill={color} opacity="0.12" />
          <line x1={PAD} y1={top} x2={W - PAD} y2={top} stroke={color} strokeWidth="1" strokeDasharray="3 3" />
          <line x1={PAD} y1={top + height} x2={W - PAD} y2={top + height} stroke={color} strokeWidth="1" strokeDasharray="3 3" />
        </g>
      );
    }
    return (
      <g key={a.id || idx}>
        <line x1={PAD} y1={y(p1)} x2={W - PAD} y2={y(p1)} stroke={color} strokeWidth="1" strokeDasharray="4 2" />
        <text x={W - PAD - 70} y={y(p1) - 3} fontSize="9" fill={color}>{a.label}</text>
      </g>
    );
  };

  return (
    <div className="relative">
      <svg ref={svgRef} onWheel={(e) => { e.preventDefault(); onZoom(e.deltaY < 0 ? 1 : -1); }} viewBox={'0 0 ' + W + ' ' + H}
        className={cn('w-full select-none', tool !== 'none' && 'cursor-crosshair')}
        onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onCancel}>
        <line x1={PAD} y1={y(max)} x2={W - PAD} y2={y(max)} stroke="#1e335c" strokeWidth="1" />
        <line x1={PAD} y1={y(min)} x2={W - PAD} y2={y(min)} stroke="#1e335c" strokeWidth="1" />
        <text x={PAD + 2} y={y(max) - 4} fontSize="10" fill="#94a3b8">{fmtPrice(max, digits)}</text>
        <text x={PAD + 2} y={y(min) + 12} fontSize="10" fill="#94a3b8">{fmtPrice(min, digits)}</text>

        {showBB && bbArr && bbArr.filter(Boolean).length > 2 ? (
          <>
            <polyline points={pathOf(bbArr.map((b) => (b?.upper ?? null)))} fill="none" stroke="#a855f7" strokeWidth="1" opacity="0.6" />
            <polyline points={pathOf(bbArr.map((b) => (b?.lower ?? null)))} fill="none" stroke="#a855f7" strokeWidth="1" opacity="0.6" />
          </>
        ) : null}

        {showVwap && vwapArr ? <polyline points={pathOf(vwapArr)} fill="none" stroke="#f59e0b" strokeWidth="1.5" /> : null}
        {showSma && smaArr ? <polyline points={pathOf(smaArr)} fill="none" stroke="#38bdf8" strokeWidth="1.5" /> : null}

        {chartType === 'line' ? (
          <polyline points={pathOf(closes)} fill="none" stroke="#38bdf8" strokeWidth="2" />
        ) : (
          data.map((c, i) => {
            const x = xOf(i);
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
          })
        )}

        {showVolume ? (() => {
          const volAreaH = (H - PAD * 2) * 0.25;
          const maxV = Math.max(...data.map((x) => x.v ?? 0), 1);
          return data.map((c, i) => {
            const v = c.v ?? 0;
            const barH = (v / maxV) * volAreaH;
            const up = c.c >= c.o;
            return (
              <rect key={'v' + i} x={xOf(i) - bodyW / 2} y={H - PAD - barH}
                width={bodyW} height={barH} fill={up ? '#22c55e' : '#ef4444'} opacity="0.3" />
            );
          });
        })() : null}

        {annotations.map((a, i) => renderAnnotation(a, i))}

        {drawing ? (() => {
          const dt = drawing.tool;
          if (dt === 'horizontal') {
            return (
              <line x1={PAD} y1={drawing.y2} x2={W - PAD} y2={drawing.y2}
                stroke={TOOL_COLORS.horizontal} strokeWidth="1" strokeDasharray="3 3" opacity="0.8" />
            );
          }
          if (dt === 'trendline') {
            return (
              <line x1={drawing.x1} y1={drawing.y1} x2={drawing.x2} y2={drawing.y2}
                stroke={TOOL_COLORS.trendline} strokeWidth="2" opacity="0.8" />
            );
          }
          if (dt === 'rectangle') {
            return (
              <rect x={Math.min(drawing.x1, drawing.x2)} y={Math.min(drawing.y1, drawing.y2)}
                width={Math.abs(drawing.x2 - drawing.x1)} height={Math.abs(drawing.y2 - drawing.y1)}
                fill={TOOL_COLORS.rectangle} opacity="0.15" stroke={TOOL_COLORS.rectangle} strokeWidth="1" />
            );
          }
          if (dt === 'fib') {
            const p1 = priceFromY(drawing.y1);
            const p2 = priceFromY(drawing.y2);
            return (
              <g>
                {[0, 0.236, 0.382, 0.5, 0.618, 0.786, 1].map((r, i) => {
                  const p = p1 + (p2 - p1) * r;
                  return (
                    <line key={i} x1={PAD} y1={y(p)} x2={W - PAD} y2={y(p)}
                      stroke={TOOL_COLORS.fib} strokeWidth="1" strokeDasharray="2 2" opacity="0.8" />
                  );
                })}
              </g>
            );
          }
          return null;
        })() : null}
      </svg>
    </div>
  );
}

function IndicatorMini({
  title, values, yMin, yMax, color, band, height = 60, cw, pad,
}: {
  title: string;
  values: (number | null)[];
  yMin: number;
  yMax: number;
  color: string;
  band?: [number, number];
  height?: number;
  cw: number;
  pad: number;
}) {
  const span = yMax - yMin || 1;
  const yOf = (v: number) => 4 + (1 - (v - yMin) / span) * (height - 8);
  const xOf = (idx: number) => pad + idx * cw + cw / 2;
  const path = values
    .map((v, i) => (v == null ? null : xOf(i).toFixed(1) + ',' + yOf(v).toFixed(1)))
    .filter((x) => x != null)
    .join(' ');

  return (
    <div className="border-t border-line">
      <div className="cf-label text-2xs text-t2 px-2 py-0.5">{title}</div>
      <svg viewBox={'0 0 ' + W + ' ' + height} className="w-full" style={{ height }}>
        {band ? (
          <>
            <line x1={pad} y1={yOf(band[1])} x2={W - pad} y2={yOf(band[1])} stroke="#1e335c" strokeWidth="1" strokeDasharray="2 2" />
            <line x1={pad} y1={yOf(band[0])} x2={W - pad} y2={yOf(band[0])} stroke="#1e335c" strokeWidth="1" strokeDasharray="2 2" />
          </>
        ) : null}
        <polyline points={path} fill="none" stroke={color} strokeWidth="1.5" />
      </svg>
    </div>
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

async function getJson(url: string): Promise<any> {
  try { const r = await fetch(url, { cache: 'no-store' }); return await r.json(); } catch { return null; }
}

export default function TerminalPage() {
  const [symbol, setSymbol] = useState('BTCUSD');
  const [tf, setTf] = useState('1h');
  const [layout, setLayout] = useState<(typeof LAYOUTS)[number]>('Default');
  const [chartType, setChartType] = useState<ChartType>('candles');
  const [showSma, setShowSma] = useState(true);
  const [showBB, setShowBB] = useState(false);
  const [showVwap, setShowVwap] = useState(false);
  const [showVolume, setShowVolume] = useState(true);
  const [showRsi, setShowRsi] = useState(false);
  const [showMacd, setShowMacd] = useState(false);
  const [showAtr, setShowAtr] = useState(false);
  const [tool, setTool] = useState<DrawingTool>('none');
  const [fullscreen, setFullscreen] = useState(false);
  const [multiChart, setMultiChart] = useState(false);
  const [symbol2, setSymbol2] = useState('ETHUSD');
  const [visibleCount, setVisibleCount] = useState(120);

  const [candles, setCandles] = useState<Candle[]>([]);
  const [candles2, setCandles2] = useState<Candle[]>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [orderBook, setOrderBook] = useState<OrderBook | null>(null);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);

  const [side, setSide] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT'>('MARKET');
  const [qty, setQty] = useState('0.01');
  const [limitPrice, setLimitPrice] = useState('');
  const [triggerPrice, setTriggerPrice] = useState('');
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const [tif, setTif] = useState<'GTC' | 'IOC' | 'FOK'>('GTC');
  const [submitting, setSubmitting] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [positions, setPositions] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [trades, setTrades] = useState<any[]>([]);
  const [tab, setTab] = useState<'positions' | 'orders' | 'history'>('positions');

  const [leftW, setLeftW] = useState(240);
  const [rightW, setRightW] = useState(260);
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fullscreen) setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const loadAnnotations = async () => {
    const r = await fetch('/api/analysis/annotations?symbol=' + encodeURIComponent(symbol) + '&tf=' + encodeURIComponent(tf), { cache: 'no-store' });
    const b = await r.json().catch(() => null);
    if (b?.ok && b.data?.annotations) {
      setAnnotations(b.data.annotations as Annotation[]);
    }
  };

  useEffect(() => { loadAnnotations(); }, [symbol, tf]);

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
    const tr = await getJson('/api/trades?symbol=' + symbol + '&limit=50');
    const trArr = tr?.data?.trades ?? tr?.trades ?? (Array.isArray(tr?.data) ? tr.data : []);
    setTrades(Array.isArray(trArr) ? trArr : []);
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, [symbol, tf, multiChart, symbol2]);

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
    return () => {
      window.removeEventListener('mousemove', mm);
      window.removeEventListener('mouseup', mu);
    };
  }, []);

  useEffect(() => {
    const scan = async () => {
      try { await fetch('/api/orders/scan', { method: 'POST', cache: 'no-store' }); } catch {}
    };
    scan();
    const t = setInterval(scan, 5000);
    return () => clearInterval(t);
  }, []);

  const handleZoom = (dir: 1 | -1) => {
    setVisibleCount((c) => Math.max(20, Math.min(400, dir === 1 ? Math.round(c / 1.25) : Math.round(c * 1.25))));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderFeedback(null);
    const q = Number(qty);
    if (!q || q <= 0) { setOrderFeedback({ ok: false, message: 'Quantity must be > 0' }); return; }
    setSubmitting(true);
    try {
      const clientOrderId = 'web-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      const body: any = {
        clientOrderId, symbol, side, type: orderType, qty: q,
      };
      if (orderType === 'LIMIT' || orderType === 'STOP_LIMIT') {
        const lp = Number(limitPrice);
        if (!lp) { setOrderFeedback({ ok: false, message: 'Limit price required' }); setSubmitting(false); return; }
        body.limitPrice = lp;
      }
      if (orderType === 'STOP' || orderType === 'STOP_LIMIT') {
        const tp = Number(triggerPrice);
        if (!tp) { setOrderFeedback({ ok: false, message: 'Trigger price required' }); setSubmitting(false); return; }
        body.triggerPrice = tp;
      }
      body.timeInForce = tif;
      if (stopLoss) body.stopLoss = Number(stopLoss);
      if (takeProfit) body.takeProfit = Number(takeProfit);
      const res = await fetch('/api/orders/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const resp = await res.json();
      if (resp.ok) {
        setOrderFeedback({ ok: true, message: 'Order submitted: ' + (resp.data?.id ?? clientOrderId) });
        await load();
      } else {
        setOrderFeedback({ ok: false, message: resp.error || 'Order rejected' });
      }
    } catch (e2) {
      setOrderFeedback({ ok: false, message: String(e2) });
    } finally {
      setSubmitting(false);
    }
  };

  const onAnnotationComplete = async (data: {
    kind: 'trendline' | 'horizontal' | 'rectangle' | 'fib';
    price1: number;
    price2?: number;
    time1?: number;
    time2?: number;
  }) => {
    const body = {
      symbol, tf,
      kind: data.kind,
      label: data.kind,
      price1: data.price1,
      price2: data.price2 ?? null,
      time1: data.time1 != null ? String(data.time1) : null,
      time2: data.time2 != null ? String(data.time2) : null,
      color: TOOL_COLORS[data.kind] ?? '#38bdf8',
    };
    const r = await fetch('/api/analysis/annotations', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const b = await r.json().catch(() => null);
    if (b?.ok) await loadAnnotations();
  };

  const bids: any[] = ((orderBook?.bids ?? (orderBook as any)?.bidsList ?? []) as any[]).slice(0, 8);
  const asks: any[] = ((orderBook?.asks ?? (orderBook as any)?.asksList ?? []) as any[]).slice(0, 8);

  const data = candles.slice(-visibleCount);
  const closes = data.map((c) => c.c);
  const cw = data.length > 1 ? (W - PAD * 2) / data.length : 1;

  const rsiArr = showRsi ? rsi(closes, 14) : null;
  const macdRes = showMacd ? macd(closes) : null;
  const atrArr = showAtr ? atr(data, 14) : null;

  const macdVals = (macdRes?.macd ?? []).filter((v) => v != null) as number[];
  const macdMin = macdVals.length > 0 ? Math.min(...macdVals) * 1.1 : -1;
  const macdMax = macdVals.length > 0 ? Math.max(...macdVals) * 1.1 : 1;

  const atrVals = (atrArr ?? []).filter((v) => v != null) as number[];
  const atrMax = atrVals.length > 0 ? Math.max(...atrVals) * 1.1 : 1;

  const DRAW_TOOLS: { key: DrawingTool; label: string; color: string }[] = [
    { key: 'none', label: 'Cursor', color: '#64748b' },
    { key: 'trendline', label: 'Trend', color: TOOL_COLORS.trendline },
    { key: 'horizontal', label: 'Horiz', color: TOOL_COLORS.horizontal },
    { key: 'rectangle', label: 'Rect', color: TOOL_COLORS.rectangle },
    { key: 'fib', label: 'Fib', color: TOOL_COLORS.fib },
  ];

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 border-b border-line pb-2">
        <div>
          <div className="cf-label text-2xs text-t2">XYROX-F - TRADING TERMINAL</div>
          <div className="flex flex-wrap items-center gap-2">
            <Dropdown value={symbol} options={SYMBOL_OPTIONS} onChange={setSymbol} ariaLabel="Symbol" width={320} className="min-w-[260px]" />
            <div className="flex flex-wrap gap-1">
              {tfs.map((t) => (
                <button key={t} type="button" onClick={() => setTf(t)}
                  className={cn('cf-focus border px-2 py-1 text-2xs', tf === t ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2 hover:text-t0')}>
                  {t}
                </button>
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
          <button type="button" onClick={() => setChartType(chartType === 'candles' ? 'line' : 'candles')}
            className={cn('cf-focus border px-2 py-1 text-2xs', chartType === 'line' ? 'border-accent text-accent' : 'border-line text-t2')}>
            {chartType === 'line' ? 'Line' : 'Candles'}
          </button>
          <button type="button" onClick={() => handleZoom(1)} className="cf-focus border border-line px-2 py-1 text-2xs text-t2 hover:text-t0">Zoom In</button>
          <button type="button" onClick={() => handleZoom(-1)} className="cf-focus border border-line px-2 py-1 text-2xs text-t2 hover:text-t0">Zoom Out</button>
          <button type="button" onClick={() => setVisibleCount(120)} className="cf-focus border border-line px-2 py-1 text-2xs text-t2 hover:text-t0">Reset Zoom</button>
          <button type="button" onClick={() => setFullscreen((v) => !v)}
            className="cf-focus border border-line px-2 py-1 text-2xs text-t2 hover:text-t0">
            {fullscreen ? 'Exit' : 'Fullscreen'}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-line pb-2">
        <span className="cf-label text-2xs text-t2">Indicators:</span>
        <button type="button" onClick={() => setShowSma((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showSma ? 'border-accent text-accent' : 'border-line text-t2')}>SMA20</button>
        <button type="button" onClick={() => setShowBB((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showBB ? 'border-accent text-accent' : 'border-line text-t2')}>BB</button>
        <button type="button" onClick={() => setShowVwap((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showVwap ? 'border-accent text-accent' : 'border-line text-t2')}>VWAP</button>
        <button type="button" onClick={() => setShowVolume((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showVolume ? 'border-accent text-accent' : 'border-line text-t2')}>Volume</button>
        <button type="button" onClick={() => setShowRsi((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showRsi ? 'border-accent text-accent' : 'border-line text-t2')}>RSI</button>
        <button type="button" onClick={() => setShowMacd((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showMacd ? 'border-accent text-accent' : 'border-line text-t2')}>MACD</button>
        <button type="button" onClick={() => setShowAtr((v) => !v)} className={cn('cf-focus border px-2 py-1 text-2xs', showAtr ? 'border-accent text-accent' : 'border-line text-t2')}>ATR</button>
        <span className="cf-label ml-2 text-2xs text-t2">Draw:</span>
        {DRAW_TOOLS.map((t) => (
          <button key={t.key} type="button" onClick={() => setTool(t.key)}
            className={cn('cf-focus border px-2 py-1 text-2xs', tool === t.key ? 'border-accent bg-accent/10' : 'border-line text-t2 hover:text-t0')}
            style={tool === t.key ? { color: t.color } : undefined}>
            {t.label}
          </button>
        ))}
        {tool !== 'none' ? (
          <span className="cf-label ml-2 text-2xs text-t2">Click-drag on chart to draw. Cursor to stop.</span>
        ) : null}
      </div>

      <div className={cn(fullscreen ? 'fixed inset-0 z-50 overflow-auto bg-bg0 p-4' : 'flex')} style={fullscreen ? undefined : { gap: 8 }}>
        {!fullscreen ? (
          <div style={{ width: leftW, minWidth: 220 }} className="shrink-0">
            <Panel density="tight" title="Order Ticket">
              <form onSubmit={submit} className="space-y-2">
                <div className="grid grid-cols-2 gap-1">
                  <button type="button" onClick={() => setSide('BUY')} className={cn('cf-focus border py-1 text-2xs font-semibold uppercase tracking-wider', side === 'BUY' ? 'border-pos bg-pos/10 text-pos' : 'border-line text-t2')}>BUY</button>
                  <button type="button" onClick={() => setSide('SELL')} className={cn('cf-focus border py-1 text-2xs font-semibold uppercase tracking-wider', side === 'SELL' ? 'border-neg bg-neg/10 text-neg' : 'border-line text-t2')}>SELL</button>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {(['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setOrderType(t)} className={cn('cf-focus border py-1 text-2xs', orderType === t ? 'border-accent bg-accent/10 text-accent' : 'border-line text-t2')}>{t === 'STOP_LIMIT' ? 'STP-LMT' : t}</button>
                  ))}
                </div>
                <div>
                  <label className="cf-label text-2xs">Quantity</label>
                  <input value={qty} onChange={(e) => setQty(e.target.value)} className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0" />
                </div>
                {(orderType === 'LIMIT' || orderType === 'STOP_LIMIT') ? (
                  <div>
                    <label className="cf-label text-2xs">Limit price</label>
                    <input value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} placeholder={quote?.last != null ? String(quote.last) : ''} className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0" />
                  </div>
                ) : null}
                              {(orderType === 'STOP' || orderType === 'STOP_LIMIT') ? (
                <div>
                  <label className="cf-label text-2xs">Trigger price</label>
                  <input value={triggerPrice} onChange={(e) => setTriggerPrice(e.target.value)} placeholder={quote?.last != null ? String(quote.last) : ''} className="cf-focus mt-0.5 w-full border border-line bg-bg2 px-2 py-1 text-xs text-t0" />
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
                  <div className="mt-0.5 flex flex-wrap gap-1">
  <button type="button" onClick={() => setTif('GTC' as any)} className={'cf-focus border px-2 py-1 text-2xs font-semibold uppercase tracking-wider ' + (tif === 'GTC' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg1 text-t1 hover:text-t0')}>GTC</button>
  <button type="button" onClick={() => setTif('IOC' as any)} className={'cf-focus border px-2 py-1 text-2xs font-semibold uppercase tracking-wider ' + (tif === 'IOC' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg1 text-t1 hover:text-t0')}>IOC</button>
  <button type="button" onClick={() => setTif('FOK' as any)} className={'cf-focus border px-2 py-1 text-2xs font-semibold uppercase tracking-wider ' + (tif === 'FOK' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg1 text-t1 hover:text-t0')}>FOK</button>
</div>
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
        ) : null}

        {!fullscreen ? (
          <div onMouseDown={(e) => { dragRef.current = { side: 'left', startX: e.clientX, startW: leftW }; }}
            className="w-1 cursor-col-resize bg-line hover:bg-accent" />
        ) : null}

        <div className={cn('min-w-0 flex-1', fullscreen && 'w-full')}>
          <Panel density="tight" title={symbol + ' - ' + tf + (quote?.last != null ? ' - ' + fmtPrice(quote.last, digits) + (quote.changePct != null ? ' (' + fmtPct(quote.changePct) + ')' : '') : '')}>
            <div className={multiChart && !fullscreen ? 'grid grid-cols-2 gap-2' : ''}>
              <div className="border border-line bg-bg1">
                <Chart
                  candles={candles}
                  annotations={annotations}
                  digits={digits}
                  chartType={chartType}
                  showSma={showSma}
                  showBB={showBB}
                  showVwap={showVwap}
                  showVolume={showVolume}
                  tool={tool}
                  onComplete={onAnnotationComplete}
                  visibleCount={visibleCount}
                  onZoom={handleZoom}
                />
                {showRsi && rsiArr ? (
                  <IndicatorMini title="RSI 14" values={rsiArr} yMin={0} yMax={100} color="#a855f7" band={[30, 70]} cw={cw} pad={PAD} />
                ) : null}
                {showMacd && macdRes ? (
                  <IndicatorMini title="MACD 12/26/9" values={macdRes.macd} yMin={macdMin} yMax={macdMax} color="#38bdf8" cw={cw} pad={PAD} />
                ) : null}
                {showAtr && atrArr ? (
                  <IndicatorMini title="ATR 14" values={atrArr} yMin={0} yMax={atrMax} color="#f59e0b" cw={cw} pad={PAD} />
                ) : null}
              </div>
              {multiChart && !fullscreen ? (
                <div className="border border-line bg-bg1">
                  <div className="flex items-center justify-between p-2">
                    <Dropdown value={symbol2} options={SYMBOL2_OPTIONS} onChange={setSymbol2} ariaLabel="Second symbol" width={200} />
                  </div>
                  <Chart
                    candles={candles2}
                    annotations={[]}
                    digits={INSTRUMENT_BY_SYMBOL[symbol2]?.digits ?? 2}
                    chartType={chartType}
                    showSma={showSma}
                    showBB={showBB}
                    showVwap={showVwap}
                    showVolume={showVolume}
                    tool="none"
                    onComplete={() => {}}
                    visibleCount={visibleCount}
                    onZoom={handleZoom}
                  />
                </div>
              ) : null}
            </div>

            {!fullscreen ? (
              <>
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
              </>
            ) : null}
          </Panel>
        </div>

        {!fullscreen ? (
          <div onMouseDown={(e) => { dragRef.current = { side: 'right', startX: e.clientX, startW: rightW }; }}
            className="w-1 cursor-col-resize bg-line hover:bg-accent" />
        ) : null}

        {!fullscreen ? (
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
        ) : null}
      </div>
    </div>
  );
}