import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const db = getDb();
    const orders = db.prepare('SELECT * FROM orders ORDER BY submitted_at DESC LIMIT 100').all();
    const executions = db.prepare('SELECT * FROM executions ORDER BY executed_at DESC LIMIT 100').all();
    return NextResponse.json({ ok: true, data: { orders, executions } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}