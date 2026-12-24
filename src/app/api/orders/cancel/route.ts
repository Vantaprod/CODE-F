import { NextRequest, NextResponse } from 'next/server';
import { cancelOrder } from '@/server/paper-broker';
import { logAudit } from '@/server/audit';
import { requireRole } from '@/server/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireRole(req, ['trader', 'admin']);
  if (!auth.ok) return auth.error;
  const actor = auth.actor;
  try {
    const body = await req.json();
    const orderId = String(body.orderId ?? '');
    if (!orderId) return NextResponse.json({ ok: false, error: 'orderId required' }, { status: 400 });
    const res = cancelOrder(orderId);
    if (res.ok) {
      logAudit({ category: 'ORDER', actor, action: 'ORDER_CANCELLED', target: orderId, outcome: 'OK' });
      return NextResponse.json({ ok: true, data: { orderId } });
    }
    logAudit({ category: 'ORDER', actor, action: 'ORDER_CANCEL_REJECTED', target: orderId, detail: { reason: res.reason }, outcome: 'REJECTED' });
    return NextResponse.json({ ok: false, error: res.reason ?? 'Cancel failed' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}