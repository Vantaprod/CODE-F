import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getDb } from '@/server/db';
import { getEquitySnapshots, getClosedTrades } from '@/server/performance';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const db = getDb();
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get('paper-1');
    const snapshots = getEquitySnapshots('paper-1', 2000);
    const closedTrades = getClosedTrades('paper-1', 500);
    return NextResponse.json({ ok: true, data: { account, snapshots, closedTrades } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}