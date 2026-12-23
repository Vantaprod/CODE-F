import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getCandles } from '@/lib/adapters/registry';
import { runBacktest, walkForwardSplit, type StrategyType, type BacktestParams, type BacktestMetrics } from '@/lib/backtest';

export const dynamic = 'force-dynamic';

type Body = {
  symbol?: string;
  tf?: string;
  strategyType?: StrategyType;
  params?: BacktestParams;
  feeBps?: number;
  slippageBps?: number;
  initialCapital?: number;
  limit?: number;
  runOptimization?: boolean;
};

function paramGrid(type: StrategyType): Array<Partial<BacktestParams>> {
  if (type === 'sma_cross' || type === 'ema_cross') {
    const out: Array<Partial<BacktestParams>> = [];
    for (const fast of [5, 10, 15, 20]) {
      for (const slow of [30, 50, 80]) {
        if (fast < slow) out.push({ fastPeriod: fast, slowPeriod: slow });
      }
    }
    return out;
  }
  if (type === 'rsi_reversion') {
    const out: Array<Partial<BacktestParams>> = [];
    for (const p of [7, 14, 21]) {
      for (const os of [20, 30, 35]) {
        for (const ob of [65, 70, 80]) out.push({ rsiPeriod: p, rsiOversold: os, rsiOverbought: ob });
      }
    }
    return out;
  }
  if (type === 'bollinger_breakout') {
    const out: Array<Partial<BacktestParams>> = [];
    for (const p of [15, 20, 30]) {
      for (const mult of [1.5, 2, 2.5]) out.push({ bbPeriod: p, bbMult: mult });
    }
    return out;
  }
  if (type === 'momentum_roc') {
    return [5, 10, 14, 20].map((p) => ({ rocPeriod: p }));
  }
  if (type === 'donchian_breakout') {
    return [10, 20, 30, 50].map((p) => ({ slowPeriod: p }));
  }
  return [{}];
}

function evalGates(m: BacktestMetrics, oosNetReturnPct: number | null) {
  const gates = [
    { id: 'min_trades', label: 'At least 15 trades', pass: m.totalTrades >= 15, detail: m.totalTrades + ' trades' },
    { id: 'net_positive', label: 'Positive net return', pass: m.netReturnPct > 0, detail: m.netReturnPct.toFixed(2) + '%' },
    { id: 'max_dd', label: 'Max drawdown below 20%', pass: m.maxDrawdownPct < 20, detail: m.maxDrawdownPct.toFixed(2) + '%' },
    { id: 'sharpe', label: 'Sharpe above 0.5', pass: m.sharpeRatio > 0.5, detail: m.sharpeRatio.toFixed(2) },
    { id: 'profit_factor', label: 'Profit factor above 1.2', pass: m.profitFactor > 1.2, detail: m.profitFactor.toFixed(2) },
    { id: 'oos_positive', label: 'Out-of-sample non-negative', pass: oosNetReturnPct == null ? false : oosNetReturnPct >= 0, detail: oosNetReturnPct == null ? 'n/a' : oosNetReturnPct.toFixed(2) + '%' },
  ];
  const allPass = gates.every((g) => g.pass);
  return { gates, allPass, eligibleForPaper: allPass };
}

export async function POST(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const body = (await req.json()) as Body;
    const symbol = (body.symbol ?? 'BTCUSD').toUpperCase();
    const tf = body.tf ?? '1h';
    const strategyType = body.strategyType ?? 'sma_cross';
    const params = body.params ?? {};
    const feeBps = body.feeBps ?? 5;
    const slippageBps = body.slippageBps ?? 2;
    const initialCapital = body.initialCapital ?? 100000;
    const limit = Math.min(Math.max(body.limit ?? 800, 120), 1000);
    const runOptimization = body.runOptimization ?? false;

    const candlesRes = await getCandles(symbol, tf, limit);
    if (!candlesRes.ok || !candlesRes.data || candlesRes.data.length < 80) {
      return NextResponse.json(
        { ok: false, error: candlesRes.ok ? 'Insufficient candle history (' + (candlesRes.data?.length ?? 0) + ' bars)' : candlesRes.error },
        { status: 400 },
      );
    }
    const candles = candlesRes.data;

    const { inSample, outOfSample } = walkForwardSplit(candles, 0.7);

    const isResult = runBacktest({ candles: inSample, strategyType, params, feeBps, slippageBps, initialCapital });
    const oosResult = outOfSample.length >= 30
      ? runBacktest({ candles: outOfSample, strategyType, params, feeBps, slippageBps, initialCapital })
      : null;

    const fullResult = runBacktest({ candles, strategyType, params, feeBps, slippageBps, initialCapital });

    let optimization: {
      tested: Array<{ params: BacktestParams; isNetReturnPct: number; isSharpe: number; isMaxDdPct: number }>;
      bestParams: BacktestParams | null;
      bestIsMetrics: BacktestMetrics | null;
      bestOosMetrics: BacktestMetrics | null;
    } | null = null;

    if (runOptimization) {
      const grid = paramGrid(strategyType);
      const tested: Array<{ params: BacktestParams; isNetReturnPct: number; isSharpe: number; isMaxDdPct: number }> = [];
      let bestScore = -Infinity;
      let bestParams: BacktestParams | null = null;
      let bestIsMetrics: BacktestMetrics | null = null;

      for (const g of grid) {
        const merged: BacktestParams = { ...params, ...g };
        const res = runBacktest({ candles: inSample, strategyType, params: merged, feeBps, slippageBps, initialCapital });
        const score = res.metrics.sharpeRatio > 0 ? res.metrics.sharpeRatio : res.metrics.netReturnPct / 100;
        tested.push({
          params: merged,
          isNetReturnPct: Number(res.metrics.netReturnPct.toFixed(2)),
          isSharpe: Number(res.metrics.sharpeRatio.toFixed(2)),
          isMaxDdPct: Number(res.metrics.maxDrawdownPct.toFixed(2)),
        });
        if (score > bestScore) {
          bestScore = score;
          bestParams = merged;
          bestIsMetrics = res.metrics;
        }
      }

      let bestOosMetrics: BacktestMetrics | null = null;
      if (bestParams && outOfSample.length >= 30) {
        bestOosMetrics = runBacktest({
          candles: outOfSample,
          strategyType,
          params: bestParams,
          feeBps,
          slippageBps,
          initialCapital,
        }).metrics;
      }
      tested.sort((a, b) => b.isSharpe - a.isSharpe);
      optimization = {
        tested: tested.slice(0, 12),
        bestParams,
        bestIsMetrics,
        bestOosMetrics,
      };
    }

    const promotion = evalGates(fullResult.metrics, oosResult ? oosResult.metrics.netReturnPct : null);

    const downsampledEquity = fullResult.equityCurve.filter((_, i) => i % Math.max(1, Math.floor(fullResult.equityCurve.length / 300)) === 0);

    return NextResponse.json({
      ok: true,
      data: {
        symbol,
        tf,
        bars: candles.length,
        strategyType,
        params,
        feeBps,
        slippageBps,
        full: {
          metrics: fullResult.metrics,
          equityCurve: downsampledEquity,
          trades: fullResult.trades.slice(-40).reverse(),
        },
        inSample: { bars: inSample.length, metrics: isResult.metrics },
        outOfSample: oosResult ? { bars: outOfSample.length, metrics: oosResult.metrics } : null,
        optimization,
        promotion,
      },
      provenance: {
        kind: candlesRes.provenance.kind,
        source: candlesRes.provenance.source,
        note: 'Backtest computed on real historical candles from live adapters with fees and slippage applied.',
      },
      asOf: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}