import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getConnector } from '@/server/brokers/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const connector: any = getConnector(params.id);
    const info = await connector.getAccountInfo(params.id);
    if (!info) {
      const h = typeof connector.getHealth === 'function' ? await connector.getHealth(params.id) : null;
      return NextResponse.json({ ok: false, error: 'account_info unavailable', detail: h?.detail ?? null }, { status: 503 });
    }
    return NextResponse.json({ ok: true, data: info });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}