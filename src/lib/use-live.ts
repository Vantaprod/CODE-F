'use client';

import { useEffect, useRef, useState } from 'react';
import type { Provenance, ProvenanceKind } from '@/lib/provenance';

export type LiveState<T> = {
  data: T | null;
  loading: boolean;
  error: string | null;
  provenance: Provenance | null;
  asOf: string | null;
};

type Envelope<T> = {
  ok: boolean;
  data?: T;
  error?: string;
  provenance?: { kind: ProvenanceKind; source: string; note?: string };
  asOf?: string | null;
};

export function useLive<T>(url: string, intervalMs = 15000): LiveState<T> {
  const [state, setState] = useState<LiveState<T>>({
    data: null,
    loading: true,
    error: null,
    provenance: null,
    asOf: null,
  });
  const aborter = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      aborter.current?.abort();
      const ctrl = new AbortController();
      aborter.current = ctrl;
      try {
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        const body = (await res.json()) as Envelope<T>;
        if (cancelled) return;
        const prov = body.provenance
          ? {
              kind: body.provenance.kind,
              source: body.provenance.source,
              asOf: body.asOf ?? null,
              note: body.provenance.note,
            }
          : null;
        if (!body.ok) {
          setState({
            data: null,
            loading: false,
            error: typeof body.error === 'string' ? body.error : 'Adapter error',
            provenance: prov,
            asOf: body.asOf ?? null,
          });
        } else {
          setState({
            data: (body.data ?? null) as T | null,
            loading: false,
            error: null,
            provenance: prov,
            asOf: body.asOf ?? null,
          });
        }
      } catch (e) {
        if (cancelled) return;
        if ((e as Error).name === 'AbortError') return;
        setState({ data: null, loading: false, error: String(e), provenance: null, asOf: null });
      }
    };

    run();
    const iv = setInterval(run, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(iv);
      aborter.current?.abort();
    };
  }, [url, intervalMs]);

  return state;
}