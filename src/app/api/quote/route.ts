import { NextRequest, NextResponse } from 'next/server';
import { getQuote } from '@/lib/adapters/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get('symbol');
  if (!symbol) return NextResponse.json({ ok: false, error: 'symbol query required' }, { status: 400 });
  const result = await getQuote(symbol.toUpperCase());
  return NextResponse.json(result);
}