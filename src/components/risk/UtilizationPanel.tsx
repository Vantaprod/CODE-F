'use client';

import { useEffect, useState } from 'react';
import { Panel } from '@/components/ui/primitives';
import { cn, fmtPrice } from '@/lib/format';

type Utilization = {
  deployedUsd: number;
  riskAtStopUsd: number;
  equity: number;
  deployedPct: number;
  riskAtStopPct: number;
  drawdownPct: number;
  positionCount: number;
  activeDeployments: number;
};

export function UtilizationPanel() {
  const [data, setData] = useState<Utilization | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const r = await fetch('/api/risk/overview', { cache: 'no-store' });
        const b = await r.json();
        if (b.ok && b.data?.utilization) setData(b.data.utilization as Utilization);
        else setError(b.error || 'failed');
      } catch (e) { setError(String(e)); }
    };
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  const bar = (pct: number, color: string) => (
    <div className="relative h-2 overflow-hidden border border-line bg-bg2">
      <div className={cn('absolute inset-y-0 left-0', color)} style={{ width: Math.min(100, Math.max(0, pct)).toFixed(1) + '%' }} />
    </div>
  );

  if (error) return <Panel density="tight" title="Capital + Risk Utilization"><div className="text-neg text-2xs">{error}</div></Panel>;
  if (!data) return <Panel density="tight" title="Capital + Risk Utilization"><div className="text-t2 text-xs">Loading...</div></Panel>;

  return (
    <Panel density="tight" title="Capital + Risk Utilization">
      <div className="space-y-2 text-xs">
        <div>
          <div className="flex items-center justify-between">
            <span className="cf-label">Deployed</span>
            <span className="cf-num text-t0">{fmtPrice(data.deployedUsd)} ({data.deployedPct.toFixed(1)}%)</span>
          </div>
          {bar(data.deployedPct, 'bg-accent')}
        </div>
        <div>
          <div className="flex items-center justify-between">
            <span className="cf-label">Risk at stop</span>
            <span className="cf-num text-neg">{fmtPrice(data.riskAtStopUsd)} ({data.riskAtStopPct.toFixed(1)}%)</span>
          </div>
          {bar(data.riskAtStopPct, 'bg-neg')}
        </div>
        <div>
          <div className="flex items-center justify-between">
            <span className="cf-label">Drawdown</span>
            <span className={cn('cf-num', data.drawdownPct > 0 ? 'text-warn' : 'text-t2')}>{data.drawdownPct.toFixed(1)}%</span>
          </div>
          {bar(data.drawdownPct, 'bg-warn')}
        </div>
        <div className="flex items-center justify-between border-t border-line pt-2 text-2xs">
          <span className="cf-label">Equity</span>
          <span className="cf-num text-t1">{fmtPrice(data.equity)}</span>
        </div>
        <div className="flex items-center justify-between text-2xs">
          <span className="cf-label">Positions</span>
          <span className="cf-num text-t1">{data.positionCount}</span>
        </div>
        <div className="flex items-center justify-between text-2xs">
          <span className="cf-label">Active strategies</span>
          <span className="cf-num text-t1">{data.activeDeployments}</span>
        </div>
      </div>
    </Panel>
  );
}