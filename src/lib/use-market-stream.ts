'use client';

import { useEffect, useRef, useState } from 'react';
import type { OrderBook, Trade } from '@/lib/adapters/types';

export type StreamQuote = {
  symbol: string;
  ok: boolean;
  data?: { last: number; changePct: number; bid?: number | null; ask?: number | null };
  provenance?: { kind: string; source: string; note?: string };
};

const WS_WATCHDOG_MS = 4000;

export type MarketStreamState = {
  results: StreamQuote[];
  transport: 'ws' | 'sse' | 'poll' | 'none';
  connected: boolean;
  lastAt: number | null;
  error: string | null;
};

export type BookStreamState = {
  data: OrderBook | null;
  transport: 'ws' | 'poll' | 'none';
  connected: boolean;
  lastAt: number | null;
  error: string | null;
  provenance: { kind: string; source: string; note?: string } | null;
};

export type TradeStreamState = {
  data: Trade[];
  transport: 'ws' | 'poll' | 'none';
  connected: boolean;
  lastAt: number | null;
  error: string | null;
  provenance: { kind: string; source: string; note?: string } | null;
};

function useQuotesHook(symbolsKey: string, pollMs = 15000): MarketStreamState {
  const [state, setState] = useState<MarketStreamState>({
    results: [], transport: 'none', connected: false, lastAt: null, error: null,
  });
  const wsRef = useRef<WebSocket | null>(null);
  const esRef = useRef<EventSource | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!symbolsKey) return;
    let cancelled = false;
    const syms = symbolsKey.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);

    const apply = (results: StreamQuote[]) => {
      if (cancelled) return;
      setState((prev) => ({ ...prev, results, lastAt: Date.now(), error: null, connected: true }));
    };

    const startPolling = () => {
      if (pollRef.current) return;
      const run = async () => {
        try {
          const res = await fetch(`/api/quotes?symbols=${encodeURIComponent(symbolsKey)}`, { cache: 'no-store' });
          const body = await res.json();
          if (!cancelled && body?.ok && body.data?.results) {
            apply(body.data.results as StreamQuote[]);
            setState((prev) => ({ ...prev, transport: 'poll' }));
          }
        } catch (e) {
          if (!cancelled) setState((prev) => ({ ...prev, connected: false, error: String(e) }));
        }
      };
      run();
      pollRef.current = setInterval(run, pollMs);
    };

    const startSSE = () => {
      if (esRef.current) return;
      try {
        const es = new EventSource(`/api/stream/quotes?symbols=${encodeURIComponent(symbolsKey)}`);
        esRef.current = es;
        es.onopen = () => { if (!cancelled) setState((prev) => ({ ...prev, transport: 'sse', connected: true })); };
        es.addEventListener('quotes', (ev) => {
          try {
            const data = JSON.parse((ev as MessageEvent).data);
            if (data?.results) apply(data.results as StreamQuote[]);
          } catch {}
        });
        es.onerror = () => {
          es.close(); esRef.current = null;
          if (!cancelled) startPolling();
        };
      } catch { startPolling(); }
    };

    const startWS = () => {
      if (wsRef.current) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
        wsRef.current = ws;
        ws.onopen = () => {
          if (cancelled) return;
          ws.send(JSON.stringify({ type: 'subscribe-quotes', symbols: syms }));
          setState((prev) => ({ ...prev, transport: 'ws', connected: true, error: null }));
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === 'quotes' && msg.data?.results) {
              apply(msg.data.results as StreamQuote[]);
              setState((prev) => ({ ...prev, transport: 'ws', connected: true }));
            }
          } catch {}
        };
        ws.onclose = () => {
          wsRef.current = null;
          if (cancelled) return;
          startSSE();
          reconnectRef.current = setTimeout(() => { if (!cancelled) startWS(); }, 15000);
        };
      } catch { startSSE(); }
    };

    startWS();

    return () => {
      cancelled = true;
      if (wsRef.current) { try { wsRef.current.close(); } catch {} wsRef.current = null; }
      if (esRef.current) { try { esRef.current.close(); } catch {} esRef.current = null; }
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      if (reconnectRef.current) { clearTimeout(reconnectRef.current); reconnectRef.current = null; }
    };
  }, [symbolsKey, pollMs]);

  return state;
}

export function useMarketStream(symbols: string[], pollMs = 15000): MarketStreamState {
  return useQuotesHook(symbols.join(','), pollMs);
}

function useSingleChannelHook<T>(
  symbol: string | null,
  channel: 'book' | 'trades',
  pollPath: (s: string) => string,
  pollMs: number,
): {
  data: T | null;
  transport: 'ws' | 'poll' | 'none';
  connected: boolean;
  lastAt: number | null;
  error: string | null;
  provenance: { kind: string; source: string; note?: string } | null;
} {
  const [state, setState] = useState<{
    data: T | null; transport: 'ws' | 'poll' | 'none';
    connected: boolean; lastAt: number | null; error: string | null;
    provenance: { kind: string; source: string; note?: string } | null;
  }>({ data: null, transport: 'none', connected: false, lastAt: null, error: null, provenance: null });
  const wsRef = useRef<WebSocket | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const reconnectRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);

  useEffect(() => {
    if (!symbol) return;
    let cancelled = false;
    const sym = symbol.toUpperCase();

    const startPolling = () => {
      if (pollRef.current) return;
      const run = async () => {
        try {
          const res = await fetch(pollPath(sym), { cache: 'no-store' });
          const body = await res.json();
          if (cancelled) return;
          if (body?.ok && body.data) {
            setState({
              data: body.data as T,
              transport: 'poll',
              connected: true,
              lastAt: Date.now(),
              error: null,
              provenance: body.provenance ?? null,
            });
          } else if (body?.error) {
            setState({ data: null, transport: 'poll', connected: true, lastAt: Date.now(), error: body.error, provenance: body.provenance ?? null });
          }
        } catch (e) {
          if (!cancelled) setState((prev) => ({ ...prev, connected: false, error: String(e) }));
        }
      };
      run();
      pollRef.current = setInterval(run, pollMs);
    };

    const startWS = () => {
      if (wsRef.current) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
        wsRef.current = ws;
        ws.onopen = () => {
          if (cancelled) return;
          ws.send(JSON.stringify({ type: 'subscribe-' + channel, symbol: sym }));
          const __watchdog = setTimeout(() => {
            if (cancelled) return;
            const cur = stateRef.current;
            if (!cur.data && !cur.error) { try { ws.close(); } catch {} }
          }, WS_WATCHDOG_MS);
          ws.addEventListener('message', () => clearTimeout(__watchdog), { once: true });
          ws.addEventListener('close', () => clearTimeout(__watchdog), { once: true });
          setState((prev) => ({ ...prev, transport: 'ws', connected: true, error: null }));
        };
        ws.onmessage = (ev) => {
          try {
            const msg = JSON.parse(ev.data);
            if (msg.type === channel && msg.symbol === sym) {
              if (msg.data) {
                setState({
                  data: msg.data as T,
                  transport: 'ws',
                  connected: true,
                  lastAt: Date.now(),
                  error: null,
                  provenance: msg.provenance ?? null,
                });
              } else if (msg.error) {
                setState({ data: null, transport: 'ws', connected: true, lastAt: Date.now(), error: msg.error, provenance: msg.provenance ?? null });
              }
            }
          } catch {}
        };
        ws.onclose = () => {
          wsRef.current = null;
          if (cancelled) return;
          startPolling();
          reconnectRef.current = setTimeout(() => { if (!cancelled) startWS(); }, 15000);
        };
      } catch { startPolling(); }
    };

    startWS();

    return () => {
      cancelled = true;
      if (wsRef.current) { try { wsRef.current.close(); } catch {} wsRef.current = null; }
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      if (reconnectRef.current) { clearTimeout(reconnectRef.current); reconnectRef.current = null; }
    };
  }, [symbol, channel, pollMs, pollPath]);

  return state;
}

export function useBookStream(symbol: string | null, pollMs = 3000): BookStreamState {
  const s = useSingleChannelHook<OrderBook>(symbol, 'book', (sym) => `/api/orderbook?symbol=${encodeURIComponent(sym)}&depth=20`, pollMs);
  return {
    data: s.data,
    transport: s.transport,
    connected: s.connected,
    lastAt: s.lastAt,
    error: s.error,
    provenance: s.provenance,
  };
}

export function useTradeStream(symbol: string | null, pollMs = 3000): TradeStreamState {
  const s = useSingleChannelHook<Trade[]>(symbol, 'trades', (sym) => `/api/trades?symbol=${encodeURIComponent(sym)}&limit=20`, pollMs);
  return {
    data: s.data ?? [],
    transport: s.transport,
    connected: s.connected,
    lastAt: s.lastAt,
    error: s.error,
    provenance: s.provenance,
  };
}