import { NextRequest, NextResponse } from 'next/server';
import { getTrades } from '@/lib/adapters/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const symbol = p.get('symbol');
  const limit = Number(p.get('limit') ?? '20');
  if (!symbol) return NextResponse.json({ ok: false, error: 'symbol query required' }, { status: 400 });
  const result = await getTrades(symbol.toUpperCase(), limit);
  return NextResponse.json(result);
}