'use client';

import { useMemo, useState } from 'react';
import { Panel, Badge, SectionHeader, EmptyState, Stat } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { cn, fmtPrice, fmtTime } from '@/lib/format';
import { INSTRUMENT_BY_SYMBOL } from '@/lib/instruments';

type OrderRow = {
  id: string;
  account_id: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
  qty: number;
  limit_price: number | null;
  trigger_price?: number | null;
  original_type?: string | null;
  status: string;
  status_reason: string | null;
  risk_decision_json: string | null;
  submitted_at: string;
  updated_at: string;
};

type ExecutionRow = {
  id: string;
  order_id: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  qty: number;
  price: number;
  fee: number;
  venue: string;
  executed_at: string;
};

type OrdersResponse = { orders: OrderRow[]; executions: ExecutionRow[] };

type AccountData = {
  account: { id: string; name: string; cash: number; realized_pnl: number };
  positions: Array<{ symbol: string; qty: number; avg_price: number }>;
};

function statusTone(s: string): 'pos' | 'neg' | 'warn' | 'accent' | 'muted' {
  if (s === 'FILLED') return 'pos';
  if (s === 'RISK_REJECTED' || s === 'REJECTED') return 'neg';
  if (s === 'OPEN') return 'accent';
  if (s === 'RISK_APPROVED') return 'warn';
  return 'muted';
}

function parseRiskCode(json: string | null): string | null {
  if (!json) return null;
  try {
    const obj = JSON.parse(json);
    return typeof obj?.code === 'string' ? obj.code : null;
  } catch {
    return null;
  }
}

function percentile(arr: number[], p: number): number {
  if (arr.length === 0) return 0;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

export default function ExecutionPage() {
  const [bust, setBust] = useState(0);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelMsg, setCancelMsg] = useState<string | null>(null);

  const orders = useLive<OrdersResponse>('/api/orders?b=' + bust, 4000);
  const account = useLive<AccountData>('/api/account', 6000);

  const data = orders.data;
  const orderList = data?.orders ?? [];
  const execList = data?.executions ?? [];

  const orderById = useMemo(() => {
    const m = new Map<string, OrderRow>();
    for (const o of orderList) m.set(o.id, o);
    return m;
  }, [orderList]);

  const counts = useMemo(() => {
    const c = { total: orderList.length, filled: 0, open: 0, rejected: 0, riskRejected: 0, pending: 0 };
    for (const o of orderList) {
      if (o.status === 'FILLED') c.filled++;
      else if (o.status === 'OPEN') c.open++;
      else if (o.status === 'RISK_REJECTED') { c.riskRejected++; c.rejected++; }
      else if (o.status === 'REJECTED') c.rejected++;
      else if (o.status === 'PENDING' || o.status === 'RISK_APPROVED') c.pending++;
    }
    return c;
  }, [orderList]);

  const latencies = useMemo(() => {
    const out: number[] = [];
    for (const e of execList) {
      const o = orderById.get(e.order_id);
      if (!o) continue;
      const ms = new Date(e.executed_at).getTime() - new Date(o.submitted_at).getTime();
      if (Number.isFinite(ms) && ms >= 0) out.push(ms);
    }
    return out;
  }, [execList, orderById]);

  const rejectionReasons = useMemo(() => {
    const map = new Map<string, number>();
    for (const o of orderList) {
      if (o.status !== 'RISK_REJECTED' && o.status !== 'REJECTED') continue;
      const code = parseRiskCode(o.risk_decision_json) ?? (o.status_reason ?? 'UNKNOWN').slice(0, 60);
      map.set(code, (map.get(code) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [orderList]);

  const reconciliation = useMemo(() => {
    const execAgg = new Map<string, number>();
    for (const e of execList) {
      const sign = e.side === 'BUY' ? 1 : -1;
      execAgg.set(e.symbol, (execAgg.get(e.symbol) ?? 0) + sign * e.qty);
    }
    const posAgg = new Map<string, number>();
    for (const p of account.data?.positions ?? []) posAgg.set(p.symbol, p.qty);
    const symbols = new Set<string>([...execAgg.keys(), ...posAgg.keys()]);
    return Array.from(symbols).map((symbol) => {
      const execQty = execAgg.get(symbol) ?? 0;
      const posQty = posAgg.get(symbol) ?? 0;
      const delta = Math.abs(execQty - posQty);
      return { symbol, execQty, posQty, matched: delta < 1e-9 };
    });
  }, [execList, account.data]);

  const handleCancel = async (orderId: string) => {
    setCancellingId(orderId);
    setCancelMsg(null);
    try {
      const res = await fetch('/api/orders/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      const body = await res.json();
      if (body.ok) {
        setCancelMsg('Order ' + orderId + ' cancelled.');
        setBust((b) => b + 1);
      } else {
        setCancelMsg('Cancel failed: ' + (body.error ?? 'unknown'));
      }
    } catch (e) {
      setCancelMsg('Cancel failed: ' + String(e));
    } finally {
      setCancellingId(null);
    }
  };

  const p50 = percentile(latencies, 50);
  const p95 = percentile(latencies, 95);

  return (
    <div className="space-y-3">
      <SectionHeader
        title="Execution"
        description="Order lifecycle, fills, rejections and reconciliation from the paper trading engine. Live broker is not connected   every fill here is PAPER venue."
        right={<Badge tone="accent">PAPER ENGINE ACTIVE</Badge>}
      />

      <div className="border border-accent/40 bg-accent/5 px-3 py-2 text-xs text-accent">
        <div className="font-semibold">PAPER EXECUTION   NO LIVE BROKER</div>
        <div className="mt-0.5 text-t1">
          Orders submitted from the Trading Terminal in PAPER TRADING mode route through the fail-closed risk engine to the paper broker.
          Fills are recorded in SQLite against the paper account. No external exchange or broker receives an order.
          OPEN limit and stop orders can be cancelled individually from the table below. The emergency kill switch is on the Risk page.
        </div>
      </div>

      <Panel title="Order lifecycle summary" subtitle="Counts from the persisted order log" density="tight">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
          <Stat label="Total orders" value={String(counts.total)} />
          <Stat label="Filled" value={String(counts.filled)} tone="pos" />
          <Stat label="Open" value={String(counts.open)} tone="accent" />
          <Stat label="Rejected" value={String(counts.rejected)} tone="neg" hint={counts.riskRejected + ' by risk engine'} />
          <Stat label="In-flight" value={String(counts.pending)} />
          <Stat label="Latency p50 / p95" value={latencies.length > 0 ? Math.round(p50) + ' / ' + Math.round(p95) + ' ms' : '-'} hint="ack-to-fill" />
        </div>
      </Panel>

      <Panel
        title="Orders"
        subtitle={orderList.length === 0 ? 'No orders yet' : `${orderList.length} order(s)   newest first`}
        density="tight"
      >
        {cancelMsg ? (
          <div className="mb-2 border border-line bg-bg1 px-2 py-1 text-2xs text-t1">{cancelMsg}</div>
        ) : null}

        {orderList.length === 0 ? (
          <EmptyState
            title="No orders"
            message="Submit a paper order from the Trading Terminal in PAPER TRADING mode. Every order, its risk decision and its outcome will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Time</th>
                  <th className="cf-label px-2 py-1.5 text-left">Order</th>
                  <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                  <th className="cf-label px-2 py-1.5 text-left">Side</th>
                  <th className="cf-label px-2 py-1.5 text-left">Type</th>
                  <th className="cf-label px-2 py-1.5 text-right">Qty</th>
                  <th className="cf-label px-2 py-1.5 text-right">Limit</th>
                  <th className="cf-label px-2 py-1.5 text-left">Status</th>
                  <th className="cf-label px-2 py-1.5 text-left">Reason</th>
                  <th className="cf-label px-2 py-1.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {orderList.map((o) => {
                  const digits = INSTRUMENT_BY_SYMBOL[o.symbol]?.digits ?? 2;
                  return (
                    <tr key={o.id} className="border-b border-line/60">
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(o.submitted_at)}</td>
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{o.id}</td>
                      <td className="px-2 py-1 font-semibold text-t0">{o.symbol}</td>
                      <td className="px-2 py-1">
                        <Badge tone={o.side === 'BUY' ? 'pos' : 'neg'}>{o.side}</Badge>
                      </td>
                      <td className="px-2 py-1 text-2xs text-t1">{o.type}{o.original_type && o.original_type !== o.type ? ' (was ' + o.original_type + ')' : ''}{o.trigger_price != null ? ' @ ' + fmtPrice(o.trigger_price, digits) : ''}</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">{o.qty}</td>
                      <td className="px-2 py-1 cf-num text-right text-t1">
                        {o.limit_price != null ? fmtPrice(o.limit_price, digits) : '-'}
                      </td>
                      <td className="px-2 py-1">
                        <Badge tone={statusTone(o.status)}>{o.status}</Badge>
                      </td>
                      <td className="px-2 py-1 text-2xs text-t2 max-w-[280px] truncate" title={o.status_reason ?? ''}>
                        {o.status_reason ?? ''}
                      </td>
                      <td className="px-2 py-1 text-right">
                        {o.status === 'OPEN' ? (
                          <button
                            type="button"
                            disabled={cancellingId === o.id}
                            onClick={() => handleCancel(o.id)}
                            className="cf-focus border border-warn/60 bg-warn/10 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wider text-warn hover:bg-warn/20 disabled:opacity-50"
                          >
                            {cancellingId === o.id ? '...' : 'CANCEL'}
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

      <Panel
        title="Executions"
        subtitle={execList.length === 0 ? 'No fills yet' : `${execList.length} fill(s) - PAPER venue`}
        density="tight"
      >
        {execList.length === 0 ? (
          <EmptyState
            title="No executions"
            message="Fill records appear here once a paper order crosses the limit or is submitted as MARKET."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Time</th>
                  <th className="cf-label px-2 py-1.5 text-left">Exec</th>
                  <th className="cf-label px-2 py-1.5 text-left">Order</th>
                  <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                  <th className="cf-label px-2 py-1.5 text-left">Side</th>
                  <th className="cf-label px-2 py-1.5 text-right">Qty</th>
                  <th className="cf-label px-2 py-1.5 text-right">Price</th>
                  <th className="cf-label px-2 py-1.5 text-right">Fee</th>
                  <th className="cf-label px-2 py-1.5 text-left">Venue</th>
                </tr>
              </thead>
              <tbody>
                {execList.map((e) => {
                  const digits = INSTRUMENT_BY_SYMBOL[e.symbol]?.digits ?? 2;
                  return (
                    <tr key={e.id} className="border-b border-line/60">
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{fmtTime(e.executed_at)}</td>
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{e.id}</td>
                      <td className="px-2 py-1 cf-num text-2xs text-t2">{e.order_id}</td>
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
        <Panel title="Rejections" subtitle="Grouped by risk-engine code or broker reason" density="tight">
          {rejectionReasons.length === 0 ? (
            <div className="text-xs text-t2">No rejections yet.</div>
          ) : (
            <ul className="space-y-1">
              {rejectionReasons.map(([code, count]) => (
                <li key={code} className="flex items-center justify-between gap-2 border border-line bg-bg1 px-2 py-1 text-xs">
                  <span className="cf-num text-warn">{code}</span>
                  <span className="cf-num text-t0">{count}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Reconciliation" subtitle="Execution ledger vs positions table (must match exactly)" density="tight">
          {reconciliation.length === 0 ? (
            <div className="text-xs text-t2">No activity to reconcile.</div>
          ) : (
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-line">
                  <th className="cf-label px-2 py-1.5 text-left">Symbol</th>
                  <th className="cf-label px-2 py-1.5 text-right">  Total Exec Qty</th>
                  <th className="cf-label px-2 py-1.5 text-right">Position Qty</th>
                  <th className="cf-label px-2 py-1.5 text-left">Status</th>
                </tr>
              </thead>
              <tbody>
                {reconciliation.map((r) => (
                  <tr key={r.symbol} className="border-b border-line/60">
                    <td className="px-2 py-1 font-semibold text-t0">{r.symbol}</td>
                    <td className="px-2 py-1 cf-num text-right text-t1">{r.execQty}</td>
                    <td className="px-2 py-1 cf-num text-right text-t1">{r.posQty}</td>
                    <td className="px-2 py-1">
                      <Badge tone={r.matched ? 'pos' : 'neg'}>{r.matched ? 'OK' : 'MISMATCH'}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-2 text-2xs text-t2">
            The paper broker updates the executions table and the positions table in one SQLite transaction. MISMATCH would indicate DB corruption.
          </p>
        </Panel>
      </div>
    </div>
  );
}