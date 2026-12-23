'use client';

import { useEffect, useMemo, useState } from 'react';
import { Panel, Badge, SectionHeader, EmptyState } from '@/components/ui/primitives';
import { Select } from '@/components/ui/Select';
import { cn, fmtTime } from '@/lib/format';

type AuditEntry = {
  id: number;
  timestamp: string;
  category: string;
  actor: string;
  action: string;
  target: string | null;
  detail_json: string | null;
  outcome: string;
};
type AuditResponse = { entries: AuditEntry[] };

const CATS = ['ALL', 'ORDER', 'RISK', 'MODE', 'LIMIT', 'SYSTEM', 'STRATEGY'];

function catTone(c: string): 'accent' | 'warn' | 'neg' | 'muted' | 'pos' {
  if (c === 'ORDER') return 'accent';
  if (c === 'RISK') return 'warn';
  if (c === 'MODE') return 'neg';
  if (c === 'LIMIT') return 'pos';
  if (c === 'STRATEGY') return 'accent';
  return 'muted';
}

function outcomeTone(o: string): 'pos' | 'neg' | 'warn' {
  if (o === 'OK') return 'pos';
  if (o === 'REJECTED') return 'neg';
  return 'warn';
}

function summarizeDetail(json: string | null): string {
  if (!json) return '';
  try {
    const o = JSON.parse(json);
    const parts: string[] = [];
    for (const [k, v] of Object.entries(o)) {
      if (v == null) continue;
      const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
      parts.push(k + '=' + s.slice(0, 60));
    }
    return parts.join(' · ');
  } catch {
    return json.slice(0, 120);
  }
}

export default function AuditPage() {
  const [cat, setCat] = useState('ALL');
  const [q, setQ] = useState('');
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState(500);
  const [expanded, setExpanded] = useState<number | null>(null);

  const load = async () => {
    try {
      const url = cat === 'ALL' ? `/api/audit?limit=${limit}` : `/api/audit?limit=${limit}&category=${cat}`;
      const res = await fetch(url, { cache: 'no-store' });
      const body = (await res.json()) as { ok: boolean; data?: AuditResponse; error?: string };
      if (body.ok && body.data) {
        setEntries(body.data.entries);
        setError(null);
      } else {
        setError(body.error ?? 'load failed');
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    const iv = setInterval(load, 8000);
    return () => clearInterval(iv);
  }, [cat, limit]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return entries;
    return entries.filter((e) =>
      e.action.toLowerCase().includes(term) ||
      (e.target ?? '').toLowerCase().includes(term) ||
      e.actor.toLowerCase().includes(term) ||
      (e.detail_json ?? '').toLowerCase().includes(term),
    );
  }, [entries, q]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { ORDER: 0, RISK: 0, MODE: 0, LIMIT: 0, SYSTEM: 0 };
    for (const e of entries) c[e.category] = (c[e.category] ?? 0) + 1;
    return c;
  }, [entries]);

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Audit Log"
        description="Immutable server-side audit trail from SQLite. Records every order submission, risk decision, mode change, risk limit change, and system event. Rejections, approvals and outcomes are all captured."
        right={<Badge tone="accent">SQLITE · AUDIT_LOG</Badge>}
      />

      <Panel title="Filters" density="tight">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            {CATS.map((c) => (
              <button key={c} type="button" onClick={() => setCat(c)}
                className={cn('cf-focus border px-2 py-1 text-2xs font-semibold uppercase tracking-wider',
                  cat === c ? 'border-accent bg-accent/10 text-accent' : 'border-line bg-bg2 text-t1 hover:text-t0')}>
                {c} {c !== 'ALL' ? '(' + (counts[c] ?? 0) + ')' : ''}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search action, target, actor, detail..."
            className="cf-focus ml-auto w-64 border border-line bg-bg2 px-2 py-1 text-xs text-t0 placeholder:text-t2"
          />
          <Select
            value={String(limit)}
            onChange={(v) => setLimit(Number(v))}
            options={[100, 200, 500, 1000].map((n) => ({ value: String(n), label: 'Last ' + n }))}
            size="sm"
            ariaLabel="Row limit"
            className="min-w-[110px]"
          />
          <button type="button" onClick={load}
            className="cf-focus border border-line bg-bg2 px-2 py-1 text-2xs text-t1 hover:text-t0">
            REFRESH
          </button>
        </div>
      </Panel>

      <Panel
        title="Entries"
        subtitle={`${filtered.length} of ${entries.length} · category ${cat}${q ? ' · search "' + q + '"' : ''}`}
        density="tight"
      >
        {loading && entries.length === 0 ? (
          <div className="py-8 text-center text-xs text-t2">Loading audit log...</div>
        ) : error && entries.length === 0 ? (
          <EmptyState title="Audit log unavailable" message={error} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No audit entries"
            message={entries.length === 0
              ? 'No server-side activity yet. Change the trading mode, submit a paper order, or update a risk limit to populate the audit trail.'
              : 'No entries match the current filter or search.'}
          />
        ) : (
          <div className="overflow-auto">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0 z-10 bg-bg1">
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left w-[160px]">Time</th>
                  <th className="cf-label px-2 py-1.5 text-left w-[100px]">Category</th>
                  <th className="cf-label px-2 py-1.5 text-left w-[120px]">Actor</th>
                  <th className="cf-label px-2 py-1.5 text-left w-[180px]">Action</th>
                  <th className="cf-label px-2 py-1.5 text-left w-[180px]">Target</th>
                  <th className="cf-label px-2 py-1.5 text-left w-[90px]">Outcome</th>
                  <th className="cf-label px-2 py-1.5 text-left">Detail</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((e) => {
                  const isExpanded = expanded === e.id;
                  return (
                    <>
                      <tr key={e.id} className="border-b border-line/40 cf-row-hover cursor-pointer"
                        onClick={() => setExpanded(isExpanded ? null : e.id)}>
                        <td className="px-2 py-1 cf-num text-t2 whitespace-nowrap">{fmtTime(e.timestamp)}</td>
                        <td className="px-2 py-1">
                          <Badge tone={catTone(e.category)}>{e.category}</Badge>
                        </td>
                        <td className="px-2 py-1 text-t1 truncate">{e.actor}</td>
                        <td className="px-2 py-1 text-t0">{e.action}</td>
                        <td className="px-2 py-1 cf-num text-t2 truncate" title={e.target ?? ''}>{e.target ?? '—'}</td>
                        <td className="px-2 py-1">
                          <Badge tone={outcomeTone(e.outcome)}>{e.outcome}</Badge>
                        </td>
                        <td className="px-2 py-1 cf-num text-t2 max-w-[400px] truncate" title={summarizeDetail(e.detail_json)}>
                          {summarizeDetail(e.detail_json)}
                        </td>
                      </tr>
                      {isExpanded ? (
                        <tr key={e.id + '-x'} className="border-b border-line/60 bg-bg1">
                          <td colSpan={7} className="px-3 py-2">
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-2xs">
                              <div><span className="cf-label">ID: </span><span className="cf-num text-t1">{e.id}</span></div>
                              <div><span className="cf-label">Timestamp: </span><span className="cf-num text-t1">{e.timestamp}</span></div>
                              <div className="col-span-2">
                                <div className="cf-label mb-1">Detail JSON</div>
                                <pre className="overflow-x-auto border border-line bg-bg2 px-2 py-1 text-t1">{e.detail_json ?? '(none)'}</pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      ) : null}
                    </>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="What gets logged" density="tight">
        <div className="grid gap-2 md:grid-cols-2 text-xs text-t1">
          <div>
            <div className="cf-label mb-0.5">ORDER</div>
            <div>Order submission, fills, broker rejection. Target is the order id.</div>
          </div>
          <div>
            <div className="cf-label mb-0.5">RISK</div>
            <div>Every risk approval and rejection, with the decision code.</div>
          </div>
          <div>
            <div className="cf-label mb-0.5">MODE</div>
            <div>Trading mode changes. Target is the new mode.</div>
          </div>
          <div>
            <div className="cf-label mb-0.5">LIMIT</div>
            <div>Risk limit updates with old value, new value, and version.</div>
          </div>
          <div className="md:col-span-2">
            <div className="cf-label mb-0.5">SYSTEM</div>
            <div>Reserved for system events (adapter errors, recovery). Currently empty — audit writes are driven by user and engine actions.</div>
          </div>
        </div>
      </Panel>
    </div>
  );
}