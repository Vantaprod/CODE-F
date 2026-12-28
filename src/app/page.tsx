'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Panel, Badge } from '@/components/ui/primitives';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';
import { INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';

type Quote = { symbol: string; last: number; changePct?: number; change?: number };
type Position = { symbol: string; qty: number; side?: string; avgPrice?: number; avg_price?: number; pnl?: number; unrealizedPnl?: number };
type Deployment = {
  id: string; name?: string; library_id?: string; symbol: string; tf: string;
  status?: string; strategy_type?: string; last_signal?: string;
  signal_count?: number; order_count?: number; rejection_count?: number;
  eval_count?: number; last_eval_summary?: string; last_evaluated_at?: string;
};
type Activity = { id: string; at: string; type: string; symbol: string | null; message: string; outcome: string | null };
type Headline = { id: string; time: string; title: string; source: string; tag: string };

const WATCH = ['BTCUSD', 'ETHUSD', 'SPX', 'NDX', 'EURUSD', 'GBPUSD', 'XAUUSD', 'USOIL'];

function parseQuotes(raw: any): Record<string, Quote> {
  const qmap: Record<string, Quote> = {};
  if (!raw) return qmap;
  const candidates: any[] = [];
  if (Array.isArray(raw)) candidates.push(raw);
  if (Array.isArray(raw.data)) candidates.push(raw.data);
  if (raw.data && Array.isArray(raw.data.quotes)) candidates.push(raw.data.quotes);
  if (raw.data && Array.isArray(raw.data.results)) candidates.push(raw.data.results);
  if (Array.isArray(raw.quotes)) candidates.push(raw.quotes);
  for (const list of candidates) {
    if (!Array.isArray(list)) continue;
    for (const it of list) {
      if (it && it.symbol) qmap[String(it.symbol).toUpperCase()] = it as Quote;
    }
    if (Object.keys(qmap).length > 0) break;
  }
  return qmap;
}

async function getJson(url: string): Promise<any> {
  try { const r = await fetch(url, { cache: 'no-store' }); return await r.json(); } catch { return null; }
}

function Donut({ segments }: { segments: { label: string; value: number; color: string }[] }) {
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  const R = 48, C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <svg viewBox="0 0 120 120" className="h-32 w-32">
      <circle cx="60" cy="60" r={R} fill="none" stroke="#1e335c" strokeWidth="14" />
      {segments.map((s, i) => {
        const frac = s.value / total;
        const dash = C * frac;
        const el = (
          <circle key={i} cx="60" cy="60" r={R} fill="none" stroke={s.color} strokeWidth="14"
            strokeDasharray={dash + ' ' + (C - dash)} strokeDashoffset={-offset} transform="rotate(-90 60 60)" />
        );
        offset += dash;
        return el;
      })}
      <text x="60" y="64" textAnchor="middle" fontSize="10" fill="#cbd5e1">{segments.length}</text>
    </svg>
  );
}

export default function CommandCenterPage() {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [positions, setPositions] = useState<Position[]>([]);
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [account, setAccount] = useState<any>(null);
  const [intel, setIntel] = useState<any>(null);
  const [autonomous, setAutonomous] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [cmdHistory, setCmdHistory] = useState<string[]>(['XYROX-F Command Prompt ready. Type "help" for commands.']);
  const [cmd, setCmd] = useState('');
  const cmdEnd = useRef<HTMLDivElement | null>(null);

  const load = async () => {
    setRefreshing(true);
    const [q, acct, dep, ai, st] = await Promise.all([
      getJson('/api/quotes?symbols=' + WATCH.join(',')),
      getJson('/api/account'),
      getJson('/api/strategies/deployed'),
      getJson('/api/intelligence'),
      getJson('/api/autonomous/status'),
    ]);
    let qmap = parseQuotes(q);
    if (Object.keys(qmap).length === 0) {
      for (const sym of WATCH) {
        const one = await getJson('/api/quotes?symbols=' + encodeURIComponent(sym));
        const m = parseQuotes(one);
        Object.assign(qmap, m);
      }
    }
    setQuotes(qmap);
    setPositions((acct?.data?.positions ?? acct?.positions ?? []) as Position[]);
    setAccount(acct?.data?.account ?? acct?.account ?? acct?.data ?? null);
    setDeployments((dep?.data?.deployments ?? dep?.deployments ?? []) as Deployment[]);
    setIntel(ai?.ok ? ai.data : null);
    setAutonomous(st?.ok ? st.data : null);
    setRefreshing(false);
  };

  useEffect(() => {
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => { cmdEnd.current?.scrollIntoView({ behavior: 'smooth' }); }, [cmdHistory]);

  const runCommand = async (raw: string) => {
    const line = raw.trim();
    if (!line) return;
    setCmdHistory((h) => [...h, '> ' + line]);
    const [head, ...rest] = line.toLowerCase().split(/\s+/);
    if (head === 'help') {
      setCmdHistory((h) => [...h, 'Commands: help | status | quote <SYMBOL> | analyze <SYMBOL> [tf] | positions | pause | resume | refresh']);
      return;
    }
    if (head === 'refresh') { await load(); setCmdHistory((h) => [...h, 'refreshed']); return; }
    if (head === 'status') {
      const eq = account?.equity ?? account?.cash ?? '-';
      setCmdHistory((h) => [...h, 'equity: ' + eq + ' | positions: ' + positions.length + ' | deployments: ' + deployments.length]);
      return;
    }
    if (head === 'positions') {
      if (!positions.length) setCmdHistory((h) => [...h, 'no open positions']);
      else positions.forEach((p) => setCmdHistory((h) => [...h, p.symbol + ' ' + (p.side ?? '') + ' qty=' + p.qty]));
      return;
    }
    if (head === 'quote') {
      const sym = (rest[0] || 'BTCUSD').toUpperCase();
      const r = await getJson('/api/quotes?symbols=' + encodeURIComponent(sym));
      const qm = parseQuotes(r);
      const it = qm[sym];
      setCmdHistory((h) => [...h, it ? sym + ' ' + fmtPrice(it.last) + (it.changePct != null ? ' (' + fmtPct(it.changePct) + ')' : '') : sym + ': unavailable']);
      return;
    }
    if (head === 'analyze') {
      const sym = (rest[0] || 'BTCUSD').toUpperCase();
      const tf = rest[1] || '1h';
      const r = await fetch('/api/analysis/chart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ symbol: sym, tf }) }).then((x) => x.json()).catch(() => null);
      if (r?.ok) setCmdHistory((h) => [...h, sym + ' ' + tf + ' -> ' + r.data.analysis.proposal.decision + ' (conf ' + r.data.analysis.proposal.confidence + '%)']);
      else setCmdHistory((h) => [...h, 'analysis failed']);
      await load();
      return;
    }
    if (head === 'pause' || head === 'resume') {
      await fetch('/api/autonomous/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: head }) });
      setCmdHistory((h) => [...h, 'autonomous: ' + head + 'd']);
      await load();
      return;
    }
    setCmdHistory((h) => [...h, 'Unknown command. Type "help".']);
  };

  const equity = account?.equity ?? account?.cash ?? null;
  const cash = account?.cash ?? null;

  const computeMark = (p: Position): number | null => {
    const q = quotes[p.symbol];
    return q?.last ?? null;
  };

  const computePnl = (p: Position): number | null => {
    if (p.unrealizedPnl != null) return p.unrealizedPnl;
    if (p.pnl != null) return p.pnl;
    const avg = p.avgPrice ?? p.avg_price ?? null;
    const mark = computeMark(p);
    if (avg == null || mark == null) return null;
    const dir = p.side === 'short' ? -1 : 1;
    return (mark - avg) * p.qty * dir;
  };

  const totalPnl = positions.reduce((a, p) => a + (computePnl(p) ?? 0), 0);

  const classAllocation = useMemo(() => {
    const map: Record<string, number> = {};
    positions.forEach((p) => {
      const inst = INSTRUMENT_BY_SYMBOL[p.symbol];
      const cls = inst?.cls ?? 'other';
      const mark = quotes[p.symbol]?.last ?? 0;
      const val = Math.abs(p.qty) * (mark || 1);
      map[cls] = (map[cls] ?? 0) + val;
    });
    const colors: Record<string, string> = { crypto: '#38bdf8', fx: '#a855f7', commodity: '#f59e0b', equity: '#22c55e', index: '#ef4444' };
    return Object.entries(map).map(([label, value]) => ({ label, value, color: colors[label] ?? '#64748b' }));
  }, [positions, quotes]);

  const autonomousEnabled = autonomous?.autonomousEnabled !== false;
  const activity = (autonomous?.activity ?? []) as Activity[];
  const headlines = (intel?.headlines ?? []) as Headline[];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <div className="cf-label text-2xs text-t2">XYROX-F - COMMAND CENTER</div>
          <h1 className="text-lg font-semibold text-t0">Operational Intelligence</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={autonomousEnabled ? 'pos' : 'warn'}>AUTONOMOUS - {autonomousEnabled ? 'ACTIVE' : 'PAUSED'}</Badge>
          <button type="button" onClick={() => load()} disabled={refreshing}
            className="cf-focus border border-line bg-bg1 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0 disabled:opacity-50">
            {refreshing ? '...' : 'Refresh'}
          </button>
          <Link href="/terminal" className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">Open Terminal</Link>
          <Link href="/autonomous" className="cf-focus border border-line px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0">Autonomous</Link>
          <Link href="/intelligence" className="cf-focus border border-line px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0">Intelligence</Link>
        </div>
      </div>

      <div className="grid gap-2 md:grid-cols-6">
        <Panel density="tight" title="Total Equity"><div className="cf-num text-lg text-t0">{equity != null ? fmtPrice(equity) : '-'}</div></Panel>
        <Panel density="tight" title="Available Capital"><div className="cf-num text-lg text-t0">{cash != null ? fmtPrice(cash) : '-'}</div></Panel>
        <Panel density="tight" title="Open P&L"><div className={cn('cf-num text-lg', totalPnl >= 0 ? 'text-pos' : 'text-neg')}>{totalPnl ? fmtPrice(totalPnl) : '-'}</div></Panel>
        <Panel density="tight" title="Active Strategies"><div className="cf-num text-lg text-t0">{deployments.length}</div></Panel>
        <Panel density="tight" title="Open Positions"><div className="cf-num text-lg text-t0">{positions.length}</div></Panel>
        <Panel density="tight" title="System"><div className="text-lg"><Badge tone={autonomousEnabled ? 'pos' : 'warn'}>{autonomousEnabled ? 'LIVE' : 'PAUSED'}</Badge></div></Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          <Panel density="tight" title="Market Watch">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {WATCH.map((sym) => {
                const q = quotes[sym];
                const up = (q?.changePct ?? 0) >= 0;
                return (
                  <div key={sym} className="border border-line bg-bg1 p-2">
                    <div className="flex items-center justify-between">
                      <span className="cf-label text-2xs text-t2">{sym}</span>
                      <span className="cf-label text-2xs text-t2">{INSTRUMENT_BY_SYMBOL[sym]?.cls ?? ''}</span>
                    </div>
                    <div className="cf-num text-sm text-t0">{q?.last != null ? fmtPrice(q.last) : '-'}</div>
                    <div className={cn('cf-num text-2xs', up ? 'text-pos' : 'text-neg')}>
                      {q?.changePct != null ? fmtPct(q.changePct) : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel density="tight" title="Open Positions">
            {positions.length === 0 ? <div className="text-xs text-t2">No open positions.</div> : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead><tr className="border-b border-line">
                    <th className="cf-label px-2 py-1 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1 text-left">Side</th>
                    <th className="cf-label px-2 py-1 text-right">Qty</th>
                    <th className="cf-label px-2 py-1 text-right">Avg</th>
                    <th className="cf-label px-2 py-1 text-right">Mark</th>
                    <th className="cf-label px-2 py-1 text-right">P&L</th>
                  </tr></thead>
                  <tbody>
                    {positions.map((p, i) => {
                      const d = INSTRUMENT_BY_SYMBOL[p.symbol]?.digits ?? 2;
                      const avg = p.avgPrice ?? p.avg_price ?? null;
                      const mark = computeMark(p);
                      const pnl = computePnl(p);
                      return (
                        <tr key={i} className="border-b border-line/60">
                          <td className="px-2 py-1 text-t0">{p.symbol}</td>
                          <td className="px-2 py-1 text-t2">{p.side ?? '-'}</td>
                          <td className="px-2 py-1 text-right cf-num">{p.qty}</td>
                          <td className="px-2 py-1 text-right cf-num text-t2">{avg != null ? fmtPrice(avg, d) : '-'}</td>
                          <td className="px-2 py-1 text-right cf-num text-t1">{mark != null ? fmtPrice(mark, d) : '-'}</td>
                          <td className={cn('px-2 py-1 text-right cf-num', (pnl ?? 0) >= 0 ? 'text-pos' : 'text-neg')}>{pnl != null ? fmtPrice(pnl) : '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel density="tight" title="Strategy Performance">
            {deployments.length === 0 ? <div className="text-xs text-t2">No deployed strategies.</div> : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead><tr className="border-b border-line">
                    <th className="cf-label px-2 py-1 text-left">Name</th>
                    <th className="cf-label px-2 py-1 text-left">Symbol</th>
                    <th className="cf-label px-2 py-1 text-left">TF</th>
                    <th className="cf-label px-2 py-1 text-left">Status</th>
                    <th className="cf-label px-2 py-1 text-right">Signals</th>
                    <th className="cf-label px-2 py-1 text-right">Orders</th>
                    <th className="cf-label px-2 py-1 text-right">Rej</th>
                    <th className="cf-label px-2 py-1 text-left">Last</th>
                  </tr></thead>
                  <tbody>
                    {deployments.map((d) => (
                      <tr key={d.id} className="border-b border-line/60">
                        <td className="px-2 py-1 text-t0">{d.name ?? d.library_id ?? d.id}</td>
                        <td className="px-2 py-1 text-t1">{d.symbol}</td>
                        <td className="px-2 py-1 text-t2">{d.tf}</td>
                        <td className="px-2 py-1"><Badge tone={d.status === 'active' ? 'pos' : d.status === 'paused' ? 'warn' : 'muted'}>{d.status ?? '-'}</Badge></td>
                        <td className="px-2 py-1 text-right cf-num text-t2">{d.signal_count ?? 0}</td>
                        <td className="px-2 py-1 text-right cf-num text-t2">{d.order_count ?? 0}</td>
                        <td className="px-2 py-1 text-right cf-num text-t2">{d.rejection_count ?? 0}</td>
                        <td className="px-2 py-1 text-2xs text-t2">{d.last_signal ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-3">
          <Panel density="tight" title="Autonomous Trading AI">
            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between"><span className="cf-label">Status</span><Badge tone={autonomousEnabled ? 'pos' : 'warn'}>{autonomousEnabled ? 'ACTIVE' : 'PAUSED'}</Badge></div>
              <div className="flex items-center justify-between"><span className="cf-label">Analysis runs</span><span className="cf-num text-t0">{autonomous?.runs?.length ?? 0}</span></div>
              <div className="flex items-center justify-between"><span className="cf-label">Recent activity</span><span className="cf-num text-t0">{activity.length}</span></div>
              <div className="mt-2 flex gap-2">
                <button type="button"
                  onClick={async () => {
                    await fetch('/api/autonomous/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: autonomousEnabled ? 'pause' : 'resume' }) });
                    await load();
                  }}
                  className="cf-focus flex-1 border border-line bg-bg1 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0"
                >{autonomousEnabled ? 'Pause' : 'Resume'}</button>
                <Link href="/autonomous" className="cf-focus flex-1 border border-accent bg-accent/10 px-2 py-1 text-center text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">Workspace</Link>
              </div>
            </div>
          </Panel>

          <Panel density="tight" title="Portfolio Overview">
            <div className="flex items-center gap-3">
              <Donut segments={classAllocation.length ? classAllocation : [{ label: 'empty', value: 1, color: '#1e335c' }]} />
              <div className="space-y-1 text-2xs">
                {classAllocation.length === 0 ? <div className="text-t2">No allocation</div> : classAllocation.map((s) => (
                  <div key={s.label} className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                    <span className="text-t1">{s.label}</span>
                    <span className="cf-num ml-auto text-t2">{fmtPrice(s.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          </Panel>

          <Panel density="tight" title="Recent Activity">
            {activity.length === 0 ? <div className="text-xs text-t2">No activity yet.</div> : (
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {activity.slice(0, 10).map((a) => (
                  <div key={a.id} className="border-b border-line/60 pb-1 text-2xs">
                    <div className="flex items-center justify-between">
                      <Badge tone={a.type === 'CHART_ANALYSIS' ? 'accent' : 'muted'}>{a.type}</Badge>
                      <span className="cf-num text-t2">{fmtTime(a.at)}</span>
                    </div>
                    <div className="mt-0.5 text-t1">{a.message}</div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel density="tight" title="XYROX-F Command Prompt">
            <div className="mb-2 h-32 overflow-y-auto border border-line bg-bg0 p-2 cf-num text-2xs">
              {cmdHistory.map((l, i) => <div key={i} className="text-t1">{l}</div>)}
              <div ref={cmdEnd} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); const v = cmd; setCmd(''); runCommand(v); }} className="flex gap-2">
              <input value={cmd} onChange={(e) => setCmd(e.target.value)}
                placeholder="help | quote BTCUSD | analyze BTCUSD 1h"
                className="cf-focus flex-1 border border-line bg-bg2 px-2 py-1 text-xs text-t0" />
              <button type="submit" className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">RUN</button>
            </form>
          </Panel>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <Panel density="tight" title="Headlines">
          {headlines.length === 0 ? <div className="text-xs text-t2">No headlines.</div> : (
            <div className="space-y-2">
              {headlines.slice(0, 8).map((h) => (
                <div key={h.id} className="flex items-start gap-2 border-b border-line/60 pb-1">
                  <span className={cn('mt-1 h-2 w-2 rounded-full', h.tag === 'breaking' ? 'bg-neg' : h.tag === 'macro' ? 'bg-accent' : h.tag === 'crypto' ? 'bg-warn' : 'bg-pos')} />
                  <div className="flex-1">
                    <div className="text-xs text-t0">{h.title}</div>
                    <div className="cf-num text-2xs text-t2">{h.source} - {fmtTime(h.time)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel density="tight" title="Global Markets">
          {intel?.groups ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {intel.groups.slice(0, 4).map((g: any) => (
                <div key={g.id} className="border border-line bg-bg1 p-2">
                  <div className="cf-label text-2xs text-t2">{g.title}</div>
                  <div className="mt-1 space-y-0.5">
                    {g.series?.slice(0, 3).map((s: any) => (
                      <div key={s.symbol} className="flex items-center justify-between text-2xs">
                        <span className="text-t1">{s.label}</span>
                        <span className={cn('cf-num', (s.changePct ?? 0) >= 0 ? 'text-pos' : 'text-neg')}>
                          {s.price != null ? fmtPrice(s.price) : '-'}
                          {s.changePct != null ? ' ' + fmtPct(s.changePct) : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : <div className="text-xs text-t2">Loading...</div>}
        </Panel>
      </div>
    </div>
  );
}