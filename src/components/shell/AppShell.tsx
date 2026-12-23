'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { NAV, ALL_NAV_ITEMS, findNavItem } from '@/lib/nav';
import { cn } from '@/lib/format';
import { Badge, Icon } from '@/components/ui/primitives';
import { Select } from '@/components/ui/Select';
import { useMarketStream } from '@/lib/use-market-stream';
import { useSession } from '@/lib/use-session';

export type TradingMode = 'observe' | 'paper' | 'supervised' | 'autonomous';

const MODE_META: Record<TradingMode, { label: string; tone: 'muted' | 'accent' | 'warn' | 'neg'; hint: string }> = {
  observe:    { label: 'OBSERVE ONLY',    tone: 'muted',  hint: 'No order path is armed. Read-only.' },
  paper:      { label: 'PAPER TRADING',   tone: 'accent', hint: 'Orders route to the paper engine only.' },
  supervised: { label: 'SUPERVISED LIVE', tone: 'warn',   hint: 'Every live order requires manual approval.' },
  autonomous: { label: 'AUTONOMOUS LIVE', tone: 'neg',    hint: 'Requires separate authorisation from the risk authority.' },
};

const TICKER_SYMBOLS = ['BTCUSD', 'ETHUSD', 'SPX', 'NDX', 'EURUSD', 'XAUUSD'];

function Ticker() {
  const stream = useMarketStream(TICKER_SYMBOLS, 15000);

  const items = stream.results
    .filter((r) => r.ok && r.data)
    .map((r) => ({
      symbol: r.symbol,
      last: r.data!.last,
      changePct: r.data!.changePct,
      kind: r.provenance?.kind ?? 'unknown',
    }));

  if (items.length === 0 && stream.error) {
    return (
      <div className="hidden min-w-0 items-center gap-2 overflow-hidden lg:flex">
        <Badge tone="neg">MARKET DATA UNAVAILABLE</Badge>
      </div>
    );
  }

  const transportLabel =
    stream.transport === 'ws' ? 'WS LIVE' :
    stream.transport === 'sse' ? 'SSE LIVE' :
    stream.transport === 'poll' ? 'POLLED' :
    'CONNECTING';

  return (
    <div className="hidden min-w-0 items-center gap-3 overflow-hidden lg:flex" aria-label="Live market ticker">
      {items.map((t) => (
        <span key={t.symbol} className="flex shrink-0 items-center gap-1.5">
          <span className="text-2xs font-semibold tracking-wider text-t2">{t.symbol.replace('USD', '')}</span>
          <span className="cf-num text-2xs text-t0">{t.last.toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
          <span className={cn('cf-num text-2xs', t.changePct >= 0 ? 'text-pos' : 'text-neg')}>
            {t.changePct >= 0 ? '+' : '-'}{Math.abs(t.changePct).toFixed(2)}%
          </span>
        </span>
      ))}
      {items.length > 0 ? (
        <Badge tone={stream.transport === 'ws' ? 'accent' : 'warn'} className="ml-1 shrink-0">
          {transportLabel}
        </Badge>
      ) : null}
    </div>
  );
}

function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState('');
  useEffect(() => { if (!open) setQ(''); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return ALL_NAV_ITEMS;
    return ALL_NAV_ITEMS.filter((i) => i.label.toLowerCase().includes(term) || i.href.includes(term));
  }, [q]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
    >
      <div className="w-full max-w-xl border border-line2 bg-bg2 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Jump to workspace…"
          className="w-full border-b border-line bg-transparent px-3 py-2.5 text-sm text-t0 placeholder:text-t2 focus:outline-none"
        />
        <ul className="max-h-72 overflow-auto py-1">
          {results.map((i) => (
            <li key={i.href}>
              <Link href={i.href} onClick={onClose} className="flex items-center gap-2.5 px-3 py-1.5 text-xs text-t1 cf-row-hover">
                <Icon name={i.icon} className="text-t2" />
                <span className="text-t0">{i.label}</span>
                <span className="ml-auto cf-num text-2xs text-t2">{i.href}</span>
              </Link>
            </li>
          ))}
          {results.length === 0 ? <li className="px-3 py-4 text-center text-xs text-t2">No match.</li> : null}
        </ul>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const current = findNavItem(pathname);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const session = useSession();
  useEffect(() => {
    if (!session) return;
    if (!session.authRequired) return;
    if (session.authenticated) return;
    if (pathname === '/login') return;
    window.location.href = '/login';
  }, [session, pathname]);
  const [mode, setMode] = useState<TradingMode>('observe');
  const [modeLoaded, setModeLoaded] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem('codef.theme');
    if (stored === 'light' || stored === 'dark') setTheme(stored);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('light', theme === 'light');
    root.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('codef.theme', theme);
  }, [theme]);

  // Load mode from server
  useEffect(() => {
    let cancelled = false;
    fetch('/api/mode', { cache: 'no-store' })
      .then((r) => r.json())
      .then((body) => {
        if (cancelled) return;
        if (body?.ok && typeof body.data?.mode === 'string') {
          setMode(body.data.mode as TradingMode);
        }
        setModeLoaded(true);
      })
      .catch(() => setModeLoaded(true));
    return () => { cancelled = true; };
  }, []);

  const changeMode = useCallback(async (next: string) => {
    setMode(next as TradingMode);
    try {
      await fetch('/api/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: next }),
      });
    } catch {
      // revert on error
      fetch('/api/mode', { cache: 'no-store' })
        .then((r) => r.json())
        .then((body) => { if (body?.ok) setMode(body.data.mode as TradingMode); })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => { setNavOpen(false); }, [pathname]);

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);
  const handleLogout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  }, []);

  if (pathname === '/login') return <>{children}</>;
  const modeMeta = MODE_META[mode];

  const modeOptions = (Object.keys(MODE_META) as TradingMode[]).map((m) => ({
    value: m,
    label: MODE_META[m].label,
  }));

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg0 text-t0">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-56 shrink-0 flex-col border-r border-line bg-bg1 transition-transform lg:static lg:translate-x-0',
          navOpen ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line px-3">
          <span className="flex h-6 w-6 items-center justify-center border border-accent/60 bg-accent/10">
            <span className="cf-num text-2xs font-bold text-accent">CF</span>
          </span>
          <div className="min-w-0 leading-none">
            <div className="truncate text-[12px] font-bold tracking-[0.14em] text-t0">CODE-F</div>
            <div className="truncate text-[9px] tracking-[0.18em] text-t2">FINANCIAL INTELLIGENCE</div>
          </div>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto py-2" aria-label="Primary">
          {NAV.map((group) => (
            <div key={group.title} className="mb-3">
              <div className="px-3 pb-1 text-[9px] font-semibold uppercase tracking-[0.16em] text-t2">
                {group.title}
              </div>
              <ul>
                {group.items.map((item) => {
                  const active = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className={cn(
                          'cf-focus flex items-center gap-2.5 border-l-2 px-3 py-[6px] text-xs transition-colors',
                          active
                            ? 'border-accent bg-accent/10 text-t0'
                            : 'border-transparent text-t1 hover:bg-bg3 hover:text-t0',
                        )}
                        aria-current={active ? 'page' : undefined}
                      >
                        <Icon name={item.icon} className={active ? 'text-accent' : 'text-t2'} />
                        <span className="truncate">{item.label}</span>
                        {item.signature ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-accent2" aria-hidden="true" /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-line px-3 py-2">
          <div className="cf-label">Build</div>
          <div className="cf-num text-2xs text-t2">Phase 5 · paper engine live</div>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" />
            <span className="text-2xs text-t2">No live broker</span>
          </div>
        </div>
      </aside>

      {navOpen ? (
        <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setNavOpen(false)} aria-hidden="true" />
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-11 shrink-0 items-center gap-3 border-b border-line bg-bg1 px-3">
          <button
            type="button"
            onClick={() => setNavOpen((v) => !v)}
            className="cf-focus border border-line px-2 py-1 text-2xs text-t1 lg:hidden"
            aria-label="Toggle navigation"
          >
            MENU
          </button>

          <div className="hidden min-w-0 shrink-0 items-center gap-2 sm:flex">
            <span className="cf-label">Workspace</span>
            <span className="truncate text-xs font-medium text-t0">{current?.label ?? 'Overview'}</span>
          </div>

          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="cf-focus hidden min-w-0 flex-1 items-center gap-2 border border-line bg-bg2 px-2.5 py-1 text-left text-xs text-t2 hover:border-line2 md:flex"
          >
            <span className="truncate">Search workspaces, instruments, commands…</span>
            <kbd className="cf-num ml-auto shrink-0 border border-line px-1 text-2xs text-t2">Ctrl K</kbd>
          </button>

          <Ticker />

          <div className="ml-auto flex shrink-0 items-center gap-2">
            <Badge tone={modeMeta.tone} className="hidden sm:inline-flex">{modeMeta.label}</Badge>
            <Select
              value={mode}
              onChange={changeMode}
              options={modeOptions}
              size="xs"
              ariaLabel="Trading mode"
              className="min-w-[150px]"
            />
            <button
              type="button"
              onClick={toggleTheme}
              className="cf-focus border border-line bg-bg2 px-2 py-1 text-2xs text-t1 hover:text-t0"
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? 'LIGHT' : 'DARK'}
            </button>

            {session?.authRequired ? (
              <button
                type="button"
                onClick={handleLogout}
                className="cf-focus border border-line bg-bg2 px-2 py-1 text-2xs text-t1 hover:text-t0"
                title={'Signed in as ' + (session.user ?? 'user') + ' — click to sign out'}
              >
                SIGN OUT
              </button>
            ) : null}
            <span className="hidden items-center gap-1.5 border border-line bg-bg2 px-2 py-1 xl:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-warn" aria-hidden="true" />
              <span className="text-2xs text-t2">PAPER ENGINE ONLY</span>
            </span>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-auto bg-bg0 p-3">{children}</main>

        <footer className="flex h-6 shrink-0 items-center gap-3 border-t border-line bg-bg1 px-3 text-[9px] tracking-wide text-t2">
          <span>CODE-F</span>
          <span className="hidden sm:inline">Real market data. Paper trading engine live. No live broker.</span>
          <span className="ml-auto hidden md:inline">Educational &amp; research environment. Not investment advice.</span>
        </footer>
      </div>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  );
}