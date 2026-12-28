import { NextRequest, NextResponse } from 'next/server';
import { scanPendingOrders } from '@/server/orders';
import { requireRoleOrApiKey } from '@/server/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireRoleOrApiKey(req, ['trader', 'admin', 'risk_officer']);
  if (!auth.ok) return auth.error;
  try {
    const result = await scanPendingOrders();
    return NextResponse.json({ ok: true, data: result });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}