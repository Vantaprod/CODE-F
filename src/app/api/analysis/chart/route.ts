import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { requireAuth } from '@/server/auth';
import { ensureAuxTables } from '@/server/aux-tables';
import { getDb } from '@/server/db';
import { getCandles } from '@/lib/adapters/registry';
import { analyzeChart } from '@/server/chart-analysis';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json().catch(() => ({}));
    const symbol = String((body as any).symbol ?? 'BTCUSD').toUpperCase();
    const tf = String((body as any).tf ?? '1h');
    const strategy = String((body as any).strategy ?? 'autonomous_chart_engine');

    const res = await getCandles(symbol, tf, 200);
    if (!res.ok || !res.data || res.data.length < 30) {
      return NextResponse.json({ ok: false, error: 'Candles unavailable for ' + symbol + ' ' + tf }, { status: 502 });
    }

    const analysis = analyzeChart({ symbol, tf, candles: res.data, strategy });

    // Multi-timeframe quick check
    const mtfTfs = ['15m', '1h', '4h', '1d'];
    const mtf: Record<string, unknown> = {};
    for (const t of mtfTfs) {
      if (t === tf) {
        mtf[t] = { trend: analysis.trend, decision: analysis.proposal.decision, confidence: analysis.proposal.confidence };
        continue;
      }
      try {
        const r = await getCandles(symbol, t, 120);
        if (r.ok && r.data && r.data.length >= 30) {
          const a = analyzeChart({ symbol, tf: t, candles: r.data, strategy });
          mtf[t] = { trend: a.trend, decision: a.proposal.decision, confidence: a.proposal.confidence };
        } else {
          mtf[t] = { unavailable: true };
        }
      } catch {
        mtf[t] = { unavailable: true };
      }
    }

    const db = getDb();
    ensureAuxTables(db);
    const now = new Date().toISOString();
    const runId = 'an-' + crypto.randomBytes(6).toString('hex');
    db.prepare(
      'INSERT INTO analysis_runs (id, symbol, tf, strategy, decision, confidence, summary, annotations_json, indicators_json, mtf_json, proposal_json, reasoning_json, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      runId, symbol, tf, strategy,
      analysis.proposal.decision, analysis.proposal.confidence, analysis.summary,
      JSON.stringify(analysis.annotations), JSON.stringify(analysis.indicators),
      JSON.stringify(mtf), JSON.stringify(analysis.proposal), JSON.stringify(analysis.proposal.reasoning),
      now, auth.actor,
    );

    for (const an of analysis.annotations) {
      const aid = 'cn-' + crypto.randomBytes(5).toString('hex');
      db.prepare(
        'INSERT INTO chart_annotations (id, symbol, tf, kind, label, price1, price2, time1, time2, color, confidence, strategy, meta_json, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(
        aid, symbol, tf, an.kind, an.label, an.price1, an.price2 ?? null,
        an.time1 != null ? String(an.time1) : null, an.time2 != null ? String(an.time2) : null,
        an.color ?? null, an.confidence ?? null, strategy, JSON.stringify({}), now, auth.actor,
      );
    }

    const actId = 'act-' + crypto.randomBytes(6).toString('hex');
    db.prepare('INSERT INTO autonomous_activity (id, at, type, symbol, message, detail_json, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(actId, now, 'CHART_ANALYSIS', symbol, analysis.summary, JSON.stringify({ tf, decision: analysis.proposal.decision, confidence: analysis.proposal.confidence }), 'OK');

    logAudit({
      category: 'SYSTEM', actor: auth.actor, action: 'CHART_ANALYSIS_RUN',
      target: symbol, detail: { tf, decision: analysis.proposal.decision, confidence: analysis.proposal.confidence }, outcome: 'OK',
    });

    return NextResponse.json({ ok: true, data: { runId, analysis, mtf } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}