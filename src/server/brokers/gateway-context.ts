import { getDb } from '../db';

export type GatewayContext = {
  readonly __brand: 'gateway-context';
  readonly decisionId: string;
  readonly accountId: string;
  readonly source: string;
  readonly actor: string;
};

export type GatewayDecisionRow = {
  id: string; created_at: string; client_order_id: string; account_id: string;
  actor: string; source: string; allow: number; code: string | null; reason: string | null;
  checks_json: string | null; consumed: number; consumed_at: string | null; consumed_by: string | null;
};

export function createGatewayContext(params: { decisionId: string; accountId: string; source: string; actor: string }): GatewayContext {
  return { __brand: 'gateway-context', decisionId: params.decisionId, accountId: params.accountId, source: params.source, actor: params.actor };
}

export function validateGatewayContext(ctx: any): { ok: boolean; reason?: string; decision?: GatewayDecisionRow } {
  if (!ctx || ctx.__brand !== 'gateway-context') return { ok: false, reason: 'missing_brand' };
  if (!ctx.decisionId) return { ok: false, reason: 'missing_decision_id' };
  const db = getDb();
  const row = db.prepare('SELECT * FROM gateway_decisions WHERE id = ?').get(ctx.decisionId) as GatewayDecisionRow | undefined;
  if (!row) return { ok: false, reason: 'decision_not_found' };
  if (row.allow !== 1) return { ok: false, reason: 'decision_rejected' };
  if (row.consumed !== 0) return { ok: false, reason: 'decision_already_consumed' };
  if (row.account_id !== ctx.accountId) return { ok: false, reason: 'account_mismatch' };
  return { ok: true, decision: row };
}

export function consumeGatewayDecision(decisionId: string, consumedBy: string): boolean {
  const db = getDb();
  const now = new Date().toISOString();
  const res = db.prepare('UPDATE gateway_decisions SET consumed = 1, consumed_at = ?, consumed_by = ? WHERE id = ? AND consumed = 0')
    .run(now, consumedBy, decisionId);
  return (res as any).changes > 0;
}