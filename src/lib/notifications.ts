export type NotificationCategory =
  | 'breaking-news'
  | 'economic-release'
  | 'central-bank'
  | 'geopolitical'
  | 'market-anomaly'
  | 'strategy-alert'
  | 'risk-warning'
  | 'execution-failure'
  | 'weekly-briefing'
  | 'system';

export type DeliveryAttempt = {
  channel: string;
  at: string;
  status: 'delivered' | 'failed' | 'skipped';
  reason?: string;
};

export type NotificationEntry = {
  id: string;
  timestamp: string;
  category: NotificationCategory;
  severity: 'info' | 'warning' | 'critical';
  headline: string;
  detail?: string;
  source: string;
  acknowledged: boolean;
  acknowledgedAt?: string;
  deliveryAttempts: DeliveryAttempt[];
  dedupKey: string;
};

const STORAGE_KEY = 'codef.notifications.v1';

export function dedupKeyFromHeadline(headline: string): string {
  return headline.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export function loadNotifications(): NotificationEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as NotificationEntry[];
  } catch {
    return [];
  }
}

export function saveNotifications(entries: NotificationEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore quota errors
  }
}

export function pushNotification(
  entry: Omit<NotificationEntry, 'id' | 'timestamp' | 'acknowledged' | 'deliveryAttempts' | 'dedupKey'> & {
    dedupKey?: string;
  },
): NotificationEntry {
  const existing = loadNotifications();
  const dedupKey = entry.dedupKey ?? dedupKeyFromHeadline(entry.headline);
  // Dedup: if the same key was pushed in the last 60 seconds, skip
  const recentCutoff = Date.now() - 60000;
  for (const e of existing) {
    if (e.dedupKey === dedupKey && new Date(e.timestamp).getTime() > recentCutoff) {
      return e;
    }
  }
  const next: NotificationEntry = {
    id: 'ntf-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    timestamp: new Date().toISOString(),
    category: entry.category,
    severity: entry.severity,
    headline: entry.headline,
    detail: entry.detail,
    source: entry.source,
    acknowledged: false,
    deliveryAttempts: [
      { channel: 'dashboard', at: new Date().toISOString(), status: 'delivered' },
      { channel: 'email', at: new Date().toISOString(), status: 'skipped', reason: 'credentials not configured' },
      { channel: 'telegram', at: new Date().toISOString(), status: 'skipped', reason: 'credentials not configured' },
      { channel: 'desktop', at: new Date().toISOString(), status: 'skipped', reason: 'notification service not deployed' },
      { channel: 'mobile', at: new Date().toISOString(), status: 'skipped', reason: 'not implemented' },
    ],
    dedupKey,
  };
  saveNotifications([next, ...existing].slice(0, 500));
  return next;
}

export function acknowledgeNotification(id: string): void {
  const entries = loadNotifications();
  const next = entries.map((e) =>
    e.id === id && !e.acknowledged
      ? { ...e, acknowledged: true, acknowledgedAt: new Date().toISOString() }
      : e,
  );
  saveNotifications(next);
}

export function clearNotifications(): void {
  saveNotifications([]);
}