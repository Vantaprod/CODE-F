import { NextRequest, NextResponse } from 'next/server';
import { requireRoleOrApiKey } from '@/server/auth';
import { logAudit } from '@/server/audit';
import { listDeployments, createDeployment } from '@/server/strategy-runner';
import { runBacktest } from '@/lib/backtest';
import type { StrategyType, BacktestParams } from '@/lib/backtest';
import { getCandles } from '@/lib/adapters/registry';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = requireRoleOrApiKey(req, ['viewer', 'trader', 'risk_officer', 'admin']);
  if (!auth.ok) return auth.error;
  const status = req.nextUrl.searchParams.get('status');
  const list = listDeployments(status ?? undefined);
  return NextResponse.json({ ok: true, data: { deployments: list } });
}

export async function POST(req: NextRequest) {
  const auth = requireRoleOrApiKey(req, ['trader', 'admin']);
  if (!auth.ok) return auth.error;
  try {
    const body = await req.json();
    const { libraryId, name, symbol, tf, strategyType, params, sizeUsd, stopLossPct, takeProfitPct, trailingStopPct, backtestStats } = body;
    if (!libraryId || !name || !symbol || !tf || !strategyType) {
      return NextResponse.json(
        { ok: false, error: 'libraryId, name, symbol, tf, strategyType required' },
        { status: 400 },
      );
    }
    const sym = String(symbol).toUpperCase();
    const existing = listDeployments().find(
      (d) => d.symbol.toUpperCase() === sym && d.status !== 'undeployed',
    );
    if (existing) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Symbol ' + sym + ' already has a ' + existing.status + ' deployment (' + existing.name + '). UNDEPLOY it first.',
        },
        { status: 409 },
      );
    }

        // Server-side backtest fallback: if the client did not provide stats,
    // compute them from recent candles so backtest_stats_json is populated.
    let computedBacktestStats: any = null;
    if (backtestStats && typeof backtestStats === 'object' && Object.keys(backtestStats as any).length > 0) {
      computedBacktestStats = { ...(backtestStats as any), backtestSource: 'client' };
    } else {
      try {
        const candleRes = await getCandles(sym, String(tf), 200);
        if (candleRes.ok && candleRes.data && candleRes.data.length >= 30) {
          const bt = runBacktest({
            strategyType: strategyType as StrategyType,
            params: (params ?? {}) as BacktestParams,
            candles: candleRes.data,
            feeBps: 5,
            slippageBps: 2,
            initialCapital: 10000,
          });
          computedBacktestStats = {
            backtestSource: 'server',
            computedAt: new Date().toISOString(),
            bars: candleRes.data.length,
            ...bt.metrics,
          };
        } else {
          computedBacktestStats = { backtestSource: 'server', error: 'insufficient candles' };
        }
      } catch (e) {
        console.error('[deploy] backtest fallback failed:', e);
        computedBacktestStats = { backtestSource: 'server', error: String(e) };
      }
    }

    const deployment = createDeployment({
      libraryId: String(libraryId),
      name: String(name),
      symbol: String(symbol).toUpperCase(),
      tf: String(tf),
      strategyType: strategyType as StrategyType,
      params: (params ?? {}) as BacktestParams,
      sizeUsd: typeof sizeUsd === 'number' ? sizeUsd : 1000,
      stopLossPct: typeof stopLossPct === 'number' ? stopLossPct : 0,
      takeProfitPct: typeof takeProfitPct === 'number' ? takeProfitPct : 0,
      trailingStopPct: typeof trailingStopPct === 'number' ? trailingStopPct : 0,
      backtestStats: computedBacktestStats,
    });
    logAudit({
      category: 'STRATEGY',
      actor: auth.actor,
      action: 'STRATEGY_DEPLOYED',
      target: deployment.id.slice(0, 8),
      detail: {
        name: deployment.name,
        symbol: deployment.symbol,
        tf: deployment.tf,
        strategyType: deployment.strategy_type,
        sizeUsd: deployment.size_usd,
        stopLossPct: deployment.stop_loss_pct,
        takeProfitPct: deployment.take_profit_pct,
        trailingStopPct: deployment.trailing_stop_pct,
        backtestStatsJson: deployment.backtest_stats_json,
      },
      outcome: 'OK',
    });
    return NextResponse.json({ ok: true, data: { deployment } });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}