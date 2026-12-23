'use client';

import { useEffect, useState } from 'react';

export type SSEState<T> = {
  data: T | null;
  connected: boolean;
  error: string | null;
  lastAt: number | null;
};

export function useSSE<T>(url: string | null, eventName = 'message'): SSEState<T> {
  const [state, setState] = useState<SSEState<T>>({
    data: null,
    connected: false,
    error: null,
    lastAt: null,
  });

  useEffect(() => {
    if (!url) return;
    let closed = false;
    const es = new EventSource(url);

    es.onopen = () => {
      if (!closed) setState((s) => ({ ...s, connected: true, error: null }));
    };

    const onMsg = (e: MessageEvent) => {
      if (closed) return;
      try {
        const data = JSON.parse(e.data) as T;
        setState({ data, connected: true, error: null, lastAt: Date.now() });
      } catch (err) {
        setState((s) => ({ ...s, error: 'Parse: ' + String(err) }));
      }
    };

    es.addEventListener(eventName, onMsg as EventListener);

    es.onerror = () => {
      if (!closed) setState((s) => ({ ...s, connected: false, error: 'connection lost' }));
    };

    return () => {
      closed = true;
      es.close();
    };
  }, [url, eventName]);

  return state;
}