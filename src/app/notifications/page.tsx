'use client';

import { useEffect, useMemo, useState } from 'react';
import { Panel, Badge, ProvenanceBadge, SectionHeader, EmptyState } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { Select } from '@/components/ui/Select';
import { cn, fmtTime, fmtPrice, fmtPct } from '@/lib/format';

type DeliveryAttempt = { channel: string; at: string; status: string; reason?: string };
type NotificationEntry = {
  id: string; timestamp: string; category: string; severity: string;
  headline: string; detail: string | null; source: string;
  acknowledged: boolean; acknowledgedAt: string | null; dedupKey: string;
  deliveryAttempts: DeliveryAttempt[];
};

type Channel = { id: string; name: string; configured: boolean; active: boolean; note: string };
type ChannelResponse = {
  channels: Channel[];
  schedule: { weeklyBriefing: { configured: boolean; dayOfWeek: string; timeLocal: string; deliveryConfigured: boolean; note: string } };
};

type TestResultAttempt = { channel: string; status: string; reason?: string; messageId?: string };

type BriefingMarket = { symbol: string; last: number; change_pct: number; source: string };
type BriefingContent = {
  regime: { overall: string; breadth_pct: number; high_vol_count: number };
  market: BriefingMarket[];
  account: { cash: number; realized_pnl: number; positions_count: number; peak_equity: number };
  activity: { orders_total: number; orders_filled: number; orders_rejected: number; orders_cancelled: number; audit_count: number; notifications_count: number };
  highlights: string[];
  risks: string[];
};
type Briefing = { id: string; generated_at: string; period_start: string; period_end: string; title: string; summary: string; content: BriefingContent };
type BriefingSummary = { id: string; generated_at: string; period_start: string; period_end: string; title: string; summary: string };
type BriefingResponse = { latest: Briefing | null; list: BriefingSummary[] };

const RULES: Array<{ id: string; label: string; requirement: string; notes: string }> = [
  { id: 'breaking-news', label: 'Breaking news alerts', requirement: 'News wire adapter', notes: 'All relevant global economic and financial news. Requires licensed newswire ingestion; deduplication prevents repeated stories but does not silently hide distinct events.' },
  { id: 'economic-release', label: 'Economic releases', requirement: 'Economic calendar adapter', notes: 'Scheduled macro releases with consensus / actual / prior.' },
  { id: 'central-bank', label: 'Central bank decisions', requirement: 'Central bank wire', notes: 'Rate decisions, statements, minutes.' },
  { id: 'geopolitical', label: 'Geopolitical developments', requirement: 'Risk index feed', notes: 'Elevated risk signals from external watch lists.' },
  { id: 'market-anomaly', label: 'Market anomalies', requirement: 'Live market adapters (available)', notes: 'Z-score and volatility regime breaks detected by AI Intelligence engine.' },
  { id: 'strategy-alert', label: 'Strategy alerts', requirement: 'Strategy engine', notes: 'Signal triggers, entry/exit events, gate violations.' },
  { id: 'risk-warning', label: 'Risk warnings', requirement: 'Risk authority', notes: 'Limit breaches, drawdown thresholds, leverage excess.' },
  { id: 'execution-failure', label: 'Execution failures', requirement: 'Execution engine', notes: 'Rejections, fill failures, connectivity events.' },
  { id: 'weekly-briefing', label: 'Weekly global briefing', requirement: 'Briefing generator + delivery channel', notes: 'Weekly summary dispatched on the scheduled day.' },
];

const SEVERITY_TONE: Record<string, 'accent' | 'warn' | 'neg'> = {
  info: 'accent',
  warning: 'warn',
  critical: 'neg',
};

function regimeTone(regime: string): 'pos' | 'warn' | 'accent' {
  if (regime.includes('VOLATILITY')) return 'warn';
  if (regime.includes('RISK-ON')) return 'pos';
  return 'accent';
}

export default function NotificationsPage() {
  const channelsLive = useLive<ChannelResponse>('/api/notifications/channels', 60000);

  const [entries, setEntries] = useState<NotificationEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [testCategory, setTestCategory] = useState('market-anomaly');
  const [busy, setBusy] = useState(false);
  const [testResult, setTestResult] = useState<TestResultAttempt[] | null>(null);
  const [testBusy, setTestBusy] = useState(false);

  const [briefingLive, setBriefingLive] = useState<{ data: BriefingResponse | null; loading: boolean; error: string | null }>({ data: null, loading: true, error: null });
  const [briefingBusy, setBriefingBusy] = useState(false);
  const [briefingFeedback, setBriefingFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const load = async () => {
    try {
      const res = await fetch('/api/notifications', { cache: 'no-store' });
      const body = await res.json();
      if (body.ok && body.data?.notifications) {
        setEntries(body.data.notifications as NotificationEntry[]);
        setLoadError(null);
      } else {
        setLoadError(body.error ?? 'load failed');
      }
    } catch (e) {
      setLoadError(String(e));
    } finally {
      setLoading(false);
    }
  };

  const loadBriefing = async () => {
    try {
      const res = await fetch('/api/briefing', { cache: 'no-store' });
      const body = await res.json();
      if (body.ok && body.data) {
        setBriefingLive({ data: body.data as BriefingResponse, loading: false, error: null });
      } else {
        setBriefingLive({ data: null, loading: false, error: body.error || 'load failed' });
      }
    } catch (e) {
      setBriefingLive({ data: null, loading: false, error: String(e) });
    }
  };

  const generateBriefing = async () => {
    setBriefingBusy(true);
    setBriefingFeedback(null);
    try {
      const res = await fetch('/api/briefing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ triggeredBy: 'user' }),
      });
      const body = await res.json();
      if (body.ok) {
        setBriefingFeedback({ ok: true, message: 'Briefing generated: ' + (body.data?.briefing?.title || 'ok') });
        await loadBriefing();
      } else {
        setBriefingFeedback({ ok: false, message: body.error || 'Generate failed' });
      }
    } catch (e) {
      setBriefingFeedback({ ok: false, message: String(e) });
    } finally {
      setBriefingBusy(false);
    }
  };

  useEffect(() => {
    load();
    loadBriefing();
    const iv = setInterval(load, 5000);
    const iv2 = setInterval(loadBriefing, 30000);
    return () => { clearInterval(iv); clearInterval(iv2); };
  }, []);

  const sendTest = async () => {
    setBusy(true);
    try {
      const ts = new Date().toLocaleTimeString();
      const severity = testCategory === 'risk-warning' || testCategory === 'execution-failure' ? 'critical' : 'info';
      await fetch('/api/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: testCategory,
          severity,
          headline: 'Test notification: ' + testCategory + ' (' + ts + ')',
          detail: 'Generated locally to exercise the notification workflow. Dashboard delivery is recorded; external channels report their own state.',
          source: 'local-test',
        }),
      });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const testDelivery = async () => {
    setTestBusy(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/notifications/test-delivery', { method: 'POST' });
      const body = await res.json();
      if (body.ok && body.data?.attempts) {
        setTestResult(body.data.attempts as TestResultAttempt[]);
      } else {
        setTestResult([{ channel: 'all', status: 'failed', reason: body.error || 'unknown error' }]);
      }
    } catch (e) {
      setTestResult([{ channel: 'all', status: 'failed', reason: String(e) }]);
    } finally {
      setTestBusy(false);
    }
  };

  const acknowledge = async (id: string) => {
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    await load();
  };

  const clearAll = async () => {
    await fetch('/api/notifications', { method: 'DELETE' });
    await load();
  };

  const filtered = useMemo(
    () => filter === 'unread' ? entries.filter((e) => !e.acknowledged) : entries,
    [entries, filter],
  );

  const unreadCount = entries.filter((e) => !e.acknowledged).length;

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Notifications"
        description="Notification centre. Persisted in SQLite. Dashboard delivery is active. External channels (email, Telegram) activate when credentials are present; desktop / mobile are not deployed. Weekly briefing is auto-generated by the scheduler when 7 days have elapsed since the last."
      />

      <div className="border border-warn/50 bg-warn/10 px-3 py-2 text-xs text-warn">
        <div className="font-semibold">DELIVERY STATUS DEPENDS ON CREDENTIALS</div>
        <div className="mt-0.5 text-t1">
          In-app notifications are stored in SQLite and deduplicated server-side (60-second window). External channels show their real state below: skipped when credentials are missing, delivered when configured and reachable, failed with the reason when the send fails.
        </div>
      </div>

      <Panel
        title="Delivery channels"
        subtitle="Configuration read from server env vars. No secret value is ever returned to the browser."
        right={channelsLive.provenance ? <ProvenanceBadge p={channelsLive.provenance} /> : null}
        density="tight"
      >
        {!channelsLive.data ? (
          <div className="py-4 text-center text-xs text-t2">Checking channel configuration...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Channel</th>
                  <th className="cf-label px-2 py-1.5 text-left">Configured</th>
                  <th className="cf-label px-2 py-1.5 text-left">Active</th>
                  <th className="cf-label px-2 py-1.5 text-left">Note</th>
                </tr>
              </thead>
              <tbody>
                {channelsLive.data.channels.map((c) => (
                  <tr key={c.id} className="border-b border-line/60">
                    <td className="px-2 py-1 font-semibold text-t0">{c.name}</td>
                    <td className="px-2 py-1"><Badge tone={c.configured ? 'pos' : 'neg'}>{c.configured ? 'YES' : 'NO'}</Badge></td>
                    <td className="px-2 py-1"><Badge tone={c.active ? 'pos' : 'muted'}>{c.active ? 'ACTIVE' : 'INACTIVE'}</Badge></td>
                    <td className="px-2 py-1 text-2xs text-t2">{c.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Notification rules" subtitle="Required categories from the platform specification" density="tight">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line">
                <th className="cf-label px-2 py-1.5 text-left">Category</th>
                <th className="cf-label px-2 py-1.5 text-left">Delivery requirement</th>
                <th className="cf-label px-2 py-1.5 text-left">Notes</th>
              </tr>
            </thead>
            <tbody>
              {RULES.map((r) => (
                <tr key={r.id} className="border-b border-line/60">
                  <td className="px-2 py-1 font-semibold text-t0">{r.label}</td>
                  <td className="px-2 py-1 text-2xs text-t1">{r.requirement}</td>
                  <td className="px-2 py-1 text-2xs text-t2">{r.notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Weekly global economic briefing"
        subtitle={
          briefingLive.data?.latest
            ? `Latest: ${fmtTime(briefingLive.data.latest.generated_at)} · ${briefingLive.data.list.length} in history`
            : 'No briefings yet'
        }
        right={
          <button
            type="button"
            disabled={briefingBusy}
            onClick={generateBriefing}
            className="cf-focus border border-accent bg-accent/10 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50"
          >
            {briefingBusy ? 'GENERATING...' : 'GENERATE NOW'}
          </button>
        }
        density="tight"
      >
        {briefingFeedback ? (
          <div className={cn('mb-2 border px-2 py-1 text-2xs', briefingFeedback.ok ? 'border-pos/50 bg-pos/10 text-pos' : 'border-neg/50 bg-neg/10 text-neg')}>
            {briefingFeedback.message}
          </div>
        ) : null}

        {briefingLive.loading && !briefingLive.data ? (
          <div className="py-4 text-center text-xs text-t2">Loading briefing…</div>
        ) : !briefingLive.data?.latest ? (
          <div className="space-y-2 text-xs text-t2">
            <p>
              No briefings generated yet. The scheduler runs every 6 hours and generates one when 7 days
              have elapsed since the last. Click <span className="cf-num text-accent">GENERATE NOW</span> to
              produce one immediately.
            </p>
            {channelsLive.data ? (
              <p>
                Weekly schedule:{' '}
                <span className="text-t0">
                  {channelsLive.data.schedule.weeklyBriefing.dayOfWeek} {channelsLive.data.schedule.weeklyBriefing.timeLocal} local time
                </span>
              </p>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="accent">WEEKLY</Badge>
                <Badge tone={regimeTone(briefingLive.data.latest.content.regime.overall)}>
                  {briefingLive.data.latest.content.regime.overall}
                </Badge>
              </div>
              <h3 className="mt-1.5 text-sm font-semibold text-t0">{briefingLive.data.latest.title}</h3>
              <p className="mt-0.5 text-2xs text-t2">{briefingLive.data.latest.summary}</p>
            </div>

            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <div className="border border-line bg-bg1 px-2 py-1.5">
                <div className="cf-label">Regime</div>
                <div className="text-xs text-t0">{briefingLive.data.latest.content.regime.overall}</div>
                <div className="text-2xs text-t2">
                  {briefingLive.data.latest.content.regime.breadth_pct.toFixed(0)}% breadth · {briefingLive.data.latest.content.regime.high_vol_count} high-vol
                </div>
              </div>
              <div className="border border-line bg-bg1 px-2 py-1.5">
                <div className="cf-label">Cash</div>
                <div className="cf-num text-xs text-t0">{fmtPrice(briefingLive.data.latest.content.account.cash, 2)}</div>
              </div>
              <div className="border border-line bg-bg1 px-2 py-1.5">
                <div className="cf-label">Realised P&L</div>
                <div className={cn('cf-num text-xs', briefingLive.data.latest.content.account.realized_pnl >= 0 ? 'text-pos' : 'text-neg')}>
                  {fmtPrice(briefingLive.data.latest.content.account.realized_pnl, 2)}
                </div>
              </div>
              <div className="border border-line bg-bg1 px-2 py-1.5">
                <div className="cf-label">Orders / fills</div>
                <div className="cf-num text-xs text-t0">
                  {briefingLive.data.latest.content.activity.orders_filled} / {briefingLive.data.latest.content.activity.orders_total}
                </div>
              </div>
            </div>

            <div>
              <div className="cf-label mb-1">Highlights</div>
              <ul className="space-y-0.5 text-2xs text-t1">
                {briefingLive.data.latest.content.highlights.map((h, i) => (
                  <li key={i}>· {h}</li>
                ))}
              </ul>
            </div>

            <div>
              <div className="cf-label mb-1">Risks</div>
              <ul className="space-y-0.5 text-2xs">
                {briefingLive.data.latest.content.risks.map((r, i) => (
                  <li key={i} className="text-warn">· {r}</li>
                ))}
              </ul>
            </div>

            <div>
              <div className="cf-label mb-1">Market snapshot</div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-2xs">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="cf-label px-2 py-1 text-left">Symbol</th>
                      <th className="cf-label px-2 py-1 text-right">Last</th>
                      <th className="cf-label px-2 py-1 text-right">Weekly</th>
                      <th className="cf-label px-2 py-1 text-left">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {briefingLive.data.latest.content.market.map((m) => (
                      <tr key={m.symbol} className="border-b border-line/60">
                        <td className="px-2 py-1 font-semibold text-t0">{m.symbol}</td>
                        <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(m.last, m.last > 500 ? 2 : 4)}</td>
                        <td className={cn('px-2 py-1 cf-num text-right', m.change_pct >= 0 ? 'text-pos' : 'text-neg')}>
                          {fmtPct(m.change_pct)}
                        </td>
                        <td className="px-2 py-1 text-t2">{m.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {briefingLive.data.list.length > 1 ? (
              <div>
                <div className="cf-label mb-1">Previous briefings ({briefingLive.data.list.length - 1})</div>
                <ul className="space-y-1">
                  {briefingLive.data.list.slice(1, 6).map((b) => (
                    <li key={b.id} className="flex items-center justify-between gap-2 border border-line bg-bg1 px-2 py-1 text-2xs">
                      <span className="truncate text-t1">{b.title}</span>
                      <span className="cf-num text-t2 shrink-0">{fmtTime(b.generated_at)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </Panel>

      <Panel
        title="Notification log"
        subtitle={`${entries.length} entries · ${unreadCount} unread · persisted in SQLite`}
        right={
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setFilter('all')}
              className={cn('cf-focus border px-1.5 py-0.5 text-2xs', filter === 'all' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1')}>
              ALL
            </button>
            <button type="button" onClick={() => setFilter('unread')}
              className={cn('cf-focus border px-1.5 py-0.5 text-2xs', filter === 'unread' ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1')}>
              UNREAD ({unreadCount})
            </button>
            <button type="button" onClick={clearAll}
              className="cf-focus border border-line bg-bg2 px-1.5 py-0.5 text-2xs text-t1 hover:text-neg">
              CLEAR
            </button>
          </div>
        }
        density="tight"
      >
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="cf-label">Generate test</span>
          <Select
            value={testCategory}
            onChange={setTestCategory}
            options={RULES.map((r) => ({ value: r.id, label: r.label }))}
            size="xs"
            ariaLabel="Test category"
            className="min-w-[220px]"
          />
          <button type="button" onClick={sendTest} disabled={busy}
            className="cf-focus border border-accent bg-accent/10 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20 disabled:opacity-50">
            {busy ? 'PUSHING...' : 'PUSH TEST NOTIFICATION'}
          </button>
          <button type="button" onClick={testDelivery} disabled={testBusy}
            className="cf-focus border border-line bg-bg2 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0 disabled:opacity-50">
            {testBusy ? 'TESTING...' : 'TEST DELIVERY'}
          </button>
          <span className="text-2xs text-t2">Deduplication: identical headlines within 60 seconds are merged server-side.</span>
        </div>

        {testResult ? (
          <div className="mb-2 border border-line bg-bg1 px-2 py-1.5">
            <div className="cf-label mb-1">Test delivery result</div>
            <ul className="space-y-0.5">
              {testResult.map((a, i) => (
                <li key={i} className="text-2xs">
                  <span className={a.status === 'delivered' ? 'text-pos' : a.status === 'failed' ? 'text-neg' : 'text-t2'}>
                    {a.channel}: {a.status}
                  </span>
                  {a.messageId ? <span className="text-t2"> · msg {a.messageId}</span> : null}
                  {a.reason ? <span className="text-t2"> — {a.reason}</span> : null}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setTestResult(null)}
              className="cf-focus mt-1 border border-line px-1.5 py-0.5 text-2xs text-t1 hover:text-t0">
              DISMISS
            </button>
          </div>
        ) : null}

        {loading && entries.length === 0 ? (
          <div className="py-4 text-center text-xs text-t2">Loading notifications...</div>
        ) : loadError && entries.length === 0 ? (
          <EmptyState title="Log unavailable" message={loadError} />
        ) : filtered.length === 0 ? (
          <EmptyState title="No notifications" message="No notifications have been generated. Push a test notification above to exercise the workflow." />
        ) : (
          <ul className="space-y-1.5">
            {filtered.map((n) => (
              <li key={n.id} className={cn('border border-line bg-bg1 p-2', !n.acknowledged ? 'border-l-2 border-l-accent' : '')}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={SEVERITY_TONE[n.severity] ?? 'muted'}>{n.severity.toUpperCase()}</Badge>
                      <span className="text-2xs uppercase tracking-wider text-t2">{n.category}</span>
                      {!n.acknowledged ? <Badge tone="accent">UNREAD</Badge> : null}
                    </div>
                    <div className="mt-1 text-xs font-semibold text-t0">{n.headline}</div>
                    {n.detail ? <div className="mt-0.5 text-2xs text-t1">{n.detail}</div> : null}
                    <div className="mt-1 text-2xs text-t2">
                      {fmtTime(n.timestamp)} · source: {n.source} · dedup: {n.dedupKey}
                    </div>
                    <div className="mt-1">
                      <span className="cf-label">Delivery attempts: </span>
                      {n.deliveryAttempts.map((d, i) => (
                        <span key={i} className="mr-2 text-2xs">
                          <span className={cn(
                            d.status === 'delivered' ? 'text-pos' :
                            d.status === 'failed' ? 'text-neg' : 'text-t2'
                          )}>{d.channel}: {d.status}</span>
                          {d.reason ? <span className="text-t2"> ({d.reason})</span> : null}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="shrink-0">
                    {!n.acknowledged ? (
                      <button type="button" onClick={() => acknowledge(n.id)}
                        className="cf-focus border border-line px-1.5 py-0.5 text-2xs text-t1 hover:text-t0">
                        ACKNOWLEDGE
                      </button>
                    ) : (
                      <span className="text-2xs text-t2">{n.acknowledgedAt ? 'ack ' + fmtTime(n.acknowledgedAt) : 'acknowledged'}</span>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}