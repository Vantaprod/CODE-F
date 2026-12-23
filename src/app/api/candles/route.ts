import { NextRequest, NextResponse } from 'next/server';
import { getCandles } from '@/lib/adapters/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const symbol = p.get('symbol');
  const tf = p.get('tf') ?? '15m';
  const limit = Number(p.get('limit') ?? '180');
  if (!symbol) return NextResponse.json({ ok: false, error: 'symbol query required' }, { status: 400 });
  const result = await getCandles(symbol.toUpperCase(), tf, limit);
  return NextResponse.json(result);
}