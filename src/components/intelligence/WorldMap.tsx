'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  geoNaturalEarth1,
  geoPath,
  geoGraticule,
  geoInterpolate,
  type GeoProjection,
} from 'd3-geo';
import { feature } from 'topojson-client';
import countriesTopo from 'world-atlas/countries-50m.json';
import {
  CENTRES,
  CENTRE_BY_ID,
  SIMULATED_FLOWS,
  COUNTRY_NAME_TO_ID,
  MAP_W,
  MAP_H,
  type FinancialCentre,
  type LonLat,
} from '@/lib/geo';
import { cn } from '@/lib/format';

export type IntelEvent = {
  id: string;
  headline: string;
  country: string;
  centreId: string;
  category: 'release' | 'central-bank' | 'news' | 'geopolitical' | 'flow' | 'supply';
  severity: 'low' | 'medium' | 'high' | 'critical';
  source: string;
  publishedAt: string;
  eventAt: string;
  verification: 'simulated';
  assets: string[];
  aiAnalysis: string;
  historicalContext: string;
  marketReaction: string;
};

const SEVERITY_COLOR: Record<IntelEvent['severity'], string> = {
  low: 'var(--cf-text-1)',
  medium: 'var(--cf-accent)',
  high: 'var(--cf-warn)',
  critical: 'var(--cf-neg)',
};

const CATEGORY_COLOR: Record<IntelEvent['category'], string> = {
  release: 'var(--cf-accent)',
  'central-bank': 'var(--cf-accent-2)',
  news: 'var(--cf-text-0)',
  geopolitical: 'var(--cf-neg)',
  flow: 'var(--cf-pos)',
  supply: 'var(--cf-warn)',
};

const worldFeatures = feature(
  countriesTopo as any,
  (countriesTopo as any).objects.countries,
) as any;

const countryFeatures: any[] = worldFeatures.features ?? [];

type CountryGeo = {
  id: string;
  name: string;
  feature: any;
  d: string;
  centroid: [number, number];
};

function buildCountryGeos(projection: GeoProjection): CountryGeo[] {
  const path = geoPath(projection);
  const out: CountryGeo[] = [];
  for (const f of countryFeatures) {
    const id = String(f.id ?? '').padStart(3, '0');
    const name = (f.properties?.name as string) ?? '';
    const d = path(f) ?? '';
    const centroid = path.centroid(f) as [number, number];
    if (!d || !Number.isFinite(centroid[0]) || !Number.isFinite(centroid[1])) continue;
    out.push({ id, name, feature: f, d, centroid });
  }
  return out;
}

function greatCirclePath(
  projection: GeoProjection,
  from: LonLat,
  to: LonLat,
  samples = 48,
): string {
  const interp = geoInterpolate(from, to);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= samples; i++) {
    const [lon, lat] = interp(i / samples);
    const p = projection([lon, lat]);
    if (p) pts.push(p);
  }
  if (pts.length < 2) return '';
  return pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`)
    .join(' ');
}

type Transform = { k: number; x: number; y: number };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function WorldMap({
  events,
  selectedId,
  onSelect,
  showFlows,
  severityFilter,
  showCentres = true,
  showBorders = true,
  showLabels = true,
  showGraticule = true,
  focusRegion,
}: {
  events: IntelEvent[];
  selectedId: string | null;
  onSelect: (e: IntelEvent) => void;
  showFlows: boolean;
  severityFilter: Set<IntelEvent['severity']>;
  showCentres?: boolean;
  showBorders?: boolean;
  showLabels?: boolean;
  showGraticule?: boolean;
  focusRegion?: { center: LonLat; zoom: number; key: string } | null;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: MAP_W, h: MAP_H });
  const [tf, setTf] = useState<Transform>({ k: 1, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ sx: number; sy: number; tx: number; ty: number } | null>(null);
  const [hoverCountry, setHoverCountry] = useState<CountryGeo | null>(null);
  const [hoverCentre, setHoverCentre] = useState<FinancialCentre | null>(null);
  const [cursorLL, setCursorLL] = useState<[number, number] | null>(null);

  // Observe the OUTER wrapper so size matches the panel body exactly
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      if (r.width > 0 && r.height > 0) {
        setSize((prev) =>
          prev.w === Math.round(r.width) && prev.h === Math.round(r.height)
            ? prev
            : { w: Math.round(r.width), h: Math.round(r.height) },
        );
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const projection = useMemo(() => {
    const p = geoNaturalEarth1();
    p.fitExtent(
      [
        [0, 0],
        [Math.max(120, size.w), Math.max(120, size.h)],
      ],
      { type: 'Sphere' } as any,
    );
    return p;
  }, [size.w, size.h]);

  const countryGeos = useMemo(() => buildCountryGeos(projection), [projection]);
  // sphere outline removed to prevent fixed boundary when zooming
  const graticulePath = useMemo(() => geoPath(projection)(geoGraticule().extent([[-180, -90], [180, 90]]).step([10, 10])()) ?? '', [projection]);

  const activeEventCountryIds = useMemo(() => {
    const map = new Map<string, IntelEvent[]>();
    for (const e of events) {
      if (!severityFilter.has(e.severity)) continue;
      const id = COUNTRY_NAME_TO_ID[e.country];
      if (!id) continue;
      const arr = map.get(id) ?? [];
      arr.push(e);
      map.set(id, arr);
    }
    return map;
  }, [events, severityFilter]);

  const flowPaths = useMemo(() => {
    return SIMULATED_FLOWS.map((f, i) => {
      const a = CENTRE_BY_ID[f.from];
      const b = CENTRE_BY_ID[f.to];
      if (!a || !b) return null;
      return {
        key: `${f.from}-${f.to}-${i}`,
        d: greatCirclePath(projection, [a.lon, a.lat], [b.lon, b.lat]),
        kind: f.kind,
        strength: f.strength,
      };
    }).filter(Boolean) as Array<{ key: string; d: string; kind: string; strength: number }>;
  }, [projection]);

  useEffect(() => {
    if (!focusRegion) return;
    const p = projection(focusRegion.center);
    if (!p) return;
    const k = focusRegion.zoom;
    const x = size.w / 2 - p[0] * k;
    const y = size.h / 2 - p[1] * k;
    setTf({ k, x, y });
  }, [focusRegion, projection, size.w, size.h]);

  // Wheel zoom attached to the wrapper div (not the inner svg)
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      // Normalize line/page delta modes and support trackpad pinch (ctrlKey)
      const delta = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaMode === 2 ? e.deltaY * el.clientHeight : e.deltaY;
      const factor = Math.exp(-delta * (e.ctrlKey ? 0.008 : 0.0018));
      setTf((prev) => {
        const nextK = clamp(prev.k * factor, 1, 12);
        if (Math.abs(nextK - prev.k) < 1e-5) return prev;
        const actual = nextK / prev.k;
        const nx = mx - (mx - prev.x) * actual;
        const ny = my - (my - prev.y) * actual;
        const minX = size.w * (1 - nextK);
        const minY = size.h * (1 - nextK);
        return {
          k: nextK,
          x: clamp(nx, minX, 0),
          y: clamp(ny, minY, 0),
        };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [size.w, size.h]);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (e.button !== 0) return;
    dragRef.current = { sx: e.clientX, sy: e.clientY, tx: tf.x, ty: tf.y };
    setDragging(true);
  }, [tf.x, tf.y]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.sx;
      const dy = e.clientY - d.sy;
      setTf((prev) => {
        const minX = size.w * (1 - prev.k);
        const minY = size.h * (1 - prev.k);
        return {
          k: prev.k,
          x: clamp(d.tx + dx, minX, 0),
          y: clamp(d.ty + dy, minY, 0),
        };
      });
    };
    const onUp = () => {
      dragRef.current = null;
      setDragging(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragging, size.w, size.h]);

  const onMouseMoveWrap = useCallback((e: React.MouseEvent) => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const mx = (sx - tf.x) / tf.k;
    const my = (sy - tf.y) / tf.k;
    const inv = projection.invert?.([mx, my]);
    if (inv && Number.isFinite(inv[0]) && Number.isFinite(inv[1])) {
      setCursorLL([inv[0], inv[1]]);
    } else {
      setCursorLL(null);
    }
  }, [tf.x, tf.y, tf.k, projection]);

  const resetView = useCallback(() => setTf({ k: 1, x: 0, y: 0 }), []);

  const zoomBy = useCallback((factor: number) => {
    setTf((prev) => {
      const nextK = clamp(prev.k * factor, 1, 12);
      const cx = size.w / 2;
      const cy = size.h / 2;
      const actual = nextK / prev.k;
      const nx = cx - (cx - prev.x) * actual;
      const ny = cy - (cy - prev.y) * actual;
      const minX = size.w * (1 - nextK);
      const minY = size.h * (1 - nextK);
      return { k: nextK, x: clamp(nx, minX, 0), y: clamp(ny, minY, 0) };
    });
  }, [size.w, size.h]);

  return (
    <div
      ref={wrapRef}
      className={cn(
        'relative h-full w-full select-none overflow-hidden bg-bg1',
        dragging ? 'cursor-grabbing' : 'cursor-crosshair',
      )}
      style={{ touchAction: 'none' }}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMoveWrap}
      onMouseLeave={() => setCursorLL(null)}
    >
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${size.w} ${size.h}`}
        preserveAspectRatio="xMidYMid meet"
        className="block"
        role="img"
        aria-label="High-resolution global financial intelligence map"
      >
        <defs>
          <radialGradient id="cf-ocean-glow" cx="50%" cy="50%" r="65%">
            <stop offset="0%" stopColor="var(--cf-accent)" stopOpacity="0.08" />
            <stop offset="100%" stopColor="var(--cf-bg-0)" stopOpacity="0" />
          </radialGradient>
          <filter id="cf-glow-soft" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Ocean base */}
        

        {/* Zoomable / pannable world group */}
        <g transform={`translate(${tf.x},${tf.y}) scale(${tf.k})`}><rect x={-20000} y={-20000} width={40000} height={40000} fill="var(--cf-bg-1)" />
          {showGraticule ? (
            <path
              d={graticulePath}
              fill="none"
              stroke="var(--cf-grid)"
              strokeWidth={0.6 / tf.k}
            />
          ) : null}

          {/* Country polygons */}
          <g>
            {countryGeos.map((cg) => {
              const evs = activeEventCountryIds.get(cg.id);
              const hasCritical = evs?.some((e) => e.severity === 'critical');
              const hasHigh = evs?.some((e) => e.severity === 'high');
              const hasAny = !!evs && evs.length > 0;
              const isHover = hoverCountry?.id === cg.id;

              const fill = hasCritical
                ? 'color-mix(in srgb, var(--cf-neg) 22%, var(--cf-bg-3))'
                : hasHigh
                  ? 'color-mix(in srgb, var(--cf-warn) 16%, var(--cf-bg-3))'
                  : hasAny
                    ? 'color-mix(in srgb, var(--cf-accent) 14%, var(--cf-bg-3))'
                    : isHover
                      ? 'var(--cf-bg-2)'
                      : 'var(--cf-bg-3)';

              return (
                <path
                  key={cg.id + cg.name}
                  d={cg.d}
                  fill={fill}
                  stroke={showBorders ? 'var(--cf-line-2)' : 'none'}
                  strokeWidth={(showBorders ? 0.55 : 0) / tf.k}
                  strokeLinejoin="round"
                  onMouseEnter={() => setHoverCountry(cg)}
                  onMouseLeave={() => setHoverCountry((cur) => (cur?.id === cg.id ? null : cur))}
                  style={{ transition: 'fill 120ms' }}
                />
              );
            })}
          </g>

          {/* Great-circle capital / FX / commodity flows */}
          {showFlows ? (
            <g fill="none" pointerEvents="none">
              {flowPaths.map((fp) => (
                <path
                  key={fp.key}
                  d={fp.d}
                  stroke={
                    fp.kind === 'capital'
                      ? 'var(--cf-accent)'
                      : fp.kind === 'fx'
                        ? 'var(--cf-accent-2)'
                        : 'var(--cf-pos)'
                  }
                  strokeWidth={(0.55 + fp.strength * 1.05) / Math.sqrt(tf.k)}
                  strokeOpacity={0.35 + fp.strength * 0.35}
                  strokeDasharray={`${5 / tf.k} ${4 / tf.k}`}
                />
              ))}
            </g>
          ) : null}

          {/* Financial centres */}
          {showCentres ? (
            <g>
              {CENTRES.map((c) => {
                const p = projection([c.lon, c.lat]);
                if (!p) return null;
                const isHover = hoverCentre?.id === c.id;
                const evs = events.filter(
                  (e) => e.centreId === c.id && severityFilter.has(e.severity),
                );
                const hasCritical = evs.some((e) => e.severity === 'critical');
                const hasHigh = evs.some((e) => e.severity === 'high');

                const r = (c.tier === 1 ? 3.2 : 2.4) / Math.sqrt(tf.k);
                const colour = hasCritical
                  ? 'var(--cf-neg)'
                  : hasHigh
                    ? 'var(--cf-warn)'
                    : evs.length > 0
                      ? 'var(--cf-accent)'
                      : c.kind === 'central-bank'
                        ? 'var(--cf-accent-2)'
                        : 'var(--cf-text-1)';

                return (
                  <g
                    key={c.id}
                    transform={`translate(${p[0].toFixed(1)},${p[1].toFixed(1)})`}
                    onMouseEnter={() => setHoverCentre(c)}
                    onMouseLeave={() => setHoverCentre((cur) => (cur?.id === c.id ? null : cur))}
                    className="cursor-pointer"
                  >
                    {(isHover || tf.k > 2) ? (
                      <circle r={8 / tf.k} fill={colour} fillOpacity={0.16} />
                    ) : null}

                    {c.kind === 'central-bank' ? (
                      <polygon
                        points={`0,${-r * 1.35} ${r * 1.2},0 0,${r * 1.35} ${-r * 1.2},0`}
                        fill={colour}
                        stroke="var(--cf-bg-0)"
                        strokeWidth={0.7 / tf.k}
                      />
                    ) : c.kind === 'exchange' ? (
                      <rect
                        x={-r}
                        y={-r}
                        width={r * 2}
                        height={r * 2}
                        fill={colour}
                        stroke="var(--cf-bg-0)"
                        strokeWidth={0.7 / tf.k}
                      />
                    ) : (
                      <circle
                        r={r}
                        fill={colour}
                        stroke="var(--cf-bg-0)"
                        strokeWidth={0.7 / tf.k}
                      />
                    )}

                    {(showLabels && (c.tier === 1 || isHover || tf.k >= 2.4)) || isHover ? (
                      <text
                        y={-r - 4 / tf.k}
                        textAnchor="middle"
                        fontSize={9 / Math.sqrt(tf.k)}
                        fill={isHover ? 'var(--cf-text-0)' : 'var(--cf-text-1)'}
                        style={{ fontFamily: 'ui-monospace, monospace', pointerEvents: 'none' }}
                      >
                        {c.name}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </g>
          ) : null}

          {/* Event markers */}
          <g>
            {events
              .filter((e) => severityFilter.has(e.severity))
              .map((e, idx) => {
                const c = CENTRE_BY_ID[e.centreId];
                if (!c) return null;
                const p = projection([c.lon, c.lat]);
                if (!p) return null;

                const angle = (idx * 137.5 * Math.PI) / 180;
                const dist = (13 + (idx % 3) * 4) / Math.sqrt(tf.k);
                const ox = p[0] + Math.cos(angle) * dist;
                const oy = p[1] + Math.sin(angle) * dist;
                const selected = selectedId === e.id;
                const r = (selected ? 4.8 : 3.6) / Math.sqrt(tf.k);

                return (
                  <g
                    key={e.id}
                    transform={`translate(${ox.toFixed(1)},${oy.toFixed(1)})`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelect(e);
                    }}
                    onMouseDown={(ev) => ev.stopPropagation()}
                    className="cursor-pointer"
                    role="button"
                    tabIndex={0}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        onSelect(e);
                      }
                    }}
                    aria-label={`${e.headline} (${e.severity}, simulated)`}
                  >
                    <line
                      x1={-Math.cos(angle) * dist}
                      y1={-Math.sin(angle) * dist}
                      x2={0}
                      y2={0}
                      stroke={SEVERITY_COLOR[e.severity]}
                      strokeOpacity={0.55}
                      strokeWidth={0.7 / tf.k}
                    />

                    {e.severity === 'critical' || selected ? (
                      <circle
                        r={r + 3.2 / tf.k}
                        fill="none"
                        stroke={SEVERITY_COLOR[e.severity]}
                        strokeOpacity={0.65}
                        strokeWidth={1 / tf.k}
                        filter="url(#cf-glow-soft)"
                      />
                    ) : null}

                    <circle
                      r={r}
                      fill={CATEGORY_COLOR[e.category]}
                      fillOpacity={0.92}
                      stroke={selected ? 'var(--cf-text-0)' : SEVERITY_COLOR[e.severity]}
                      strokeWidth={(selected ? 1.5 : 0.9) / tf.k}
                    />

                    {e.severity === 'critical' ? (
                      <circle
                        r={r + 1.8 / tf.k}
                        fill="none"
                        stroke="var(--cf-neg)"
                        strokeOpacity={0.85}
                        strokeWidth={0.9 / tf.k}
                      />
                    ) : null}
                  </g>
                );
              })}
          </g>
        </g>
      </svg>

      {/* Zoom controls */}
      <div
        className="absolute right-2 top-2 z-10 flex flex-col gap-1"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => zoomBy(1.4)}
          className="cf-focus h-6 w-6 border border-line bg-bg1/95 text-xs text-t0 hover:border-accent"
          title="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => zoomBy(1 / 1.4)}
          className="cf-focus h-6 w-6 border border-line bg-bg1/95 text-xs text-t0 hover:border-accent"
          title="Zoom out"
        >
          -
        </button>
        <button
          type="button"
          onClick={resetView}
          className="cf-focus h-6 border border-line bg-bg1/95 px-1 text-2xs text-t1 hover:text-t0"
          title="Reset map view"
        >
          1x
        </button>
      </div>

      {/* Zoom readout */}
      <div className="pointer-events-none absolute right-2 bottom-2 z-10 border border-line bg-bg1/95 px-2 py-1 cf-num text-2xs text-t2">
        ZOOM {tf.k.toFixed(1)}x
        {cursorLL ? (
          <span className="ml-2">
            {Math.abs(cursorLL[1]).toFixed(2)}{cursorLL[1] >= 0 ? 'N' : 'S'}{' '}
            {Math.abs(cursorLL[0]).toFixed(2)}{cursorLL[0] >= 0 ? 'E' : 'W'}
          </span>
        ) : null}
      </div>

      {/* Legend */}
      <div className="pointer-events-none absolute bottom-2 left-2 z-10 border border-line bg-bg1/95 px-2 py-1.5">
        <div className="cf-label mb-1">Severity</div>
        <div className="flex items-center gap-2.5 text-2xs text-t1">
          {(['low', 'medium', 'high', 'critical'] as const).map((s) => (
            <span key={s} className="flex items-center gap-1">
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: SEVERITY_COLOR[s] }}
              />
              {s}
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex items-center gap-2.5 text-2xs text-t2">
          <span className="flex items-center gap-1">
            <span className="inline-block h-1.5 w-1.5 bg-t1" /> Exchange
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-1.5 w-1.5 rotate-45 bg-accent2" /> Central bank
          </span>
          <span className="flex items-center gap-1">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-t1" /> Hub
          </span>
        </div>
        <div className="mt-1 text-2xs text-t2">
          Scroll wheel zooms at cursor · Drag to pan · Real 50m coastlines (world-atlas)
        </div>
      </div>

      {/* Hover readout */}
      {(hoverCentre || hoverCountry) ? (
        <div className="pointer-events-none absolute right-2 top-24 z-10 max-w-[240px] border border-line bg-bg1/95 px-2 py-1.5">
          {hoverCentre ? (
            <>
              <div className="cf-label">{hoverCentre.kind.replace('-', ' ')}</div>
              <div className="text-xs font-semibold text-t0">{hoverCentre.name}</div>
              <div className="text-2xs text-t2">{hoverCentre.country}</div>
              <div className="text-2xs text-t1">{hoverCentre.exchange}</div>
              <div className="mt-1 cf-num text-2xs text-t2">
                {hoverCentre.lat.toFixed(2)}°, {hoverCentre.lon.toFixed(2)}°
              </div>
            </>
          ) : hoverCountry ? (
            <>
              <div className="cf-label">Country</div>
              <div className="text-xs font-semibold text-t0">{hoverCountry.name || 'Unknown'}</div>
              <div className="cf-num text-2xs text-t2">ISO {hoverCountry.id}</div>
              {(activeEventCountryIds.get(hoverCountry.id) ?? []).length > 0 ? (
                <div className="mt-1 text-2xs text-warn">
                  {(activeEventCountryIds.get(hoverCountry.id) ?? []).length} active event(s)
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}