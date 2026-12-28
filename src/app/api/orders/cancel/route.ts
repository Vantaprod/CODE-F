import { NextRequest, NextResponse } from 'next/server';
import { cancelOrder } from '@/server/paper-broker';
import { requireRoleOrApiKey } from '@/server/auth';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireRoleOrApiKey(req, ['trader', 'admin', 'risk_officer']);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const orderId = String(
      (body as any).id ??
      (body as any).orderId ??
      (body as any).order_id ??
      req.nextUrl.searchParams.get('id') ??
      ''
    ).trim();
    if (!orderId) {
      return NextResponse.json({ ok: false, error: 'Missing order id' }, { status: 400 });
    }
    const result = cancelOrder(orderId);
    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.reason ?? 'Cancel failed' }, { status: 400 });
    }
    logAudit({
      category: 'ORDER',
      actor: auth.actor,
      action: 'ORDER_CANCELLED',
      target: orderId,
      detail: {},
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}