import { NextRequest, NextResponse } from 'next/server';
import { evaluateAllActive } from '@/server/strategy-runner';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const internalSecret = req.headers.get('x-internal-secret');
  const expectedSecret = process.env.CODEF_INTERNAL_SECRET || 'dev-internal-secret';
  const isInternal = !!internalSecret && internalSecret === expectedSecret;
  if (!isInternal) {
    return NextResponse.json({ ok: false, error: 'Internal secret required' }, { status: 401 });
  }
  try {
    const result = await evaluateAllActive();
    return NextResponse.json({ ok: true, data: result });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}