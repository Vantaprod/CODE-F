'use client';

import type { ReactNode } from 'react';
import { cn, toneClass } from '@/lib/format';
import { provenanceLabel, provenanceTone, type Provenance } from '@/lib/provenance';
import type { IconName } from '@/lib/nav';

/* ------------------------------------------------------------------ ICON */

const ICON_PATHS: Record<IconName, string> = {
  grid: 'M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z',
  globe: 'M10 2a8 8 0 100 16 8 8 0 000-16zM2 10h16M10 2c2.5 2.5 2.5 13.5 0 16M10 2c-2.5 2.5-2.5 13.5 0 16',
  candles: 'M6 3v3M6 15v2M6 6h0M14 4v3M14 14v3M4 6h4v9H4zM12 7h4v7h-4z',
  brain: 'M7 4a3 3 0 00-3 3 3 3 0 00-1 5.8A3 3 0 006 16a3 3 0 004 1M13 4a3 3 0 013 3 3 3 0 011 5.8A3 3 0 0114 16a3 3 0 01-4 1M10 3v14',
  flask: 'M7 2h6M8 2v6l-4 8a1 1 0 001 2h10a1 1 0 001-2l-4-8V2M6.5 12h7',
  terminal: 'M3 4h14v12H3zM6 8l2.5 2L6 12M10 12h5',
  bolt: 'M11 2L4 11h5l-1 7 7-9h-5z',
  shield: 'M10 2l7 3v6c0 4-3 6.5-7 7-4-.5-7-3-7-7V5z',
  wallet: 'M3 6h14v11H3zM3 6l0-2h11v2M14 11h3',
  chart: 'M3 17V3M3 17h14M6 13l3-4 3 2 4-6',
  bell: 'M10 2a5 5 0 00-5 5v4l-2 3h14l-2-3V7a5 5 0 00-5-5zM8 17a2 2 0 004 0',
  database: 'M10 3c-4 0-6 1-6 2s2 2 6 2 6-1 6-2-2-2-6-2zM4 5v5c0 1 2 2 6 2s6-1 6-2V5M4 10v5c0 1 2 2 6 2s6-1 6-2v-5',
  gear: 'M10 6.5A3.5 3.5 0 1010 13.5 3.5 3.5 0 0010 6.5zM10 2v2M10 16v2M2 10h2M16 10h2M4.5 4.5l1.5 1.5M14 14l1.5 1.5M15.5 4.5L14 6M6 14l-1.5 1.5',
  link: 'M8 12a3 3 0 004 0l3-3a3 3 0 00-4-4l-1 1M12 8a3 3 0 00-4 0l-3 3a3 3 0 004 4l1-1',
  audit: 'M5 2h10a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V3a1 1 0 011-1zM7 7h6M7 10h6M7 13h4',
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20" width="14" height="14" fill="none"
      stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"
      className={className} aria-hidden="true"
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

/* ----------------------------------------------------------------- PANEL */

export function Panel({
  title, subtitle, right, children, className, bodyClassName, density = 'normal',
}: {
  title: string;
  subtitle?: string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  density?: 'normal' | 'tight';
}) {
  return (
    <section className={cn('cf-panel flex min-h-0 flex-col overflow-hidden', className)}>
      <header className="cf-panel-head shrink-0">
        <div className="min-w-0">
          <h2 className="cf-label truncate">{title}</h2>
          {subtitle ? <p className="truncate text-2xs text-t2">{subtitle}</p> : null}
        </div>
        {right ? <div className="shrink-0">{right}</div> : null}
      </header>
      <div className={cn('min-h-0 flex-1 overflow-auto', density === 'tight' ? 'p-2' : 'p-3', bodyClassName)}>
        {children}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------- STAT */

export function Stat({
  label, value, delta, tone = 'muted', hint, unit,
}: {
  label: string;
  value: string;
  delta?: string;
  tone?: 'pos' | 'neg' | 'warn' | 'accent' | 'muted';
  hint?: string;
  unit?: string;
}) {
  return (
    <div className="min-w-0 border border-line bg-bg1 px-2.5 py-2">
      <div className="cf-label truncate">{label}</div>
      <div className="mt-0.5 flex items-baseline gap-1">
        <span className="cf-num truncate text-[15px] font-semibold text-t0">{value}</span>
        {unit ? <span className="text-2xs text-t2">{unit}</span> : null}
      </div>
      {delta ? <div className={cn('cf-num mt-0.5 text-2xs', toneClass(tone))}>{delta}</div> : null}
      {hint ? <div className="mt-0.5 truncate text-2xs text-t2">{hint}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ BADGE */

export function Badge({
  children, tone = 'muted', className,
}: {
  children: ReactNode;
  tone?: 'pos' | 'neg' | 'warn' | 'accent' | 'muted';
  className?: string;
}) {
  const base = 'inline-flex items-center gap-1 border px-1.5 py-[1px] text-2xs font-semibold uppercase tracking-wider';
  const map: Record<string, string> = {
    pos: 'border-pos/40 text-pos',
    neg: 'border-neg/40 text-neg',
    warn: 'border-warn/40 text-warn',
    accent: 'border-accent/40 text-accent',
    muted: 'border-line2 text-t2',
  };
  return <span className={cn(base, map[tone], className)}>{children}</span>;
}

/* ------------------------------------------------------- PROVENANCE BADGE */

export function ProvenanceBadge({ p, showSource = false }: { p: Provenance; showSource?: boolean }) {
  const tone = provenanceTone(p);
  return (
    <span className="inline-flex items-center gap-1.5" title={p.note ?? p.source}>
      <Badge tone={tone}>{provenanceLabel(p)}</Badge>
      {showSource ? <span className="truncate text-2xs text-t2">{p.source}</span> : null}
    </span>
  );
}

/* ----------------------------------------------------------- SECTION HEAD */

export function SectionHeader({
  title, description, right,
}: {
  title: string;
  description?: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-end justify-between gap-4 border-b border-line pb-2">
      <div className="min-w-0">
        <h1 className="text-[17px] font-semibold tracking-tight text-t0">{title}</h1>
        {description ? <p className="mt-0.5 max-w-3xl text-xs text-t1">{description}</p> : null}
      </div>
      {right ? <div className="shrink-0">{right}</div> : null}
    </div>
  );
}

/* ----------------------------------------------------------- EMPTY STATE */

export function EmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-1 border border-dashed border-line px-4 py-6 text-center">
      <div className="cf-label">{title}</div>
      <p className="max-w-md text-xs text-t2">{message}</p>
    </div>
  );
}

/* ------------------------------------------------------------ DATA TABLE */

export function DataTable<T>({
  columns, rows, rowKey, onRowClick, selectedKey,
}: {
  columns: Array<{ key: string; header: string; align?: 'left' | 'right'; width?: string; render: (row: T) => ReactNode }>;
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  selectedKey?: string | null;
}) {
  return (
    <div className="min-w-0 overflow-auto">
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-bg1">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                style={{ width: c.width }}
                className={cn(
                  'cf-label border-b border-line px-2 py-1.5 font-semibold',
                  c.align === 'right' ? 'text-right' : 'text-left',
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const k = rowKey(r);
            return (
              <tr
                key={k}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                className={cn(
                  'border-b border-line/60 cf-row-hover',
                  onRowClick ? 'cursor-pointer' : '',
                  selectedKey === k ? 'bg-accent/10' : '',
                )}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={cn('px-2 py-1 whitespace-nowrap', c.align === 'right' ? 'text-right' : 'text-left')}
                  >
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {rows.length === 0 ? (
        <div className="px-3 py-6 text-center text-xs text-t2">No rows.</div>
      ) : null}
    </div>
  );
}