export type Utilization = {
  deployedUsd: number;
  riskAtStopUsd: number;
  equity: number;
  deployedPct: number;
  riskAtStopPct: number;
  drawdownPct: number;
  positionCount: number;
  activeDeployments: number;
};

export type Reconciliation = {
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

export type ComputeInput = {
  account: any;
  positions: any[];
  quotes: Record<string, { last: number; asOf?: string } | undefined>;
  deployments: any[];
  now?: number;
  staleMs?: number;
};

export function computeUtilization(input: ComputeInput): { utilization: Utilization; reconciliation: Reconciliation } {
  const { account, positions, quotes, deployments } = input;
  const now = input.now ?? Date.now();
  const staleMs = input.staleMs ?? 30000;

  const cash = Number(account?.cash ?? 0);
  const initialBalance = Number(account?.initial_balance ?? 0);
  const realizedPnl = Number(account?.realized_pnl ?? 0);
  const peakEquity = Number(account?.peak_equity ?? 0);

  let positionsValue = 0;
  let unrealizedPnl = 0;
  const staleMarks: { symbol: string; ageMs: number }[] = [];

  for (const p of positions) {
    const q = quotes[p.symbol];
    const mark = q?.last != null ? Number(q.last) : Number(p.avg_price ?? 0);
    const qty = Number(p.qty ?? 0);
    const avg = Number(p.avg_price ?? 0);
    positionsValue += qty * mark;
    unrealizedPnl += (mark - avg) * qty;
    if (q?.asOf) {
      const ageMs = now - new Date(q.asOf).getTime();
      if (ageMs > staleMs) staleMarks.push({ symbol: p.symbol, ageMs });
    }
  }

  const computedEquity = cash + positionsValue;
  const accountingEquity = initialBalance + realizedPnl + unrealizedPnl;
  const delta = computedEquity - accountingEquity;
  const ok = Math.abs(delta) <= Math.max(0.01, Math.abs(accountingEquity) * 0.001);

  const active = (deployments ?? []).filter((d: any) => d.status === 'active');
  const deployedUsd = active.reduce((a: number, d: any) => a + Number(d.size_usd ?? 0), 0);
  const riskAtStopUsd = active.reduce(
    (a: number, d: any) => a + Number(d.size_usd ?? 0) * (Number(d.stop_loss_pct ?? 0) / 100),
    0,
  );

  const equityForPct = computedEquity > 0 ? computedEquity : 1;
  const deployedPct = (deployedUsd / equityForPct) * 100;
  const riskAtStopPct = (riskAtStopUsd / equityForPct) * 100;
  const drawdownPct = peakEquity > 0 ? Math.max(0, (peakEquity - computedEquity) / peakEquity) * 100 : 0;

  return {
    utilization: {
      deployedUsd,
      riskAtStopUsd,
      equity: computedEquity,
      deployedPct,
      riskAtStopPct,
      drawdownPct,
      positionCount: positions.length,
      activeDeployments: active.length,
    },
    reconciliation: {
      cash,
      positionsValue,
      computedEquity,
      unrealizedPnl,
      realizedPnl,
      initialBalance,
      accountingEquity,
      delta,
      ok,
      staleMarks,
    },
  };
}