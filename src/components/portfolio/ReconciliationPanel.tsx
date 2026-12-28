'use client';

import { useEffect, useState } from 'react';
import { Panel, Badge } from '@/components/ui/primitives';
import { cn, fmtPrice } from '@/lib/format';

type Reconciliation = {
  cash: number;
  positionsValue: number;
  computedEquity: number;
  unrealizedPnl: number;
  realizedPnl: number;
  initialBalance: number;
  accountingEquity: number;
  delta: number;
  ok: boolean;
  staleMarks: { symbol: string; ageMs: number }[];
};

export function ReconciliationPanel() {
  const [data, setData] = useState<Reconciliation | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const r = await fetch('/api/risk/overview', { cache: 'no-store' });
        const b = await r.json();
        if (b.ok && b.data?.reconciliation) setData(b.data.reconciliation as Reconciliation);
        else setError(b.error || 'failed');
      } catch (e) { setError(String(e)); }
    };
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  const row = (label: string, value: number, tone?: string) => (
    <div className="flex items-center justify-between text-2xs">
      <span className="cf-label">{label}</span>
      <span className={cn('cf-num', tone ?? 'text-t1')}>{fmtPrice(value)}</span>
    </div>
  );

  if (error) return <Panel density="tight" title="Reconciliation"><div className="text-neg text-2xs">{error}</div></Panel>;
  if (!data) return <Panel density="tight" title="Reconciliation"><div className="text-t2 text-xs">Loading...</div></Panel>;

  return (
    <Panel density="tight" title="Reconciliation">
      <div className="space-y-1">
        {row('Cash', data.cash)}
        {row('Positions (at mark)', data.positionsValue)}
        <div className="border-t border-line pt-1">
          {row('Computed equity', data.computedEquity, 'text-t0')}
        </div>
        <div className="pt-1">
          {row('Initial balance', data.initialBalance)}
          {row('Realized P&L', data.realizedPnl, data.realizedPnl >= 0 ? 'text-pos' : 'text-neg')}
          {row('Unrealized P&L', data.unrealizedPnl, data.unrealizedPnl >= 0 ? 'text-pos' : 'text-neg')}
          {row('Accounting equity', data.accountingEquity, 'text-t0')}
        </div>
        <div className="flex items-center justify-between border-t border-line pt-2 text-2xs">
          <span className="cf-label">Delta</span>
          <div className="flex items-center gap-2">
            <span className={cn('cf-num', Math.abs(data.delta) < 0.01 ? 'text-pos' : 'text-neg')}>{fmtPrice(data.delta)}</span>
            <Badge tone={data.ok ? 'pos' : 'neg'}>{data.ok ? 'OK' : 'MISMATCH'}</Badge>
          </div>
        </div>
        {data.staleMarks.length > 0 ? (
          <div className="mt-2 border border-warn/60 bg-warn/10 p-1 text-2xs text-warn">
            <div className="cf-label">Stale marks</div>
            <div>{data.staleMarks.map((s) => s.symbol).join(', ')}</div>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}