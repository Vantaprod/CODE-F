import { NextRequest, NextResponse } from 'next/server';
import { binanceSymbol, BINANCE_TIMEFRAMES } from '@/lib/adapters/binance';
import { yahooSymbol, YAHOO_TIMEFRAMES } from '@/lib/adapters/yahoo';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const symbol = (req.nextUrl.searchParams.get('symbol') ?? '').toUpperCase();
  if (!symbol) return NextResponse.json({ ok: false, error: 'symbol required' }, { status: 400 });
  if (binanceSymbol(symbol)) {
    return NextResponse.json({ ok: true, data: { symbol, source: 'BINANCE', kind: 'live', timeframes: BINANCE_TIMEFRAMES } });
  }
  if (yahooSymbol(symbol)) {
    return NextResponse.json({ ok: true, data: { symbol, source: 'YAHOO', kind: 'delayed', timeframes: YAHOO_TIMEFRAMES } });
  }
  return NextResponse.json({ ok: true, data: { symbol, source: 'NONE', kind: 'unavailable', timeframes: [] } });
}