import { NextRequest, NextResponse } from 'next/server';
import { getOrderBook } from '@/lib/adapters/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const symbol = p.get('symbol');
  const depth = Number(p.get('depth') ?? '20');
  if (!symbol) return NextResponse.json({ ok: false, error: 'symbol query required' }, { status: 400 });
  const result = await getOrderBook(symbol.toUpperCase(), depth);
  return NextResponse.json(result);
}