import { NextRequest, NextResponse } from 'next/server';
import { submitOrder } from '@/server/orders';
import { rateLimit } from '@/server/rate-limit';
import { requireRoleOrApiKey } from '@/server/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireRoleOrApiKey(req, ['trader', 'admin']);
  if (!auth.ok) return auth.error;
  const actor = auth.actor;
  try {
    const body = await req.json();
    const { clientOrderId, symbol, side, type, qty, limitPrice } = body;
    if (!clientOrderId || !symbol || !side || !type || !qty) {
      return NextResponse.json({ ok: false, error: 'Missing required fields' }, { status: 400 });
    }
    if (side !== 'BUY' && side !== 'SELL') return NextResponse.json({ ok: false, error: 'Invalid side' }, { status: 400 });
    if (type !== 'MARKET' && type !== 'LIMIT') return NextResponse.json({ ok: false, error: 'Invalid type' }, { status: 400 });

    const rlKey = 'orders:submit:paper-1:' + String(symbol).toUpperCase();
    const rl = rateLimit(rlKey, 5, 10_000);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: 'Rate limited - ' + (rl.retryAfterSec ?? 1) + 's cooldown for ' + String(symbol).toUpperCase() + '.' },
        { status: 429 },
      );
    }

    const result = await submitOrder({
      clientOrderId: String(clientOrderId),
      symbol: String(symbol).toUpperCase(),
      side, type,
      qty: Number(qty),
      limitPrice: limitPrice != null ? Number(limitPrice) : undefined,
      actor,
    });

    return NextResponse.json(result);
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}