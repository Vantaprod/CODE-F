import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const db = getDb();
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get('paper-1');
    const positions = db.prepare("SELECT * FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED')").all('paper-1');
    if (!account) return NextResponse.json({ ok: false, error: 'No account' }, { status: 404 });
    return NextResponse.json({ ok: true, data: { account, positions } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}