'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Panel, Badge, SectionHeader } from '@/components/ui/primitives';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';
import { INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';

type Quote = { symbol: string; last: number; changePct?: number; change?: number; bid?: number; ask?: number };
type Position = { symbol: string; qty: number; side?: string; avgPrice?: number; avg_price?: number; pnl?: number; unrealizedPnl?: number };
type Deployment = { id: string; symbol: string; tf: string; status?: string; strategy?: string };

const WATCH = ['BTCUSD', 'ETHUSD', 'EURUSD', 'GBPUSD', 'XAUUSD', 'USOIL', 'SPX', 'NDX'];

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
          <circle
            key={i}
            cx="60" cy="60" r={R}
            fill="none" stroke={s.color} strokeWidth="14"
            strokeDasharray={dash + ' ' + (C - dash)}
            strokeDashoffset={-offset}
            transform="rotate(-90 60 60)"
          />
        );
        offset += dash;
        return el;
      })}
      <text x="60" y="64" textAnchor="middle" fontSize="10" fill="#cbd5e1">{segments.length} classes</text>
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

  const [cmdHistory, setCmdHistory] = useState<string[]>([
    'XYROX-F Command Prompt ready. Type "help" for commands.',
  ]);
  const [cmd, setCmd] = useState('');
  const cmdEnd = useRef<HTMLDivElement | null>(null);

  const load = async () => {
    const [q, acct, dep, ai, st] = await Promise.all([
      getJson('/api/quotes?symbols=' + WATCH.join(',')),
      getJson('/api/account'),
      getJson('/api/strategies/deployed'),
      getJson('/api/intelligence'),
      getJson('/api/autonomous/status'),
    ]);
    const qmap: Record<string, Quote> = {};
    const qlist = Array.isArray(q) ? q : (q?.data ?? q?.quotes ?? []);
    if (Array.isArray(qlist)) qlist.forEach((it: any) => { if (it?.symbol) qmap[it.symbol] = it; });
    setQuotes(qmap);

    const pos = acct?.data?.positions ?? acct?.positions ?? [];
    setPositions(Array.isArray(pos) ? pos : []);
    setAccount(acct?.data?.account ?? acct?.account ?? acct?.data ?? null);
    setDeployments((dep?.data?.deployments ?? []) as Deployment[]);
    setIntel(ai?.ok ? ai.data : null);
    setAutonomous(st?.ok ? st.data : null);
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
      setCmdHistory((h) => [...h, 'Commands: help | status | quote <SYMBOL> | analyze <SYMBOL> [tf] | positions | deploy | pause | resume']);
      return;
    }
    if (head === 'status') {
      const eq = account?.equity ?? account?.cash ?? '—';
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
      const r = await getJson('/api/quotes?symbols=' + sym);
      const arr = Array.isArray(r) ? r : (r?.data ?? r?.quotes ?? []);
      const it = Array.isArray(arr) ? arr.find((x: any) => x.symbol === sym) ?? arr[0] : null;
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
    if (head === 'deploy') {
      setCmdHistory((h) => [...h, 'Use Strategy Lab to deploy: ' + window.location.origin + '/strategy-lab']);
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
  const totalPnl = positions.reduce((a, p) => a + (p.unrealizedPnl ?? p.pnl ?? 0), 0);

  const classAllocation = useMemo(() => {
    const map: Record<string, number> = {};
    positions.forEach((p) => {
      const inst = INSTRUMENT_BY_SYMBOL[p.symbol];
      const cls = inst?.cls ?? 'other';
      const val = Math.abs(p.qty) * (quotes[p.symbol]?.last ?? 0);
      map[cls] = (map[cls] ?? 0) + (val || 1);
    });
    const colors: Record<string, string> = { crypto: '#38bdf8', fx: '#a855f7', commodity: '#f59e0b', equity: '#22c55e', index: '#ef4444' };
    return Object.entries(map).map(([label, value]) => ({ label, value, color: colors[label] ?? '#64748b' }));
  }, [positions, quotes]);

  const autonomousEnabled = autonomous?.autonomousEnabled !== false;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
        <div>
          <div className="cf-label text-2xs text-t2">XYROX-F · COMMAND CENTER</div>
          <h1 className="text-lg font-semibold text-t0">Operational Intelligence</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={autonomousEnabled ? 'pos' : 'warn'}>AUTONOMOUS · {autonomousEnabled ? 'ACTIVE' : 'PAUSED'}</Badge>
          <Link href="/terminal" className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">Open Terminal</Link>
          <Link href="/autonomous" className="cf-focus border border-line px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0">Autonomous</Link>
        </div>
      </div>

      <div className="grid gap-2 md:grid-cols-6">
        <Panel density="tight" title="Total Equity"><div className="cf-num text-lg text-t0">{equity != null ? fmtPrice(equity) : '—'}</div></Panel>
        <Panel density="tight" title="Available Capital"><div className="cf-num text-lg text-t0">{account?.cash != null ? fmtPrice(account.cash) : '—'}</div></Panel>
        <Panel density="tight" title="Daily P&L"><div className={cn('cf-num text-lg', totalPnl >= 0 ? 'text-pos' : 'text-neg')}>{totalPnl !== 0 ? fmtPrice(totalPnl) : '—'}</div></Panel>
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
                    <div className="cf-label text-2xs text-t2">{sym}</div>
                    <div className="cf-num text-sm text-t0">{q?.last != null ? fmtPrice(q.last) : '—'}</div>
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
                      const avg = p.avgPrice ?? p.avg_price ?? 0;
                      const mark = quotes[p.symbol]?.last;
                      const pnl = p.unrealizedPnl ?? p.pnl ?? 0;
                      return (
                        <tr key={i} className="border-b border-line/60">
                          <td className="px-2 py-1 text-t0">{p.symbol}</td>
                          <td className="px-2 py-1 text-t2">{p.side ?? '—'}</td>
                          <td className="px-2 py-1 text-right cf-num">{p.qty}</td>
                          <td className="px-2 py-1 text-right cf-num text-t2">{avg ? fmtPrice(avg, d) : '—'}</td>
                          <td className="px-2 py-1 text-right cf-num text-t1">{mark != null ? fmtPrice(mark, d) : '—'}</td>
                          <td className={cn('px-2 py-1 text-right cf-num', pnl >= 0 ? 'text-pos' : 'text-neg')}>{pnl ? fmtPrice(pnl) : '—'}</td>
                        </tr>
                      );
                    })}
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
              <div className="flex items-center justify-between"><span className="cf-label">Recent activity</span><span className="cf-num text-t0">{autonomous?.activity?.length ?? 0}</span></div>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await fetch('/api/autonomous/status', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: autonomousEnabled ? 'pause' : 'resume' }) });
                    await load();
                  }}
                  className="cf-focus flex-1 border border-line bg-bg1 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t1 hover:text-t0"
                >{autonomousEnabled ? 'Pause Trading' : 'Resume Trading'}</button>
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
                  </div>
                ))}
              </div>
            </div>
          </Panel>

          <Panel density="tight" title="XYROX-F Command Prompt">
            <div className="mb-2 h-40 overflow-y-auto border border-line bg-bg0 p-2 cf-num text-2xs">
              {cmdHistory.map((l, i) => <div key={i} className="text-t1">{l}</div>)}
              <div ref={cmdEnd} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); const v = cmd; setCmd(''); runCommand(v); }} className="flex gap-2">
              <input
                value={cmd}
                onChange={(e) => setCmd(e.target.value)}
                placeholder="help | status | quote BTCUSD | analyze BTCUSD 1h"
                className="cf-focus flex-1 border border-line bg-bg2 px-2 py-1 text-xs text-t0"
              />
              <button type="submit" className="cf-focus border border-accent bg-accent/10 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-accent hover:bg-accent/20">RUN</button>
            </form>
          </Panel>
        </div>
      </div>

      {intel ? (
        <Panel density="tight" title="Global Intelligence Snapshot">
          <div className="grid gap-2 md:grid-cols-5">
            {intel.groups?.slice(0, 5).map((g: any) => (
              <div key={g.id} className="border border-line bg-bg1 p-2">
                <div className="cf-label text-2xs text-t2">{g.title}</div>
                <div className="mt-1 space-y-0.5">
                  {g.series?.slice(0, 2).map((s: any) => (
                    <div key={s.symbol} className="flex items-center justify-between text-2xs">
                      <span className="text-t1">{s.label}</span>
                      <span className={cn('cf-num', (s.changePct ?? 0) >= 0 ? 'text-pos' : 'text-neg')}>
                        {s.price != null ? fmtPrice(s.price) : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}