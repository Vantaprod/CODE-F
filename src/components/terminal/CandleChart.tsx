'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Candle } from '@/lib/adapters/types';
import { fmtPrice, cn } from '@/lib/format';

export type CandleChartProps = {
  candles: Candle[];
  digits?: number;
  maPeriods?: number[];
  showVolume?: boolean;
  minVisible?: number;
  maxVisible?: number;
};

export function CandleChart({
  candles,
  digits = 2,
  maPeriods = [20, 50],
  showVolume = true,
  minVisible = 12,
  maxVisible = 1000,
}: CandleChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 440 });
  const [view, setView] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  const [hover, setHover] = useState<{ index: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const dragRef = useRef<{ x: number; start: { start: number; end: number } } | null>(null);
  const visRef = useRef(view);
  useEffect(() => { visRef.current = view; }, [view]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      if (r.width > 0 && r.height > 0) setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (view.end === 0 && candles.length > 0) {
      const initial = Math.min(candles.length, 120);
      setView({ start: Math.max(0, candles.length - initial), end: candles.length });
    }
  }, [candles.length, view.end]);

  const vis = useMemo(() => {
    const len = candles.length;
    if (len === 0) return { slice: [] as Candle[], start: 0, end: 0 };
    let s = Math.max(0, Math.min(view.start, len - 1));
    let e = Math.max(s + 1, Math.min(view.end, len));
    if (e - s < minVisible) {
      e = Math.min(len, s + minVisible);
      s = Math.max(0, e - minVisible);
    }
    return { slice: candles.slice(s, e), start: s, end: e };
  }, [candles, view, minVisible]);

  const maFull = useMemo(
    () =>
      maPeriods.map((p) => {
        const out: Array<number | null> = [];
        let sum = 0;
        for (let i = 0; i < candles.length; i++) {
          sum += candles[i].c;
          if (i >= p) sum -= candles[i - p].c;
          out.push(i >= p - 1 ? sum / p : null);
        }
        return out;
      }),
    [candles, maPeriods],
  );

  const layout = useMemo(() => {
    const { slice, start, end } = vis;
    if (slice.length === 0) return null;
    const pad = { top: 30, right: 76, bottom: 26, left: 10 };
    const volH = showVolume ? Math.max(50, Math.min(90, Math.round(size.h * 0.16))) : 0;
    const priceH = Math.max(80, size.h - pad.top - pad.bottom - volH - (showVolume ? 8 : 0));
    const plotW = Math.max(100, size.w - pad.left - pad.right);

    let lo = Infinity;
    let hi = -Infinity;
    let vMax = 0;
    for (let i = start; i < end; i++) {
      const c = candles[i];
      if (c.l < lo) lo = c.l;
      if (c.h > hi) hi = c.h;
      if (c.v > vMax) vMax = c.v;
    }
    for (const ma of maFull) {
      for (let i = start; i < end; i++) {
        const v = ma[i];
        if (v == null) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
    const span = Math.max(hi - lo, 1e-9);
    const yOf = (v: number) => pad.top + ((hi - v) / span) * priceH;
    const step = plotW / slice.length;
    const xOf = (i: number) => pad.left + (i - start + 0.5) * step;
    const bodyW = Math.max(1, Math.min(step * 0.72, 16));
    const volTop = pad.top + priceH + (showVolume ? 8 : 0);
    const volYOf = (v: number) => volTop + volH - (vMax > 0 ? (v / vMax) * volH : 0);

    return { pad, priceH, volH, plotW, lo, hi, span, yOf, xOf, step, bodyW, volTop, volYOf, vMax };
  }, [candles, vis, maFull, size, showVolume]);

  // Wheel zoom (non-passive)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const handler = (e: WheelEvent) => {
      if (!layout) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const frac = Math.max(0, Math.min(1, (mx - layout.pad.left) / layout.plotW));
      const v = visRef.current;
      const len = candles.length;
      const span = v.end - v.start;
      const cursor = v.start + frac * span;
      const factor = e.deltaY > 0 ? 1.25 : 0.8;
      let newSpan = Math.round(span * factor);
      newSpan = Math.max(minVisible, Math.min(newSpan, Math.min(len, maxVisible)));
      const newStart = Math.max(0, Math.min(len - newSpan, Math.round(cursor - frac * newSpan)));
      setView({ start: newStart, end: newStart + newSpan });
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, [layout, candles.length, minVisible, maxVisible]);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    dragRef.current = { x: e.clientX, start: { ...view } };
    setDragging(true);
  }, [view]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current || !layout) return;
      const dx = e.clientX - dragRef.current.x;
      const span = dragRef.current.start.end - dragRef.current.start.start;
      const moved = Math.round((dx / layout.plotW) * span);
      let s = dragRef.current.start.start - moved;
      let e2 = s + span;
      if (s < 0) { s = 0; e2 = span; }
      if (e2 > candles.length) { e2 = candles.length; s = Math.max(0, e2 - span); }
      setView({ start: s, end: e2 });
    };
    const onUp = () => { dragRef.current = null; setDragging(false); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, layout, candles.length]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!layout || dragging) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const { start, end } = vis;
    const localIdx = Math.floor(((mx - layout.pad.left) / layout.plotW) * (end - start));
    const idx = Math.max(start, Math.min(end - 1, start + localIdx));
    setHover({ index: idx, y: my });
  }, [layout, dragging, vis]);

  const onMouseLeave = useCallback(() => setHover(null), []);

  const resetView = useCallback(() => {
    const len = candles.length;
    const initial = Math.min(len, 120);
    setView({ start: Math.max(0, len - initial), end: len });
  }, [candles.length]);

  if (candles.length === 0) {
    return (
      <div ref={containerRef} className="flex h-full w-full items-center justify-center text-xs text-t2">
        No candle data.
      </div>
    );
  }

  const hovered = hover ? candles[hover.index] : null;

  return (
    <div
      ref={containerRef}
      className={cn(
        'relative h-full w-full select-none overflow-hidden bg-bg0',
        dragging ? 'cursor-grabbing' : 'cursor-crosshair',
      )}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      onDoubleClick={resetView}
    >
      {/* OHLCV readout */}
      <div className="pointer-events-none absolute left-3 top-2 z-10 flex flex-wrap items-center gap-3 cf-num text-2xs">
        {hovered ? (
          <>
            <span className="text-t2">{new Date(hovered.t).toISOString().replace('T', ' ').slice(0, 19)}</span>
            <span className="text-t2">O</span><span className="text-t0">{fmtPrice(hovered.o, digits)}</span>
            <span className="text-t2">H</span><span className="text-pos">{fmtPrice(hovered.h, digits)}</span>
            <span className="text-t2">L</span><span className="text-neg">{fmtPrice(hovered.l, digits)}</span>
            <span className="text-t2">C</span>
            <span className={hovered.c >= hovered.o ? 'text-pos' : 'text-neg'}>
              {fmtPrice(hovered.c, digits)}
            </span>
            <span className="text-t2">V</span>
            <span className="text-t1">{hovered.v.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
          </>
        ) : (
          <span className="text-t2">Wheel to zoom · Drag to pan · Double-click to reset</span>
        )}
      </div>

      {/* Zoom state / reset */}
      <div className="absolute right-3 top-2 z-10 flex items-center gap-2">
        <span className="cf-num text-2xs text-t2">
          {vis.end - vis.start} / {candles.length}
        </span>
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); resetView(); }}
          onMouseDown={(e) => e.stopPropagation()}
          className="cf-focus border border-line bg-bg1/90 px-1.5 py-0.5 text-2xs text-t1 hover:text-t0"
          title="Reset zoom (double-click chart)"
        >
          RESET
        </button>
      </div>

      {layout ? (
        <svg width={size.w} height={size.h} className="block">
          {/* Price grid */}
          {Array.from({ length: 6 }, (_, i) => {
            const y = layout.pad.top + (layout.priceH * i) / 5;
            const val = layout.hi - ((layout.hi - layout.lo) * i) / 5;
            return (
              <g key={`g${i}`}>
                <line
                  x1={layout.pad.left} x2={size.w - layout.pad.right}
                  y1={y} y2={y}
                  stroke="var(--cf-grid)" strokeWidth={1}
                />
                <text
                  x={size.w - layout.pad.right + 6} y={y + 3}
                  fontSize={10} fill="var(--cf-text-2)"
                  style={{ fontFamily: 'ui-monospace, monospace' }}
                >
                  {val.toFixed(digits)}
                </text>
              </g>
            );
          })}

          {/* Volume */}
          {showVolume ? (
            <g>
              {vis.slice.map((c, i) => {
                const idx = vis.start + i;
                const x = layout.xOf(idx) - layout.bodyW / 2;
                const y = layout.volYOf(c.v);
                const h = layout.volTop + layout.volH - y;
                if (h <= 0) return null;
                const up = c.c >= c.o;
                return (
                  <rect
                    key={`v${i}`} x={x} y={y} width={layout.bodyW} height={h}
                    fill={up ? 'var(--cf-pos)' : 'var(--cf-neg)'} fillOpacity={0.35}
                  />
                );
              })}
            </g>
          ) : null}

          {/* Candles */}
          {vis.slice.map((c, i) => {
            const idx = vis.start + i;
            const x = layout.xOf(idx);
            const up = c.c >= c.o;
            const col = up ? 'var(--cf-pos)' : 'var(--cf-neg)';
            const yH = layout.yOf(c.h);
            const yL = layout.yOf(c.l);
            const yO = layout.yOf(c.o);
            const yC = layout.yOf(c.c);
            const bTop = Math.min(yO, yC);
            const bH = Math.max(1, Math.abs(yC - yO));
            return (
              <g key={`c${i}`}>
                <line x1={x} x2={x} y1={yH} y2={yL} stroke={col} strokeWidth={1} />
                <rect x={x - layout.bodyW / 2} y={bTop} width={layout.bodyW} height={bH}
                      fill={col} fillOpacity={0.9} />
              </g>
            );
          })}

          {/* Moving averages */}
          {maFull.map((ma, mi) => {
            const color = mi === 0 ? 'var(--cf-accent)' : 'var(--cf-accent-2)';
            const pts: string[] = [];
            for (let i = vis.start; i < vis.end; i++) {
              const v = ma[i];
              if (v == null) continue;
              pts.push(`${layout.xOf(i).toFixed(1)},${layout.yOf(v).toFixed(1)}`);
            }
            if (pts.length < 2) return null;
            return (
              <polyline
                key={`ma${mi}`} points={pts.join(' ')}
                fill="none" stroke={color} strokeWidth={1.4} strokeOpacity={0.9}
              />
            );
          })}

          {/* Crosshair */}
          {hover ? (
            <g pointerEvents="none">
              <line
                x1={layout.xOf(hover.index)} x2={layout.xOf(hover.index)}
                y1={layout.pad.top} y2={size.h - layout.pad.bottom}
                stroke="var(--cf-line-2)" strokeDasharray="3 3"
              />
              <line
                x1={layout.pad.left} x2={size.w - layout.pad.right}
                y1={hover.y} y2={hover.y}
                stroke="var(--cf-line-2)" strokeDasharray="3 3"
              />
            </g>
          ) : null}
        </svg>
      ) : null}
    </div>
  );
}