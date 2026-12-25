import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { listInstruments, type MarketCategory } from '@/lib/instruments';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const url = new URL(req.url);
  const category = url.searchParams.get('category') as MarketCategory | null;
  const q = url.searchParams.get('q') ?? undefined;
  const mode = url.searchParams.get('mode') as 'analysis' | 'backtest' | 'paper' | 'live' | null;
  const instruments = listInstruments({
    category: category ?? undefined,
    q,
    mode: mode ?? undefined,
  });
  return NextResponse.json({ ok: true, data: { instruments, count: instruments.length } });
}