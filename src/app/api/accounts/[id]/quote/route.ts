import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getConnector } from '@/server/brokers/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const symbol = (req.nextUrl.searchParams.get('symbol') ?? '').trim();
    if (!symbol) return NextResponse.json({ ok: false, error: 'symbol query param required' }, { status: 400 });

    const connector: any = getConnector(params.id);
    const resolved = typeof connector.resolveBrokerSymbol === 'function' ? connector.resolveBrokerSymbol(symbol) : symbol;
    const quote = await connector.getQuote(params.id, symbol);
    if (!quote) {
      const h = typeof connector.getHealth === 'function' ? await connector.getHealth(params.id) : null;
      return NextResponse.json(
        { ok: false, error: 'quote unavailable', detail: h?.detail ?? null, broker_symbol: resolved },
        { status: 503 }
      );
    }
    return NextResponse.json({
      ok: true,
      data: {
        account_id: params.id,
        symbol,
        broker_symbol: resolved,
        bid: quote.bid,
        ask: quote.ask,
        last: quote.last,
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}