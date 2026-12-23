'use client';

import { useEffect, useState } from 'react';

export type SessionState = {
  authRequired: boolean;
  authenticated: boolean;
  user: string | null;
  exp: number | null;
  mode: 'open' | 'protected';
  sessionId?: string | null;
};

export function useSession(pollMs = 30000): SessionState | null {
  const [s, setS] = useState<SessionState | null>(null);
  useEffect(() => {
    let cancelled = false;
    const fetchSession = async () => {
      try {
        const r = await fetch('/api/auth/session', { cache: 'no-store' });
        const b = await r.json();
        if (!cancelled && b?.ok && b.data) setS(b.data as SessionState);
      } catch {
        // ignore transient errors
      }
    };
    fetchSession();
    const iv = setInterval(fetchSession, pollMs);
    return () => { cancelled = true; clearInterval(iv); };
  }, [pollMs]);
  return s;
}