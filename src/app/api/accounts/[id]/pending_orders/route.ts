import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getConnector } from '@/server/brokers/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const connector: any = getConnector(params.id);
    const h = typeof connector.getHealth === 'function' ? await connector.getHealth(params.id) : null;
    if (h && h.status !== 'connected') {
      return NextResponse.json({ ok: false, error: 'pending_orders unavailable', detail: h.detail ?? null }, { status: 503 });
    }
    const orders = await connector.getPendingOrders(params.id);
    return NextResponse.json({ ok: true, data: { account_id: params.id, orders } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}