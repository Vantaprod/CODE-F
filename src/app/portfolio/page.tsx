'use client';

import { useMemo } from 'react';
import { Panel, Badge, SectionHeader, EmptyState, Stat, ProvenanceBadge } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { cn, fmtPrice, fmtPct, fmtTime } from '@/lib/format';
import { ReconciliationPanel } from '@/components/portfolio/ReconciliationPanel';
import { INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';

type AccountData = {
  account: {
    id: string;
    name: string;
    currency: string;
    initial_balance: number;
    cash: number;
    peak_equity: number;
    realized_pnl: number;
    created_at: string;
    updated_at: string;
  };
  positions: Array<{ symbol: string; qty: number; avg_price: number; opened_at: string; updated_at: string }>;
};

type QuoteResult = { symbol: string; ok: boolean; data?: { last: number; changePct: number }; provenance?: { kind: string; source: string } };
type QuotesResponse = { results: QuoteResult[] };

type ExecutionRow = {
  id: string;
  order_id: string;
  symbol: string;
  side: string;
  qty: number;
  price: number;
  fee: number;
  venue: string;
  executed_at: string;
};
type OrdersResponse = { orders: unknown[]; executions: ExecutionRow[] };

export default function PortfolioPage() {
  const account = useLive<AccountData>('/api/account', 5000);
  const orders = useLive<OrdersResponse>('/api/orders', 5000);

  const positionSymbols = useMemo(
    () => (account.data?.positions ?? []).map((p) => p.symbol),
    [account.data],
  );

  const quotes = useLive<QuotesResponse>(
    positionSymbols.length > 0 ? `/api/quotes?symbols=${positionSymbols.join(',')}` : '/api/quotes?symbols=',
    5000,
  );

  const priceBySymbol = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of quotes.data?.results ?? []) {
      if (r.ok && r.data) m.set(r.symbol, r.data.last);
    }
    return m;
  }, [quotes.data]);

  const analysis = useMemo(() => {
    const positions = (account.data?.positions ?? []).map((p) => {
      const mark = priceBySymbol.get(p.symbol) ?? p.avg_price;
      const marketValue = p.qty * mark;
      const costBasis = p.qty * p.avg_price;
      const unrealised = marketValue - costBasis;
      const unrealisedPct = costBasis > 0 ? (unrealised / costBasis) * 100 : 0;
      const hasLiveMark = priceBySymbol.has(p.symbol);
      return { ...p, mark, marketValue, costBasis, unrealised, unrealisedPct, hasLiveMark };
    });
    const totalMv = positions.reduce((s, p) => s + p.marketValue, 0);
    const totalCost = positions.reduce((s, p) => s + p.costBasis, 0);
    const totalUnreal = totalMv - totalCost;
    const cash = account.data?.account.cash ?? 0;
    const equity = cash + totalMv;
    const peak = account.data?.account.peak_equity ?? equity;
    const drawdownFromPeak = peak > 0 ? Math.max(0, peak - equity) / peak * 100 : 0;
    const realised = account.data?.account.realized_pnl ?? 0;
    const initialBalance = account.data?.account.initial_balance ?? 0;
    const totalReturn = equity - initialBalance;
    const totalReturnPct = initialBalance > 0 ? (totalReturn / initialBalance) * 100 : 0;
    return { positions, totalMv, totalCost, totalUnreal, cash, equity, peak, drawdownFromPeak, realised, initialBalance, totalReturn, totalReturnPct };
  }, [account.data, priceBySymbol]);

  const executions = orders.data?.executions ?? [];

  return (
    <div className="space-y-3">
      <ReconciliationPanel />
      
      <SectionHeader
        title="Portfolio"
        description="Paper trading account from the CODE-F backend. Balances, positions, P&L and allocation are computed from the persisted SQLite ledger with live quotes for mark-to-market. No live broker account is bound."
        right={<Badge tone="accent">PAPER ACCOUNT</Badge>}
      />

      {account.loading && !account.data ? (
        <Panel title="Account" density="tight">
          <div className="py-8 text-center text-xs text-t2">Loading paper account...</div>
        </Panel>
      ) : account.error || !account.data ? (
        <Panel title="Account" density="tight">
          <EmptyState title="Account unavailable" message={account.error ?? 'No response from /api/account'} />
        </Panel>
      ) : (
        <>
          <Panel title="Account summary" subtitle={account.data.account.name + ' · ' + account.data.account.id} density="tight">
            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              <Stat label="Equity" value={fmtPrice(analysis.equity, 2)} unit={account.data.account.currency} hint="cash + mark-to-market" />
              <Stat label="Cash" value={fmtPrice(analysis.cash, 2)} unit={account.data.account.currency} />
              <Stat label="Initial balance" value={fmtPrice(analysis.initialBalance, 2)} unit={account.data.account.currency} />
              <Stat label="Total return" value={fmtPct(analysis.totalReturnPct)} tone={analysis.totalReturnPct >= 0 ? 'pos' : 'neg'} hint={fmtPrice(analysis.totalReturn, 2)} />
              <Stat label="Realised P&L" value={fmtPrice(analysis.realised, 2)} tone={analysis.realised >= 0 ? 'pos' : 'neg'} />
              <Stat label="Unrealised P&L" value={fmtPrice(analysis.totalUnreal, 2)} tone={analysis.totalUnreal >= 0 ? 'pos' : 'neg'} hint="marked live" />
              <Stat label="Peak equity" value={fmtPrice(analysis.peak, 2)} />
              <Stat label="Drawdown from peak" value={fmtPct(-analysis.drawdownFromPeak)} tone={analysis.drawdownFromPeak > 0.01 ? 'neg' : 'muted'} hint={analysis.drawdownFromPeak.toFixed(2) + '%'} />
            </div>
          </Panel>

          <Panel
            title="Positions"
            subtitle={analysis.positions.length === 0 ? 'No open positions' : `${analysis.positions.length} position(s) · marked with live quotes`}
            density="tight"
          >
            {analysis.positions.length === 0 ? (
              <EmptyState
                title="No open positions"
                message="Submit a paper order from the Trading Terminal in PAPER TRADING mode to open a position. It will appear here with live mark-to-market P&L."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                      <th className="cf-label px-2 py-1.5 text-right">Qty</th>
                      <th className="cf-label px-2 py-1.5 text-right">Avg Price</th>
                      <th className="cf-label px-2 py-1.5 text-right">Mark</th>
                      <th className="cf-label px-2 py-1.5 text-right">Cost Basis</th>
                      <th className="cf-label px-2 py-1.5 text-right">Market Value</th>
                      <th className="cf-label px-2 py-1.5 text-right">Unrealised P&L</th>
                      <th className="cf-label px-2 py-1.5 text-right">Unrealised %</th>
                      <th className="cf-label px-2 py-1.5 text-right">Weight</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.positions.map((p) => {
                      const digits = INSTRUMENT_BY_SYMBOL[p.symbol]?.digits ?? 2;
                      const weight = analysis.totalMv > 0 ? (p.marketValue / analysis.totalMv) * 100 : 0;
                      return (
                        <tr key={p.symbol} className="border-b border-line/60">
                          <td className="px-2 py-1 font-semibold text-t0">{p.symbol}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{p.qty}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(p.avg_price, digits)}</td>
                          <td className="px-2 py-1 cf-num text-right text-t0">
                            {fmtPrice(p.mark, digits)}
                            {!p.hasLiveMark ? <span className="ml-1 text-2xs text-warn">stale</span> : null}
                          </td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(p.costBasis, 2)}</td>
                          <td className="px-2 py-1 cf-num text-right text-t0">{fmtPrice(p.marketValue, 2)}</td>
                          <td className={cn('px-2 py-1 cf-num text-right', p.unrealised >= 0 ? 'text-pos' : 'text-neg')}>
                            {fmtPrice(p.unrealised, 2)}
                          </td>
                          <td className={cn('px-2 py-1 cf-num text-right', p.unrealisedPct >= 0 ? 'text-pos' : 'text-neg')}>
                            {fmtPct(p.unrealisedPct)}
                          </td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{weight.toFixed(1)}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {quotes.provenance ? (
              <div className="mt-2">
                <ProvenanceBadge p={quotes.provenance} showSource />
              </div>
            ) : null}
          </Panel>

          <Panel title="Allocation" subtitle="By position weight in portfolio market value" density="tight">
            {analysis.positions.length === 0 ? (
              <div className="text-xs text-t2">No allocation to display.</div>
            ) : (
              <div className="space-y-1.5">
                {analysis.positions.map((p) => {
                  const weight = analysis.totalMv > 0 ? (p.marketValue / analysis.totalMv) * 100 : 0;
                  return (
                    <div key={p.symbol} className="flex items-center gap-2">
                      <span className="cf-num w-20 shrink-0 text-2xs text-t1">{p.symbol}</span>
                      <div className="relative h-3 flex-1 border border-line bg-bg1">
                        <div
                          className="absolute inset-y-0 left-0 bg-accent/60"
                          style={{ width: weight.toFixed(1) + '%' }}
                        />
                      </div>
                      <span className="cf-num w-12 shrink-0 text-right text-2xs text-t0">{weight.toFixed(1)}%</span>
                    </div>
                  );
                })}
              </div>
            )}
          </Panel>

          <Panel
            title="Execution ledger"
            subtitle={executions.length === 0 ? 'No executions yet' : `${executions.length} execution(s) · newest first`}
            density="tight"
          >
            {executions.length === 0 ? (
              <EmptyState title="No ledger entries" message="Executions will appear here once paper orders fill." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line">
                      <th className="cf-label px-2 py-1.5 text-left">Time</th>
                      <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                      <th className="cf-label px-2 py-1.5 text-left">Side</th>
                      <th className="cf-label px-2 py-1.5 text-right">Qty</th>
                      <th className="cf-label px-2 py-1.5 text-right">Price</th>
                      <th className="cf-label px-2 py-1.5 text-right">Fee</th>
                      <th className="cf-label px-2 py-1.5 text-left">Venue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {executions.map((e) => {
                      const digits = INSTRUMENT_BY_SYMBOL[e.symbol]?.digits ?? 2;
                      return (
                        <tr key={e.id} className="border-b border-line/60">
                          <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(e.executed_at)}</td>
                          <td className="px-2 py-1 font-semibold text-t0">{e.symbol}</td>
                          <td className="px-2 py-1"><Badge tone={e.side === 'BUY' ? 'pos' : 'neg'}>{e.side}</Badge></td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{e.qty}</td>
                          <td className="px-2 py-1 cf-num text-right text-t0">{fmtPrice(e.price, digits)}</td>
                          <td className="px-2 py-1 cf-num text-right text-t1">{fmtPrice(e.fee, 2)}</td>
                          <td className="px-2 py-1 text-2xs text-t2">{e.venue}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <div className="grid gap-3 lg:grid-cols-2">
            <Panel title="Deposits and withdrawals" subtitle="No ledger entries" density="tight">
              <EmptyState title="No cash movements" message="Deposits and withdrawals are not yet supported. The paper account starts at $100,000 and is only modified by paper trades." />
            </Panel>
            <Panel title="Multiple accounts / venues" subtitle="Only paper-1 bound" density="tight">
              <div className="space-y-1 text-xs text-t1">
                <div>· <span className="cf-num text-t0">paper-1</span> — Paper Trading Account (active)</div>
                <div className="text-2xs text-t2">Additional accounts and venues will be provisioned in a later phase. Cross-venue allocation will require a positions-by-account view.</div>
              </div>
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}