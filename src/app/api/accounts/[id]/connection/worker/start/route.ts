import { NextRequest, NextResponse } from 'next/server';
import { requireRole } from '@/server/auth';
import { startWorker } from '@/server/brokers/worker-manager';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const r = startWorker(params.id, auth.actor);
    if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
    return NextResponse.json({
      ok: true,
      data: { pid: r.pid, endpoint: r.endpoint, alreadyRunning: r.alreadyRunning ?? false, logPath: r.logPath },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}