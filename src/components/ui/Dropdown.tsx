"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/format";

export type DropdownOption = {
  value: string;
  label: string;
  sublabel?: string;
  disabled?: boolean;
};

export function Dropdown({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = "Select...",
  searchable = true,
  className,
  menuClassName,
  width = 260,
}: {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  placeholder?: string;
  searchable?: boolean;
  className?: string;
  menuClassName?: string;
  width?: number;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const current = useMemo(
    () => options.find((o) => o.value === value) ?? null,
    [options, value]
  );

  const filtered = useMemo(() => {
    if (!searchable || !query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.sublabel ?? "").toLowerCase().includes(q)
    );
  }, [options, query, searchable]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus(), 30);
      return () => clearTimeout(t);
    }
    return;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const idx = filtered.findIndex((o) => o.value === value);
    setActive(idx >= 0 ? idx : 0);
  }, [open, filtered, value]);

  const commit = (opt: DropdownOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    setQuery("");
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(filtered.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opt = filtered[active];
      if (opt) commit(opt);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      setQuery("");
    }
  };

  return (
    <div ref={rootRef} className={cn("relative inline-block", className)}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onKeyDown}
        className="cf-focus flex w-full items-center justify-between gap-2 border border-line bg-bg2 px-2 py-1 text-left text-xs text-t0 hover:border-accent"
      >
        <span className="truncate">
          {current ? current.label : placeholder}
        </span>
        <span className="ml-1 text-t2 text-2xs">v</span>
      </button>

      {open ? (
        <div
          role="listbox"
          className={cn(
            "absolute left-0 z-50 mt-1 border border-line bg-bg1 shadow-lg shadow-black/50",
            menuClassName
          )}
          style={{ width }}
        >
          {searchable ? (
            <div className="border-b border-line p-1">
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActive(0);
                }}
                onKeyDown={onKeyDown}
                placeholder="Search..."
                className="cf-focus w-full border border-line bg-bg2 px-2 py-1 text-2xs text-t0"
              />
            </div>
          ) : null}

          <div className="max-h-72 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-2 text-2xs text-t2">No matches</div>
            ) : (
              filtered.map((o, i) => (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={o.value === value}
                  disabled={o.disabled}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => commit(o)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-2 py-1 text-left text-xs",
                    o.disabled
                      ? "cursor-not-allowed text-t2 opacity-50"
                      : i === active
                      ? "bg-accent/15 text-accent"
                      : "text-t1 hover:bg-bg2 hover:text-t0"
                  )}
                >
                  <span className="truncate">{o.label}</span>
                  {o.sublabel ? (
                    <span className="cf-num ml-2 shrink-0 text-2xs text-t2">
                      {o.sublabel}
                    </span>
                  ) : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}