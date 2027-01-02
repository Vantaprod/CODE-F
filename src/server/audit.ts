import { getDb } from './db';

export function logAudit(params: {
  category: 'ORDER' | 'RISK' | 'MODE' | 'LIMIT' | 'SYSTEM' | 'STRATEGY' | 'BROKER';
  actor: string;
  action: string;
  target?: string;
  detail?: unknown;
  outcome: 'OK' | 'REJECTED' | 'FAIL';
}): void {
  try {
    const db = getDb();
    db.prepare(`INSERT INTO audit_log (timestamp, category, actor, action, target, detail_json, outcome) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(
        new Date().toISOString(),
        params.category,
        params.actor,
        params.action,
        params.target ?? null,
        params.detail != null ? JSON.stringify(params.detail) : null,
        params.outcome,
      );
  } catch {
    // silent — audit failure must never crash the request
  }
}