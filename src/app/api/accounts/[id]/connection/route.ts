import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { requireAuth, requireRole } from '@/server/auth';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { logAudit } from '@/server/audit';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireAuth(req);
  if (!auth.ok) return auth.error;
  const db = getDb();
  const row = db.prepare('SELECT * FROM account_connections WHERE account_id = ?').get(params.id) as any;
  if (!row) return NextResponse.json({ ok: true, data: null });
  const { encrypted_password_ref, worker_secret_ref, ...safe } = row;
  return NextResponse.json({ ok: true, data: safe });
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const auth = requireRole(req, ['admin']);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json();
    const { broker_login, broker_server, broker_password, account_mode, worker_endpoint, worker_secret, terminal_path } = body;
    if (!broker_login || !broker_server || !broker_password || !account_mode || !worker_endpoint) {
      return NextResponse.json({ ok: false, error: 'broker_login, broker_server, broker_password, account_mode, worker_endpoint required' }, { status: 400 });
    }
    if (account_mode !== 'demo' && account_mode !== 'live') {
      return NextResponse.json({ ok: false, error: 'account_mode must be demo or live' }, { status: 400 });
    }
    if (account_mode === 'live' && process.env.CODEF_ALLOW_LIVE !== 'true') {
      return NextResponse.json({ ok: false, error: 'live accounts disabled in Phase 2 (set CODEF_ALLOW_LIVE=true to enable)' }, { status: 403 });
    }

    const db = getDb();
    const accountId = params.id;
    const now = new Date().toISOString();

    const existing = db.prepare('SELECT id, account_type FROM accounts WHERE id = ?').get(accountId) as any;
    if (existing) {
      if ((existing.account_type ?? 'paper') !== 'broker') {
        return NextResponse.json({ ok: false, error: 'Account exists but is not broker type (paper accounts cannot accept broker connections)' }, { status: 409 });
      }
    } else {
      db.prepare('INSERT INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(accountId, 'MT5 ' + broker_login + '@' + broker_server, 'USD', 0, 0, 0, 0, 'broker', now, now);
    }

    const wsPlain = (worker_secret && typeof worker_secret === 'string' && worker_secret.length >= 16)
      ? worker_secret
      : crypto.randomBytes(32).toString('hex');

    const encPw = encryptSecret(String(broker_password));
    const encWs = encryptSecret(wsPlain);
    const tp = (terminal_path && String(terminal_path).trim().length > 0) ? String(terminal_path).trim() : null;

    db.prepare(`
      INSERT OR REPLACE INTO account_connections
      (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, terminal_path, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unconfigured', NULL, NULL, NULL, ?, ?)
    `).run(accountId, 'mt5', broker_login, broker_server, encPw, account_mode, null, worker_endpoint, encWs, null, tp, now, now);

    logAudit({
      category: 'BROKER',
      actor: auth.actor,
      action: 'BROKER_CONNECTION_SAVED',
      target: accountId,
      detail: { broker_id: 'mt5', broker_server, account_mode, worker_endpoint, terminal_path: tp },
      outcome: 'OK',
    });

    return NextResponse.json({
      ok: true,
      data: {
        account_id: accountId,
        worker_secret_plaintext: wsPlain,
        message: 'Connection saved. Start the worker with worker_secret_plaintext to connect.',
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}