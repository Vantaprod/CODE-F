import { getDb } from './db';
import { deliverNotification, isEmailConfigured, isTelegramConfigured } from './notifier';

export type NotificationAttempt = {
  channel: string;
  at: string;
  status: 'delivered' | 'failed' | 'skipped';
  reason?: string;
};

export type NotificationRecord = {
  id: string;
  timestamp: string;
  category: string;
  severity: string;
  headline: string;
  detail: string | null;
  source: string;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  dedupKey: string;
  deliveryAttempts: NotificationAttempt[];
};

export function listNotifications(limit = 200): NotificationRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM notifications ORDER BY timestamp DESC LIMIT ?').all(limit) as any[];
  const attempts = db.prepare('SELECT * FROM notification_delivery_attempts ORDER BY id ASC').all() as any[];
  const byNotif = new Map<string, NotificationAttempt[]>();
  for (const a of attempts) {
    const arr = byNotif.get(a.notification_id) ?? [];
    arr.push({ channel: a.channel, at: a.at, status: a.status, reason: a.reason ?? undefined });
    byNotif.set(a.notification_id, arr);
  }
  return rows.map((r) => ({
    id: r.id,
    timestamp: r.timestamp,
    category: r.category,
    severity: r.severity,
    headline: r.headline,
    detail: r.detail,
    source: r.source,
    acknowledged: !!r.acknowledged,
    acknowledgedAt: r.acknowledged_at,
    dedupKey: r.dedup_key,
    deliveryAttempts: byNotif.get(r.id) ?? [],
  }));
}

export function getNotification(id: string): NotificationRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id) as any;
  if (!row) return null;
  const attempts = db.prepare('SELECT * FROM notification_delivery_attempts WHERE notification_id = ? ORDER BY id ASC').all(id) as any[];
  return {
    id: row.id,
    timestamp: row.timestamp,
    category: row.category,
    severity: row.severity,
    headline: row.headline,
    detail: row.detail,
    source: row.source,
    acknowledged: !!row.acknowledged,
    acknowledgedAt: row.acknowledged_at,
    dedupKey: row.dedup_key,
    deliveryAttempts: attempts.map((a) => ({
      channel: a.channel,
      at: a.at,
      status: a.status,
      reason: a.reason ?? undefined,
    })),
  };
}

export async function createNotification(input: {
  category: string;
  severity: string;
  headline: string;
  detail?: string;
  source: string;
  dedupKey?: string;
}): Promise<NotificationRecord> {
  const db = getDb();
  const nowIso = new Date().toISOString();
  const dedupKey = (input.dedupKey ?? input.headline.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')).slice(0, 200);
  const cutoff = new Date(Date.now() - 60_000).toISOString();
  const existing = db.prepare('SELECT id FROM notifications WHERE dedup_key = ? AND timestamp > ? ORDER BY timestamp DESC LIMIT 1')
    .get(dedupKey, cutoff) as { id: string } | undefined;
  if (existing) {
    const found = getNotification(existing.id);
    if (found) return found;
  }

  const id = 'ntf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

  // Insert notification first (so it exists even if delivery fails)
  db.prepare(
    `INSERT INTO notifications (id, timestamp, category, severity, headline, detail, source, acknowledged, dedup_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
  ).run(id, nowIso, input.category, input.severity, input.headline, input.detail ?? null, input.source, dedupKey);

  // Attempt external delivery — synchronous await within this request
  const externalAttempts = await deliverNotification({
    id,
    headline: input.headline,
    detail: input.detail ?? null,
    severity: input.severity,
    category: input.category,
    timestamp: nowIso,
    source: input.source,
  });

  // Record all attempts (dashboard/desktop/mobile + external)
  const allAttempts: Array<{ channel: string; status: 'delivered' | 'failed' | 'skipped'; reason: string | null }> = [
    { channel: 'dashboard', status: 'delivered', reason: null },
    { channel: 'desktop', status: 'skipped', reason: 'notification service not deployed' },
    { channel: 'mobile', status: 'skipped', reason: 'not implemented' },
  ];
  for (const a of externalAttempts) {
    allAttempts.push({
      channel: a.channel,
      status: a.status,
      reason: a.reason ?? (a.messageId ? 'message id ' + a.messageId : null),
    });
  }

  const ins = db.prepare(
    `INSERT INTO notification_delivery_attempts (notification_id, channel, at, status, reason)
     VALUES (?, ?, ?, ?, ?)`,
  );
  const at = new Date().toISOString();
  for (const a of allAttempts) {
    ins.run(id, a.channel, at, a.status, a.reason);
  }

  return getNotification(id)!;
}

export function acknowledgeNotification(id: string): NotificationRecord | null {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('UPDATE notifications SET acknowledged = 1, acknowledged_at = ? WHERE id = ? AND acknowledged = 0').run(now, id);
  return getNotification(id);
}

export function clearNotifications(): void {
  const db = getDb();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM notification_delivery_attempts').run();
    db.prepare('DELETE FROM notifications').run();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function getChannelSummary() {
  return {
    emailConfigured: isEmailConfigured(),
    telegramConfigured: isTelegramConfigured(),
  };
}