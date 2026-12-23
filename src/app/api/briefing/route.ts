import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { generateWeeklyBriefing, listBriefings, getLatestBriefing } from '@/server/briefing';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const latest = getLatestBriefing();
    const list = listBriefings(10);
    return NextResponse.json({ ok: true, data: { latest, list } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const internalSecret = req.headers.get('x-internal-secret');
  const expectedSecret = process.env.CODEF_INTERNAL_SECRET || 'dev-internal-secret';
  const isInternal = !!internalSecret && internalSecret === expectedSecret;

  if (!isInternal) {
    const auth = requireAuth(req);
    if (!auth.ok) return auth.error;
  }
  try {
    const body = await req.json().catch(() => ({}));
    const triggeredBy = String((body as any).triggeredBy ?? (isInternal ? 'scheduler' : 'user'));
    const briefing = await generateWeeklyBriefing({ createNotification: triggeredBy === 'scheduler' });
    return NextResponse.json({ ok: true, data: { briefing, triggeredBy } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}