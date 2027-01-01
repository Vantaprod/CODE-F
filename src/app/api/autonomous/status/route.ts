import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { requireAuth } from '@/server/auth';
import { ensureAuxTables } from '@/server/aux-tables';
import { getDb, getSetting, setSetting } from '@/server/db';
import { listDeployments, evaluateAllActive } from '@/server/strategy-runner';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const db = getDb();
    ensureAuxTables(db);
    const deployments = listDeployments();
    const positions = db.prepare("SELECT * FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED')").all('paper-1');
    const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get('paper-1') as any;
    const activity = db.prepare('SELECT * FROM autonomous_activity ORDER BY at DESC LIMIT 40').all();
    const runs = db.prepare('SELECT id, symbol, tf, decision, confidence, summary, created_at FROM analysis_runs ORDER BY created_at DESC LIMIT 20').all();
    const annotations = db.prepare('SELECT * FROM chart_annotations ORDER BY created_at DESC LIMIT 100').all();
    const autonomousState = getSetting('autonomous_enabled') ?? 'true';

    const actor = auth.actor ?? 'local-user';
    const role = (auth as any).role ?? (actor === 'local-user' ? 'admin' : 'viewer');
    return NextResponse.json({
      ok: true,
      data: {
        autonomousEnabled: autonomousState === 'true',
        actor,
        role,
        account: account ?? null,
        deployments,
        positions,
        activity,
        runs,
        annotations,
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const action = String((body as any).action ?? 'scan');
    if (action === 'pause' || action === 'resume') {
      setSetting('autonomous_enabled', action === 'resume' ? 'true' : 'false');
      return NextResponse.json({ ok: true, data: { autonomousEnabled: action === 'resume' } });
    }
    if (action === 'scan') {
      const result = await evaluateAllActive();
      const db = getDb();
    ensureAuxTables(db);
      const id = 'act-' + crypto.randomBytes(6).toString('hex');
      db.prepare('INSERT INTO autonomous_activity (id, at, type, symbol, message, detail_json, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, new Date().toISOString(), 'EVALUATION_SCAN', null, 'Evaluated ' + result.evaluated + ' deployment(s), ' + result.errors + ' error(s)', JSON.stringify(result), 'OK');
      return NextResponse.json({ ok: true, data: result });
    }
    return NextResponse.json({ ok: false, error: 'Unknown action' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}