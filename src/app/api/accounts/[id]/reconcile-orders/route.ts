import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import { reconcileBrokerOrders } from '@/server/brokers/order-reconcile';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const r = await reconcileBrokerOrders(params.id, auth.actor);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error, detail: r.detail ?? null }, { status: 503 });
    return NextResponse.json({ ok: true, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}