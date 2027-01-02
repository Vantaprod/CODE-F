import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getDb } from '@/server/db';
import { getWorkerLogPath, readWorkerLog } from '@/server/brokers/worker-manager';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const db = getDb();
  const row = db.prepare(
    'SELECT account_id, worker_status, worker_pid, last_error, worker_started_at FROM account_connections WHERE account_id = ?'
  ).get(params.id) as any;
  if (!row) return NextResponse.json({ ok: false, error: 'no connection' }, { status: 404 });
  const tailRaw = Number(req.nextUrl.searchParams.get('lines') ?? 200);
  const tail = Number.isFinite(tailRaw) ? Math.min(Math.max(tailRaw, 1), 2000) : 200;
  const log = readWorkerLog(params.id, tail);
  return NextResponse.json({
    ok: true,
    data: {
      account_id: row.account_id,
      worker_status: row.worker_status,
      worker_pid: row.worker_pid,
      worker_started_at: row.worker_started_at,
      last_error: row.last_error,
      log_path: getWorkerLogPath(params.id),
      log,
    },
  });
}