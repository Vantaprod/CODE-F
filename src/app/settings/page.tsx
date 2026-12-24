'use client';

import { useEffect, useMemo, useState } from 'react';
import { Panel, Badge, SectionHeader, EmptyState } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { Select } from '@/components/ui/Select';
import { MfaPanel } from '@/components/settings/MfaPanel';
import { UsersPanel } from '@/components/settings/UsersPanel';
import { ChangePasswordPanel } from '@/components/settings/ChangePasswordPanel';
import { ApiKeysPanel } from '@/components/settings/ApiKeysPanel';
import { INSTRUMENTS, INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';
import { cn, fmtTime } from '@/lib/format';

const PREFS_KEY = 'codef.prefs.v1';
const AUDIT_KEY = 'codef.settings.audit.v1';

type Prefs = {
  defaultSymbol: string;
  defaultTimeframe: string;
  notificationPrefs: {
    breakingNews: boolean; economicReleases: boolean; centralBank: boolean;
    geopolitical: boolean; marketAnomalies: boolean; strategyAlerts: boolean;
    riskWarnings: boolean; executionFailures: boolean; weeklyBriefing: boolean;
  };
};

const DEFAULT_PREFS: Prefs = {
  defaultSymbol: 'BTCUSD',
  defaultTimeframe: '15m',
  notificationPrefs: {
    breakingNews: true, economicReleases: true, centralBank: true,
    geopolitical: true, marketAnomalies: true, strategyAlerts: true,
    riskWarnings: true, executionFailures: true, weeklyBriefing: true,
  },
};

function loadPrefs(): Prefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    return {
      defaultSymbol: parsed.defaultSymbol ?? DEFAULT_PREFS.defaultSymbol,
      defaultTimeframe: parsed.defaultTimeframe ?? DEFAULT_PREFS.defaultTimeframe,
      notificationPrefs: { ...DEFAULT_PREFS.notificationPrefs, ...(parsed.notificationPrefs ?? {}) },
    };
  } catch { return DEFAULT_PREFS; }
}

function savePrefs(p: Prefs): void {
  if (typeof window === 'undefined') return;
  try { window.localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* ignore */ }
}

type AuditEntryLocal = { at: string; label: string; detail: string };
function loadLocalAudit(): AuditEntryLocal[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AUDIT_KEY);
    return raw ? (JSON.parse(raw) as AuditEntryLocal[]) : [];
  } catch { return []; }
}
function pushLocalAudit(entry: AuditEntryLocal): void {
  if (typeof window === 'undefined') return;
  const existing = loadLocalAudit();
  const next = [entry, ...existing].slice(0, 100);
  try { window.localStorage.setItem(AUDIT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
}

type StatusResponse = {
  auth: { deployed: boolean; note: string };
  envPresence: Record<string, boolean>;
  note: string;
};

type ServerAuditEntry = {
  id: number; timestamp: string; category: string; actor: string;
  action: string; target: string | null; detail_json: string | null; outcome: string;
};
type AuditResponse = { entries: ServerAuditEntry[] };

type SessionInfo = {
  id: string;
  idPrefix: string;
  user: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
  userAgent: string | null;
  ip: string | null;
  current: boolean;
};
type SessionsResponse = { sessions: SessionInfo[]; currentId: string | null; authRequired: boolean };

const AUDIT_CATS = ['ALL', 'ORDER', 'RISK', 'MODE', 'LIMIT', 'SYSTEM'];

export default function SettingsPage() {
  const status = useLive<StatusResponse>('/api/settings/status', 30000);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [loaded, setLoaded] = useState(false);
  const [localAudit, setLocalAudit] = useState<AuditEntryLocal[]>([]);
  const [auditCat, setAuditCat] = useState('ALL');
  const [sessionAction, setSessionAction] = useState<string | null>(null);
  const [sessionFeedback, setSessionFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const auditUrl = auditCat === 'ALL' ? '/api/audit?limit=200' : `/api/audit?limit=200&category=${auditCat}`;
  const serverAudit = useLive<AuditResponse>(auditUrl, 10000);
  const sessionsLive = useLive<SessionsResponse>('/api/auth/sessions', 15000);

  const revokeSession = async (id: string) => {
    setSessionAction(id);
    setSessionFeedback(null);
    try {
      const res = await fetch('/api/auth/sessions/' + id, { method: 'DELETE' });
      const body = await res.json();
      if (body.ok) {
        setSessionFeedback({ ok: true, message: 'Session revoked. Refreshing in 15s.' });
      } else {
        setSessionFeedback({ ok: false, message: body.error || 'Revoke failed' });
      }
    } catch (e) {
      setSessionFeedback({ ok: false, message: String(e) });
    } finally {
      setSessionAction(null);
    }
  };

  const revokeAllOthers = async () => {
    setSessionAction('all');
    setSessionFeedback(null);
    try {
      const res = await fetch('/api/auth/sessions/revoke-all', { method: 'POST' });
      const body = await res.json();
      if (body.ok) {
        setSessionFeedback({ ok: true, message: 'Revoked ' + body.data.revoked + ' session(s).' });
      } else {
        setSessionFeedback({ ok: false, message: body.error || 'Revoke all failed' });
      }
    } catch (e) {
      setSessionFeedback({ ok: false, message: String(e) });
    } finally {
      setSessionAction(null);
    }
  };

  useEffect(() => {
    setPrefs(loadPrefs());
    setLocalAudit(loadLocalAudit());
    setLoaded(true);
  }, []);

  const updatePrefs = (patch: Partial<Prefs>) => {
    const next: Prefs = { ...prefs, ...patch };
    setPrefs(next);
    savePrefs(next);
    pushLocalAudit({ at: new Date().toISOString(), label: 'Preferences updated', detail: Object.keys(patch).join(', ') });
    setLocalAudit(loadLocalAudit());
  };

  const updateNotifPref = (key: keyof Prefs['notificationPrefs'], value: boolean) => {
    const next: Prefs = { ...prefs, notificationPrefs: { ...prefs.notificationPrefs, [key]: value } };
    setPrefs(next);
    savePrefs(next);
    pushLocalAudit({ at: new Date().toISOString(), label: 'Notification preference', detail: key + ' = ' + value });
    setLocalAudit(loadLocalAudit());
  };

  const sortedSymbols = useMemo(() => INSTRUMENTS.map((i) => i.symbol), []);

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Settings"
        description="Authentication, MFA, sessions, API keys, account connections, permissions, audit logs, trading authorisation, notification preferences, theme and workspace customisation. Theme and client-side preferences are functional. Auth, MFA, sessions, permissions, and audit log are enforced server-side."
      />

      <div className="border border-accent/50 bg-accent/10 px-3 py-2 text-xs text-accent">
        <div className="font-semibold">AUTHENTICATION AND AUTHORISATION ACTIVE</div>
        <div className="mt-0.5 text-t1">
          User authentication (username + password), TOTP MFA with recovery codes, session management, role-based permissions (viewer / trader / risk_officer / admin), and audit logging are enforced server-side. API key management and broker credential vaults are not deployed. Exchange and broker secrets are never exposed in frontend code.
        </div>
      </div>

      <Panel title="Authentication and security" subtitle="All require backend deployment" density="tight">
        <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-4">
          {[
            ['User authentication', 'Not deployed', 'Phase 5: user auth service'],
            ['Multi-factor authentication', 'Not deployed', 'Phase 5: MFA (TOTP / WebAuthn)'],
            ['Session management', 'Not deployed', 'Phase 5: session service'],
            ['API key management', 'Not deployed', 'Phase 5: server-side secret vault'],
            ['Account connections', 'Not deployed', 'Phase 5: broker / exchange credential vault'],
            ['Permissions', 'Not deployed', 'Phase 5: role-based access control'],
            ['Trading authorisation', 'Not deployed', 'Phase 5: separate authorisation authority'],
            ['Audit logs', 'Server-side active', 'SQLite audit_log + client preference audit below'],
          ].map(([name, state, note]) => (
            <div key={name} className="border border-line bg-bg1 px-2 py-1.5">
              <div className="flex items-center gap-1.5">
                <span className={cn('h-1.5 w-1.5 rounded-full', state === 'Server-side active' ? 'bg-pos' : 'bg-neg')} />
                <span className="cf-label truncate">{name}</span>
              </div>
              <div className="mt-0.5 text-xs font-semibold text-t0">{state}</div>
              <div className="mt-0.5 text-2xs text-t2">{note}</div>
            </div>
          ))}
        </div>
      </Panel>

      <MfaPanel />

      <ChangePasswordPanel />

      <UsersPanel />

      <ApiKeysPanel />

      <Panel title="Server-side secret presence" subtitle="Presence check only. No env value is ever returned to the browser." density="tight">
        {status.loading && !status.data ? (
          <div className="py-3 text-center text-xs text-t2">Checking server environment...</div>
        ) : status.error || !status.data ? (
          <EmptyState title="Status unavailable" message={status.error ?? 'No response'} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Variable</th>
                  <th className="cf-label px-2 py-1.5 text-left">Presence</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(status.data.envPresence).map(([k, v]) => (
                  <tr key={k} className="border-b border-line/60">
                    <td className="px-2 py-1 cf-num text-t1">{k}</td>
                    <td className="px-2 py-1">
                      <Badge tone={v ? 'pos' : 'muted'}>{v ? 'SET' : 'NOT SET'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-2xs text-t2">{status.data.note}</p>
          </div>
        )}
      </Panel>

      <Panel title="Theme" subtitle="Functional — persists in localStorage" density="tight">
        <ThemeControl />
      </Panel>

      <Panel title="Workspace defaults" subtitle="Client-side, honoured in this browser" density="tight">
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="cf-label">Default symbol</label>
            <Select
              value={prefs.defaultSymbol}
              onChange={(v) => updatePrefs({ defaultSymbol: v })}
              options={sortedSymbols.map((s) => ({ value: s, label: s + ' - ' + (INSTRUMENT_BY_SYMBOL[s]?.name ?? s) }))}
              size="sm"
              className="mt-1 w-full"
              ariaLabel="Default symbol"
            />
            <div className="mt-1 text-2xs text-t2">Used as the default selection when opening a market workspace.</div>
          </div>
          <div>
            <label className="cf-label">Default timeframe</label>
            <Select
              value={prefs.defaultTimeframe}
              onChange={(v) => updatePrefs({ defaultTimeframe: v })}
              options={['1m', '5m', '15m', '1h', '4h', '1d'].map((t) => ({ value: t, label: t }))}
              size="sm"
              className="mt-1 w-full"
              ariaLabel="Default timeframe"
            />
            <div className="mt-1 text-2xs text-t2">Used as the default chart timeframe.</div>
          </div>
        </div>
      </Panel>

      <Panel
        title="Sessions"
        subtitle={sessionsLive.data?.authRequired
          ? `${sessionsLive.data.sessions.length} session(s) · ${sessionsLive.data.sessions.filter((s) => !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now()).length} active`
          : 'Auth not enabled — no sessions'}
        right={
          sessionsLive.data?.authRequired && sessionsLive.data.sessions.length > 1 ? (
            <button
              type="button"
              disabled={sessionAction !== null}
              onClick={revokeAllOthers}
              className="cf-focus border border-warn/60 bg-warn/10 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-warn hover:bg-warn/20 disabled:opacity-50"
            >
              {sessionAction === 'all' ? '…' : 'REVOKE ALL OTHERS'}
            </button>
          ) : null
        }
        density="tight"
      >
        {sessionFeedback ? (
          <div className={cn('mb-2 border px-2 py-1 text-2xs', sessionFeedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
            {sessionFeedback.message}
          </div>
        ) : null}
        {sessionsLive.loading && !sessionsLive.data ? (
          <div className="py-4 text-center text-xs text-t2">Loading sessions…</div>
        ) : !sessionsLive.data?.authRequired ? (
          <div className="text-xs text-t2">Auth is not enabled. Set <span className="cf-num">CODEF_AUTH_PASSWORD_HASH</span> in <span className="cf-num">.env.local</span> to enable per-session tracking.</div>
        ) : sessionsLive.data.sessions.length === 0 ? (
          <div className="text-xs text-t2">No sessions yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Session</th>
                  <th className="cf-label px-2 py-1.5 text-left">Agent</th>
                  <th className="cf-label px-2 py-1.5 text-left">IP</th>
                  <th className="cf-label px-2 py-1.5 text-left">Created</th>
                  <th className="cf-label px-2 py-1.5 text-left">Last seen</th>
                  <th className="cf-label px-2 py-1.5 text-left">Expires</th>
                  <th className="cf-label px-2 py-1.5 text-left">State</th>
                  <th className="cf-label px-2 py-1.5 text-right"></th>
                </tr>
              </thead>
              <tbody>
                {sessionsLive.data.sessions.map((s) => {
                  const expired = new Date(s.expiresAt).getTime() < Date.now();
                  const revoked = !!s.revokedAt;
                  const state = revoked ? 'REVOKED' : expired ? 'EXPIRED' : 'ACTIVE';
                  const tone = state === 'ACTIVE' ? 'pos' : state === 'REVOKED' ? 'neg' : 'muted';
                  return (
                    <tr key={s.id} className={cn('border-b border-line/60', s.current ? 'bg-accent/10' : '')}>
                      <td className="px-2 py-1 cf-num text-t1">
                        {s.idPrefix}…
                        {s.current ? <Badge tone="accent" className="ml-1">CURRENT</Badge> : null}
                      </td>
                      <td className="px-2 py-1 text-2xs text-t2 max-w-[180px] truncate" title={s.userAgent ?? ''}>{s.userAgent ?? '—'}</td>
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{s.ip ?? '—'}</td>
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(s.createdAt)}</td>
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(s.lastSeenAt)}</td>
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(s.expiresAt)}</td>
                      <td className="px-2 py-1"><Badge tone={tone}>{state}</Badge></td>
                      <td className="px-2 py-1 text-right">
                        {!s.current && !revoked ? (
                          <button
                            type="button"
                            disabled={sessionAction === s.id}
                            onClick={() => revokeSession(s.id)}
                            className="cf-focus border border-neg/60 bg-neg/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-neg hover:bg-neg/20 disabled:opacity-40"
                          >
                            {sessionAction === s.id ? '…' : 'REVOKE'}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Notification preferences" subtitle="Client-side — honoured by notification service when deployed" density="tight">
        <div className="grid gap-2 md:grid-cols-3">
          {(Object.keys(prefs.notificationPrefs) as Array<keyof Prefs['notificationPrefs']>).map((k) => (
            <label key={k} className="flex cursor-pointer items-center gap-2 border border-line bg-bg1 px-2 py-1 text-xs">
              <input type="checkbox" checked={prefs.notificationPrefs[k]} onChange={(e) => updateNotifPref(k, e.target.checked)} className="accent-[var(--cf-accent)]" />
              <span className="text-t1">{k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}</span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-2xs text-t2">
          Preferences are stored in this browser. They will be honoured by the notification service once deployed. Delivery channels are not active yet.
        </p>
      </Panel>

      <Panel title="Trading authorisation" subtitle="Requires backend authorisation" density="tight">
        <div className="border border-line bg-bg1 p-3 text-xs">
          <div className="flex items-center gap-2">
            <Badge tone="accent">PAPER MODE ONLY</Badge>
            <span className="text-t1">Trading mode is enforced server-side for paper orders</span>
          </div>
          <p className="mt-2 text-t2">
            The trading mode selector (OBSERVE ONLY / PAPER / SUPERVISED LIVE / AUTONOMOUS LIVE) is persisted in SQLite and enforced by the server-side risk engine for paper orders. OBSERVE ONLY, SUPERVISED LIVE and AUTONOMOUS LIVE reject orders. Only PAPER accepts orders, routed to the paper broker. Live broker and live authorisation are not deployed.
          </p>
        </div>
      </Panel>

      <Panel
        title="Server audit log"
        subtitle={`${serverAudit.data?.entries.length ?? 0} entries · SQLite audit_log · ${auditCat}`}
        right={
          <div className="flex items-center gap-1">
            {AUDIT_CATS.map((c) => (
              <button key={c} type="button" onClick={() => setAuditCat(c)}
                className={cn('cf-focus border px-1.5 py-0.5 text-2xs',
                  auditCat === c ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1')}>
                {c}
              </button>
            ))}
          </div>
        }
        density="tight"
      >
        {serverAudit.loading && !serverAudit.data ? (
          <div className="py-4 text-center text-xs text-t2">Loading audit log...</div>
        ) : serverAudit.error || !serverAudit.data ? (
          <EmptyState title="Audit log unavailable" message={serverAudit.error ?? 'No response'} />
        ) : serverAudit.data.entries.length === 0 ? (
          <EmptyState title="No audit entries" message="Change the trading mode, submit an order, or update a risk limit to see server audit entries." />
        ) : (
          <div className="max-h-96 overflow-auto border border-line">
            <table className="w-full border-collapse text-2xs">
              <thead className="sticky top-0 bg-bg1">
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1 text-left">Time</th>
                  <th className="cf-label px-2 py-1 text-left">Category</th>
                  <th className="cf-label px-2 py-1 text-left">Actor</th>
                  <th className="cf-label px-2 py-1 text-left">Action</th>
                  <th className="cf-label px-2 py-1 text-left">Target</th>
                  <th className="cf-label px-2 py-1 text-left">Outcome</th>
                  <th className="cf-label px-2 py-1 text-left">Detail</th>
                </tr>
              </thead>
              <tbody>
                {serverAudit.data.entries.map((e) => (
                  <tr key={e.id} className="border-b border-line/60">
                    <td className="px-2 py-1 cf-num text-t2 whitespace-nowrap">{fmtTime(e.timestamp)}</td>
                    <td className="px-2 py-1">
                      <Badge tone={e.category === 'RISK' ? 'warn' : e.category === 'ORDER' ? 'accent' : 'muted'}>{e.category}</Badge>
                    </td>
                    <td className="px-2 py-1 text-t1">{e.actor}</td>
                    <td className="px-2 py-1 text-t0">{e.action}</td>
                    <td className="px-2 py-1 cf-num text-t2">{e.target ?? '—'}</td>
                    <td className="px-2 py-1">
                      <Badge tone={e.outcome === 'OK' ? 'pos' : e.outcome === 'REJECTED' ? 'neg' : 'warn'}>{e.outcome}</Badge>
                    </td>
                    <td className="px-2 py-1 cf-num text-t2 max-w-[320px] truncate" title={e.detail_json ?? ''}>
                      {e.detail_json ?? ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-2xs text-t2">
          Server audit log records every order submission, risk decision, mode change, and risk limit change in SQLite. Client-side preference changes are listed separately below.
        </p>
      </Panel>

      <Panel title="Client preference changes" subtitle={`${localAudit.length} entries · stored in this browser`} density="tight">
        {localAudit.length === 0 ? (
          <EmptyState title="No client changes" message="Change a preference above to see the client-side audit log populate." />
        ) : (
          <div className="max-h-64 overflow-auto border border-line">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line bg-bg1">
                  <th className="cf-label px-2 py-1 text-left">Time</th>
                  <th className="cf-label px-2 py-1 text-left">Change</th>
                  <th className="cf-label px-2 py-1 text-left">Detail</th>
                </tr>
              </thead>
              <tbody>
                {localAudit.slice(0, 30).map((a, i) => (
                  <tr key={i} className="border-b border-line/60">
                    <td className="px-2 py-1 cf-num text-t2">{fmtTime(a.at)}</td>
                    <td className="px-2 py-1 text-t0">{a.label}</td>
                    <td className="px-2 py-1 text-t1">{a.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

function ThemeControl() {
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  useEffect(() => {
    const stored = window.localStorage.getItem('codef.theme');
    if (stored === 'light' || stored === 'dark') setTheme(stored);
  }, []);
  const apply = (t: 'dark' | 'light') => {
    setTheme(t);
    const root = document.documentElement;
    root.classList.toggle('light', t === 'light');
    root.classList.toggle('dark', t === 'dark');
    window.localStorage.setItem('codef.theme', t);
  };
  return (
    <div className="flex items-center gap-2">
      {(['dark', 'light'] as const).map((t) => (
        <button key={t} type="button" onClick={() => apply(t)}
          className={cn('cf-focus border px-2 py-1 text-2xs font-semibold uppercase tracking-wider',
            theme === t ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1 hover:text-t0')}>
          {t}
        </button>
      ))}
      <span className="ml-2 text-2xs text-t2">Persisted to localStorage. Also toggled by the button in the top bar.</span>
    </div>
  );
}