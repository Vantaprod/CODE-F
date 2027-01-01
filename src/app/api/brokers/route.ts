import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const db = getDb();
    const brokers = db.prepare('SELECT * FROM brokers ORDER BY id').all();
    const accounts = db.prepare(
      'SELECT id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at FROM accounts ORDER BY id'
    ).all();
    const connections = db.prepare('SELECT * FROM account_connections ORDER BY account_id').all();
    return NextResponse.json({ ok: true, data: { brokers, accounts, connections } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}