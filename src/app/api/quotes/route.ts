import { NextRequest, NextResponse } from 'next/server';
import { getQuote } from '@/lib/adapters/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('symbols') ?? '';
  const symbols = raw.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean).slice(0, 30);
  if (symbols.length === 0) {
    return NextResponse.json({ ok: true, data: { results: [] }, asOf: new Date().toISOString() });
  }
  const results = await Promise.all(
    symbols.map(async (symbol) => ({ symbol, ...(await getQuote(symbol)) })),
  );
  return NextResponse.json({ ok: true, data: { results }, asOf: new Date().toISOString() });
}