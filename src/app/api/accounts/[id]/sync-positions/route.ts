import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import { syncBrokerPositions } from '@/server/brokers/position-sync';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const r = await syncBrokerPositions(params.id, auth.actor);
    if (!r.ok) {
      return NextResponse.json(
        { ok: false, error: r.error, detail: r.detail ?? null, account_id: r.account_id },
        { status: 503 }
      );
    }
    return NextResponse.json({ ok: true, data: r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}