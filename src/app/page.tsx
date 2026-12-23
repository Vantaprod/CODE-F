'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { Panel, Stat, ProvenanceBadge, SectionHeader } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';

const WATCH = ['SPX','NDX','DJI','VIX','EURUSD','GBPUSD','USDJPY','BTCUSD','ETHUSD','XAUUSD','WTI','BRENT'];

type Quote = { last: number; changePct: number };
type QuotesResponse = {
  results: Array<{ symbol: string; ok: boolean; data?: Quote; provenance?: { kind: string; source: string }; asOf?: string }>;
};

type AccountData = {
  account: {
    id: string; name: string; currency: string;
    cash: number; peak_equity: number; realized_pnl: number; initial_balance: number;
  };
  positions: Array<{ symbol: string; qty: number; avg_price: number }>;
};

type OrderRow = { id: string; symbol: string; side: string; type: string; qty: number; status: string; submitted_at: string; };
type ExecutionRow = { id: string; symbol: string; side: string; qty: number; price: number; fee: number; executed_at: string; };
type OrdersResponse = { orders: OrderRow[]; executions: ExecutionRow[] };

type ModeResponse = { mode: string };

const MODE_LABEL: Record<string, string> = {
  observe: 'OBSERVE ONLY',
  paper: 'PAPER TRADING',
  supervised: 'SUPERVISED LIVE',
  autonomous: 'AUTONOMOUS LIVE',
};

export default function OverviewPage() {
  const quotes = useLive<QuotesResponse>(`/api/quotes?symbols=${WATCH.join(',')}`, 15000);
  const account = useLive<AccountData>('/api/account', 8000);
  const orders = useLive<OrdersResponse>('/api/orders', 5000);
  const modeLive = useLive<ModeResponse>('/api/mode', 5000);

  const marketOnline = !quotes.error && (quotes.data?.results ?? []).length > 0;
  const accountOnline = !account.error && account.data != null;
  const mode = modeLive.data?.mode ?? 'observe';

  const rows = useMemo(() => {
    const out: Array<{ symbol: string; last: number; changePct: number; source: string }> = [];
    for (const r of quotes.data?.results ?? []) {
      if (r.ok && r.data) {
        out.push({ symbol: r.symbol, last: r.data.last, changePct: r.data.changePct, source: r.provenance?.source ?? 'unknown' });
      }
    }
    return out;
  }, [quotes.data]);

  const positions = account.data?.positions ?? [];
  const acct = account.data?.account;

  const equityApprox = useMemo(() => {
    if (!acct) return 0;
    let eq = acct.cash;
    for (const p of positions) {
      const live = rows.find((r) => r.symbol === p.symbol)?.last;
      eq += p.qty * (live ?? p.avg_price);
    }
    return eq;
  }, [acct, positions, rows]);

  const recentOrders = (orders.data?.orders ?? []).slice(0, 5);
  const recentExecutions = (orders.data?.executions ?? []).slice(0, 5);

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Command Centre"
        description="System status, paper account, live market snapshot, recent activity. Market data is live. Paper trades are persisted in SQLite. No live broker is connected."
        right={
          <span className="inline-flex items-center gap-2 border border-line bg-bg1 px-2 py-1 text-2xs">
            <span className={cn(
              'h-1.5 w-1.5 rounded-full',
              mode === 'paper' ? 'bg-accent' : mode === 'observe' ? 'bg-warn' : 'bg-neg',
            )} />
            <span className="cf-num text-t0">MODE {MODE_LABEL[mode] ?? mode.toUpperCase()}</span>
          </span>
        }
      />

      {/* System status */}
      <Panel title="System status" subtitle="Engine connectivity — honest state" density="tight">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">
          <div className="border border-line bg-bg1 px-2 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className={cn('h-1.5 w-1.5 rounded-full', marketOnline ? 'bg-pos' : quotes.loading ? 'bg-warn' : 'bg-neg')} />
              <span className="cf-label">Market data</span>
            </div>
            <div className="mt-0.5 text-2xs text-t2">{marketOnline ? 'Adapters reachable' : quotes.loading ? 'Fetching...' : 'No response'}</div>
          </div>
          <div className="border border-line bg-bg1 px-2 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className={cn('h-1.5 w-1.5 rounded-full', accountOnline ? 'bg-pos' : 'bg-neg')} />
              <span className="cf-label">Paper engine</span>
            </div>
            <div className="mt-0.5 text-2xs text-t2">{accountOnline ? 'SQLite + paper broker live' : 'No DB response'}</div>
          </div>
          <div className="border border-line bg-bg1 px-2 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-neg" />
              <span className="cf-label">Risk engine</span>
            </div>
            <div className="mt-0.5 text-2xs text-t2">Active for paper orders</div>
          </div>
          <div className="border border-line bg-bg1 px-2 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-neg" />
              <span className="cf-label">Live broker</span>
            </div>
            <div className="mt-0.5 text-2xs text-t2">Not connected</div>
          </div>
          <div className="border border-line bg-bg1 px-2 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-neg" />
              <span className="cf-label">Auth / MFA</span>
            </div>
            <div className="mt-0.5 text-2xs text-t2">Not deployed</div>
          </div>
          <div className="border border-line bg-bg1 px-2 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-neg" />
              <span className="cf-label">Notifications</span>
            </div>
            <div className="mt-0.5 text-2xs text-t2">No external channel</div>
          </div>
        </div>
      </Panel>

      {/* Paper account */}
      <Panel
        title="Paper account"
        subtitle={acct ? acct.name + ' · ' + acct.id : 'No account'}
        density="tight"
      >
        {!acct ? (
          <div className="py-3 text-center text-xs text-t2">Loading paper account...</div>
        ) : (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
            <Stat label="Equity (approx)" value={fmtPrice(equityApprox, 2)} unit={acct.currency} hint="cash + live mark" />
            <Stat label="Cash" value={fmtPrice(acct.cash, 2)} unit={acct.currency} />
            <Stat label="Realised P&L" value={fmtPrice(acct.realized_pnl, 2)} tone={acct.realized_pnl >= 0 ? 'pos' : 'neg'} />
            <Stat label="Initial balance" value={fmtPrice(acct.initial_balance, 2)} unit={acct.currency} />
            <Stat label="Positions" value={String(positions.length)} hint={positions.slice(0, 3).map((p) => p.symbol).join(', ') + (positions.length > 3 ? '…' : '')} />
            <Stat label="Peak equity" value={fmtPrice(acct.peak_equity, 2)} />
          </div>
        )}
      </Panel>

      {/* Market snapshot */}
      <Panel
        title="Market snapshot"
        subtitle="Live quotes — Binance (LIVE) / Yahoo (DELAYED)"
        right={rows.length > 0 ? <ProvenanceBadge p={{ kind: 'live', source: 'CODE-F adapters', asOf: null }} /> : null}
        density="tight"
      >
        {quotes.loading && rows.length === 0 ? (
          <p className="px-1 py-3 text-xs text-t2">Fetching quotes...</p>
        ) : quotes.error ? (
          <p className="px-1 py-3 text-xs text-neg">Adapter error: {quotes.error}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                  <th className="cf-label px-2 py-1.5 text-left">Name</th>
                  <th className="cf-label px-2 py-1.5 text-right">Last</th>
                  <th className="cf-label px-2 py-1.5 text-right">Change</th>
                  <th className="cf-label px-2 py-1.5 text-left">Source</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const inst = INSTRUMENT_BY_SYMBOL[r.symbol];
                  const digits = inst?.digits ?? 2;
                  return (
                    <tr key={r.symbol} className="border-b border-line/60 cf-row-hover">
                      <td className="px-2 py-1 font-semibold text-t0">{r.symbol}</td>
                      <td className="px-2 py-1 text-t1">{inst?.name ?? r.symbol}</td>
                      <td className="px-2 py-1 cf-num text-right text-t0">{fmtPrice(r.last, digits)}</td>
                      <td className={cn('px-2 py-1 cf-num text-right', r.changePct >= 0 ? 'text-pos' : 'text-neg')}>
                        {fmtPct(r.changePct)}
                      </td>
                      <td className="px-2 py-1 text-2xs text-t1">{r.source}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Recent activity */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel
          title="Recent orders"
          subtitle={recentOrders.length === 0 ? 'No orders yet' : 'Last 5 orders from the paper engine'}
          density="tight"
        >
          {recentOrders.length === 0 ? (
            <div className="space-y-2 text-xs text-t2">
              <p>No orders yet. Open the Trading Terminal in PAPER TRADING mode to submit one.</p>
              <Link href="/terminal" className="cf-focus inline-block border border-line px-2 py-1 text-2xs text-accent hover:border-accent">
                OPEN TRADING TERMINAL
              </Link>
            </div>
          ) : (
            <ul className="space-y-1">
              {recentOrders.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-2 border border-line bg-bg1 px-2 py-1 text-xs">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="font-semibold text-t0">{o.symbol}</span>
                    <span className={cn('cf-num text-2xs', o.side === 'BUY' ? 'text-pos' : 'text-neg')}>{o.side}</span>
                    <span className="cf-num text-2xs text-t1">{o.qty}</span>
                    <span className="text-2xs uppercase text-t2">{o.type}</span>
                  </div>
                  <div className="text-right">
                    <div className="text-2xs text-t1">{o.status}</div>
                    <div className="cf-num text-2xs text-t2">{fmtTime(o.submitted_at)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Recent executions"
          subtitle={recentExecutions.length === 0 ? 'No fills yet' : 'Last 5 fills · PAPER venue'}
          density="tight"
        >
          {recentExecutions.length === 0 ? (
            <div className="space-y-2 text-xs text-t2">
              <p>No executions yet. Fills appear here once paper orders cross the limit or are submitted as MARKET.</p>
              <Link href="/execution" className="cf-focus inline-block border border-line px-2 py-1 text-2xs text-accent hover:border-accent">
                OPEN EXECUTION
              </Link>
            </div>
          ) : (
            <ul className="space-y-1">
              {recentExecutions.map((e) => {
                const digits = INSTRUMENT_BY_SYMBOL[e.symbol]?.digits ?? 2;
                return (
                  <li key={e.id} className="flex items-center justify-between gap-2 border border-line bg-bg1 px-2 py-1 text-xs">
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-semibold text-t0">{e.symbol}</span>
                      <span className={cn('cf-num text-2xs', e.side === 'BUY' ? 'text-pos' : 'text-neg')}>{e.side}</span>
                      <span className="cf-num text-2xs text-t1">{e.qty} @ {fmtPrice(e.price, digits)}</span>
                    </div>
                    <div className="text-right">
                      <div className="cf-num text-2xs text-t1">fee {fmtPrice(e.fee, 2)}</div>
                      <div className="cf-num text-2xs text-t2">{fmtTime(e.executed_at)}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>

      {/* Navigation */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Intelligence" density="tight">
          <div className="space-y-2 text-xs">
            <p className="text-t1">Live regime and cross-asset intelligence in AI Intelligence. Global Intelligence carries scenario data labelled SIMULATED until a real news adapter is connected.</p>
            <div className="flex gap-2">
              <Link href="/ai" className="cf-focus inline-block border border-line px-2 py-1 text-2xs text-accent hover:border-accent">AI INTELLIGENCE</Link>
              <Link href="/intelligence" className="cf-focus inline-block border border-line px-2 py-1 text-2xs text-accent hover:border-accent">GLOBAL INTELLIGENCE</Link>
            </div>
          </div>
        </Panel>
        <Panel title="Strategy" density="tight">
          <div className="space-y-2 text-xs">
            <p className="text-t1">Backtest strategies over live historical candles in Strategy Lab. Promote only after out-of-sample gates pass.</p>
            <div className="flex gap-2">
              <Link href="/strategy-lab" className="cf-focus inline-block border border-line px-2 py-1 text-2xs text-accent hover:border-accent">STRATEGY LAB</Link>
              <Link href="/risk" className="cf-focus inline-block border border-line px-2 py-1 text-2xs text-accent hover:border-accent">RISK</Link>
              <Link href="/portfolio" className="cf-focus inline-block border border-line px-2 py-1 text-2xs text-accent hover:border-accent">PORTFOLIO</Link>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}