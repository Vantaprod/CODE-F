import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getDb } from '@/server/db';
import { getQuote } from '@/lib/adapters/registry';
import { computeUtilization } from '@/lib/risk-utils';
import { listDeployments } from '@/server/strategy-runner';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const db = getDb();
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get('paper-1') as any;
    const positions = db.prepare("SELECT * FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED')").all('paper-1') as any[];

    let deployments: any[] = [];
    try { deployments = listDeployments() as any[]; } catch { deployments = []; }

    const quotes: Record<string, { last: number; asOf?: string } | undefined> = {};
    await Promise.all(
      positions.map(async (p: any) => {
        try {
          const r = await getQuote(p.symbol);
          if (r.ok && r.data) {
            quotes[p.symbol] = { last: r.data.last, asOf: (r as any).asOf };
          }
        } catch {}
      }),
    );

    const result = computeUtilization({ account, positions, quotes, deployments });
    return NextResponse.json({ ok: true, data: result, generatedAt: new Date().toISOString() });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}