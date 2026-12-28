'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/format';

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
};

export type SelectGroup = {
  label: string;
  options: SelectOption[];
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<SelectOption | SelectGroup>;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
};

function isGroup(o: SelectOption | SelectGroup): o is SelectGroup {
  return 'options' in o && Array.isArray((o as SelectGroup).options);
}

function flatten(options: ReadonlyArray<SelectOption | SelectGroup>): SelectOption[] {
  const out: SelectOption[] = [];
  for (const o of options) {
    if (isGroup(o)) out.push(...o.options);
    else out.push(o);
  }
  return out;
}

export function Select({
  value,
  onChange,
  options,
  disabled = false,
  ariaLabel,
  placeholder = 'Select...',
  size = 'sm',
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, width: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const flat = useMemo(() => flatten(options), [options]);
  const current = useMemo(() => flat.find((o) => o.value === value), [flat, value]);
  const currentIndex = useMemo(() => flat.findIndex((o) => o.value === value), [flat, value]);

  const close = useCallback(() => { setOpen(false); setHighlight(-1); }, []);

  const computePos = useCallback(() => {
    if (!btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const menuHeight = Math.min(320, flat.length * 28 + 16);
    const vh = window.innerHeight;
    const spaceBelow = vh - r.bottom;
    const openUp = spaceBelow < menuHeight && r.top > menuHeight;
    setMenuPos({
      top: openUp ? r.top - menuHeight - 4 : r.bottom + 4,
      left: r.left,
      width: r.width,
    });
  }, [flat.length]);

  const openMenu = useCallback(() => {
    if (disabled) return;
    computePos();
    setOpen(true);
    setHighlight(currentIndex >= 0 ? currentIndex : 0);
  }, [disabled, computePos, currentIndex]);

  const selectValue = useCallback((v: string) => {
    const opt = flat.find((o) => o.value === v);
    if (!opt || opt.disabled) return;
    onChange(v);
    close();
    btnRef.current?.focus();
  }, [flat, onChange, close]);

  const moveHighlight = useCallback((dir: 1 | -1) => {
    setHighlight((prev) => {
      if (flat.length === 0) return -1;
      let next = prev;
      for (let i = 0; i < flat.length; i++) {
        next = (next + dir + flat.length) % flat.length;
        if (!flat[next].disabled) return next;
      }
      return prev;
    });
  }, [flat]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      close();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    const onAny = () => computePos();
    window.addEventListener('scroll', onAny, true);
    window.addEventListener('resize', onAny);
    return () => {
      window.removeEventListener('scroll', onAny, true);
      window.removeEventListener('resize', onAny);
    };
  }, [open, computePos]);

  const onKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); moveHighlight(1); break;
      case 'ArrowUp': e.preventDefault(); moveHighlight(-1); break;
      case 'Home': e.preventDefault(); setHighlight(0); break;
      case 'End': e.preventDefault(); setHighlight(flat.length - 1); break;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const opt = flat[highlight];
        if (opt && !opt.disabled) selectValue(opt.value);
        break;
      }
      case 'Escape': e.preventDefault(); close(); btnRef.current?.focus(); break;
      case 'Tab': close(); break;
    }
  }, [disabled, open, openMenu, moveHighlight, flat, highlight, selectValue, close]);

  useEffect(() => {
    if (!open || highlight < 0 || !menuRef.current) return;
    const el = menuRef.current.querySelector(`[data-idx="${highlight}"]`);
    if (el) (el as HTMLElement).scrollIntoView({ block: 'nearest' });
  }, [open, highlight]);

  const sizeClass = size === 'xs' ? 'px-1.5 py-0.5 text-2xs' : size === 'md' ? 'px-3 py-1.5 text-sm' : 'px-2 py-1 text-xs';

  let idx = -1;

  const menuContent = (
    <div
      ref={menuRef}
      role="listbox"
      aria-label={ariaLabel}
      style={{
        position: 'fixed',
        top: menuPos.top,
        left: menuPos.left,
        width: Math.max(menuPos.width, 180),
        maxHeight: 320,
        zIndex: 100,
      }}
      className="overflow-y-auto border border-line2 bg-bg2 shadow-2xl"
    >
      {options.map((o) => {
        if (isGroup(o)) {
          return (
            <div key={o.label}>
              <div className="sticky top-0 bg-bg2 px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-t2">
                {o.label}
              </div>
              {o.options.map((opt) => {
                idx++;
                const i = idx;
                const selected = opt.value === value;
                const hi = i === highlight;
                return (
                  <div
                    key={opt.value}
                    data-idx={i}
                    role="option"
                    aria-selected={selected}
                    aria-disabled={opt.disabled}
                    onMouseEnter={() => !opt.disabled && setHighlight(i)}
                    onClick={() => !opt.disabled && selectValue(opt.value)}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-2 px-2 py-[5px] text-xs',
                      opt.disabled ? 'cursor-not-allowed text-t2' : hi ? 'bg-accent/15 text-t0' : 'text-t1',
                      selected && 'font-semibold text-t0',
                    )}
                  >
                    <span className="truncate">{opt.label}</span>
                    {selected ? <span className="text-accent">✓</span> : null}
                  </div>
                );
              })}
            </div>
          );
        }
        idx++;
        const i = idx;
        const selected = o.value === value;
        const hi = i === highlight;
        return (
          <div
            key={o.value}
            data-idx={i}
            role="option"
            aria-selected={selected}
            aria-disabled={o.disabled}
            onMouseEnter={() => !o.disabled && setHighlight(i)}
            onClick={() => !o.disabled && selectValue(o.value)}
            className={cn(
              'flex cursor-pointer items-center justify-between gap-2 px-2 py-[5px] text-xs',
              o.disabled ? 'cursor-not-allowed text-t2' : hi ? 'bg-accent/15 text-t0' : 'text-t1',
              selected && 'font-semibold text-t0',
            )}
          >
            <span className="truncate">{o.label}</span>
            {selected ? <span className="text-accent">✓</span> : null}
          </div>
        );
      })}
    </div>
  );

  return (
    <div className={cn('relative inline-block', className)}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKeyDown}
        className={cn(
          'cf-focus flex w-full items-center justify-between gap-2 border border-line bg-bg2 text-left text-t0',
          'hover:border-line2 disabled:cursor-not-allowed disabled:opacity-50',
          sizeClass,
        )}
      >
        <span className="truncate">
          {current ? current.label : <span className="text-t2">{placeholder}</span>}
        </span>
        <svg viewBox="0 0 10 6" width="9" height="6" className="shrink-0 text-t2" aria-hidden="true">
          <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && typeof document !== 'undefined' ? createPortal(menuContent, document.body) : null}
    </div>
  );
}