import type { Candle } from '@/lib/adapters/types';
import { sma, rsi, bollinger, macd } from '@/lib/quant';

export type StrategyType =
  | 'sma_cross'
  | 'ema_cross'
  | 'rsi_reversion'
  | 'bollinger_breakout'
  | 'macd_trend'
  | 'donchian_breakout'
  | 'momentum_roc';

export type BacktestParams = {
  fastPeriod?: number;
  slowPeriod?: number;
  rsiPeriod?: number;
  rsiOversold?: number;
  rsiOverbought?: number;
  bbPeriod?: number;
  bbMult?: number;
  rocPeriod?: number;
  stopLossPct?: number;
  takeProfitPct?: number;
  allowShort?: boolean;
};

export type BacktestRequest = {
  strategyType: StrategyType;
  params: BacktestParams;
  candles: Candle[];
  feeBps: number;
  slippageBps: number;
  initialCapital: number;
};

export type TradeRecord = {
  entryTime: number;
  exitTime: number;
  side: 'long' | 'short';
  entryPrice: number;
  exitPrice: number;
  qty: number;
  pnl: number;
  pnlPct: number;
  exitReason: string;
  feePaid: number;
};

export type EquityPoint = {
  t: number;
  equity: number;
  drawdown: number;
};

export type BacktestMetrics = {
  initialCapital: number;
  finalEquity: number;
  netReturnPct: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  profitFactor: number;
  winRatePct: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  avgTradePct: number;
  totalFees: number;
  totalSlippage: number;
  tradeFrequencyPer100Bars: number;
  exposurePct: number;
};

export type BacktestResult = {
  metrics: BacktestMetrics;
  equityCurve: EquityPoint[];
  trades: TradeRecord[];
};

function signalAt(
  type: StrategyType,
  params: BacktestParams,
  closes: number[],
  highs: number[],
  lows: number[],
  i: number,
): number {
  const fast = params.fastPeriod ?? 10;
  const slow = params.slowPeriod ?? 30;
  const allowShort = params.allowShort ?? true;

  if (type === 'sma_cross' || type === 'ema_cross') {
    const sFast = sma(closes, fast);
    const sSlow = sma(closes, slow);
    const f = sFast[i];
    const s = sSlow[i];
    if (f == null || s == null) return 0;
    if (f > s) return 1;
    if (f < s) return allowShort ? -1 : 0;
    return 0;
  }

  if (type === 'rsi_reversion') {
    const period = params.rsiPeriod ?? 14;
    const os = params.rsiOversold ?? 30;
    const ob = params.rsiOverbought ?? 70;
    const r = rsi(closes, period)[i];
    if (r == null) return 0;
    if (r < os) return 1;
    if (r > ob) return allowShort ? -1 : 0;
    return 0;
  }

  if (type === 'bollinger_breakout') {
    const p = params.bbPeriod ?? 20;
    const mult = params.bbMult ?? 2;
    const bb = bollinger(closes, p, mult);
    const c = closes[i];
    const u = bb.upper[i];
    const l = bb.lower[i];
    if (u == null || l == null) return 0;
    if (c > u) return 1;
    if (c < l) return allowShort ? -1 : 0;
    return 0;
  }

  if (type === 'macd_trend') {
    const m = macd(closes);
    const h = m.hist[i];
    if (h == null) return 0;
    if (h > 0) return 1;
    if (h < 0) return allowShort ? -1 : 0;
    return 0;
  }

  if (type === 'donchian_breakout') {
    const p = params.slowPeriod ?? 20;
    if (i < p) return 0;
    const windowHigh = Math.max(...highs.slice(i - p, i));
    const windowLow = Math.min(...lows.slice(i - p, i));
    const c = closes[i];
    if (c > windowHigh) return 1;
    if (c < windowLow) return allowShort ? -1 : 0;
    return 0;
  }

  if (type === 'momentum_roc') {
    const p = params.rocPeriod ?? 14;
    if (i < p) return 0;
    const prev = closes[i - p];
    const roc = prev > 0 ? (closes[i] - prev) / prev : 0;
    if (roc > 0.002) return 1;
    if (roc < -0.002) return allowShort ? -1 : 0;
    return 0;
  }

  return 0;
}

export function runBacktest(req: BacktestRequest): BacktestResult {
  const { candles, strategyType, params, feeBps, slippageBps, initialCapital } = req;
  const closes = candles.map((c) => c.c);
  const highs = candles.map((c) => c.h);
  const lows = candles.map((c) => c.l);
  const feeRate = feeBps / 10000;
  const slipRate = slippageBps / 10000;

  let cash = initialCapital;
  let position = 0;
  let entryPrice = 0;
  let entryTime = 0;
  let qty = 0;
  let entryFee = 0;

  const trades: TradeRecord[] = [];
  const equityCurve: EquityPoint[] = [];
  let peakEquity = initialCapital;
  let barsInMarket = 0;

  const stopLoss = (params.stopLossPct ?? 0) / 100;
  const takeProfit = (params.takeProfitPct ?? 0) / 100;

  const closePosition = (i: number, price: number, reason: string) => {
    if (position === 0) return;
    const exitPrice = position > 0 ? price * (1 - slipRate) : price * (1 + slipRate);
    const exitFee = Math.abs(qty * exitPrice) * feeRate;
    const gross = position > 0 ? (exitPrice - entryPrice) * qty : (entryPrice - exitPrice) * qty;
    const pnl = gross - entryFee - exitFee;
    cash += pnl;
    trades.push({
      entryTime,
      exitTime: candles[i].t,
      side: position > 0 ? 'long' : 'short',
      entryPrice,
      exitPrice,
      qty,
      pnl,
      pnlPct: (pnl / (entryPrice * qty || 1)) * 100,
      exitReason: reason,
      feePaid: entryFee + exitFee,
    });
    position = 0;
    qty = 0;
    entryPrice = 0;
    entryFee = 0;
  };

  for (let i = 0; i < candles.length; i++) {
    const price = closes[i];
    if (position !== 0) {
      barsInMarket++;
      const changePct = position > 0 ? (price - entryPrice) / entryPrice : (entryPrice - price) / entryPrice;
      if (stopLoss > 0 && changePct <= -stopLoss) {
        closePosition(i, price, 'STOP_LOSS');
      } else if (takeProfit > 0 && changePct >= takeProfit) {
        closePosition(i, price, 'TAKE_PROFIT');
      }
    }

    if (position === 0) {
      const sig = signalAt(strategyType, params, closes, highs, lows, i);
      if (sig !== 0) {
        const fillPrice = sig > 0 ? price * (1 + slipRate) : price * (1 - slipRate);
        const alloc = cash * 0.95;
        qty = fillPrice > 0 ? alloc / fillPrice : 0;
        entryPrice = fillPrice;
        entryTime = candles[i].t;
        entryFee = Math.abs(qty * fillPrice) * feeRate;
        position = sig;
      }
    }

    const unrealized = position === 0 ? 0 : position > 0 ? (price - entryPrice) * qty : (entryPrice - price) * qty;
    const equity = cash + unrealized;
    if (equity > peakEquity) peakEquity = equity;
    const dd = peakEquity > 0 ? (peakEquity - equity) / peakEquity : 0;
    equityCurve.push({ t: candles[i].t, equity, drawdown: dd * 100 });
  }

  if (position !== 0 && candles.length > 0) {
    closePosition(candles.length - 1, closes[candles.length - 1], 'END_OF_TEST');
  }

  const eqValues = equityCurve.map((p) => p.equity);
  const finalEquity = eqValues[eqValues.length - 1] ?? initialCapital;
  const netReturnPct = ((finalEquity - initialCapital) / initialCapital) * 100;

  const rets: number[] = [];
  for (let i = 1; i < eqValues.length; i++) {
    const prev = eqValues[i - 1];
    if (prev > 0) rets.push((eqValues[i] - prev) / prev);
  }
  const avgRet = rets.length > 0 ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
  const sdRet = rets.length > 1 ? Math.sqrt(rets.reduce((acc, r) => acc + (r - avgRet) * (r - avgRet), 0) / (rets.length - 1)) : 0;
  const downRets = rets.filter((r) => r < 0);
  const downSd = downRets.length > 1 ? Math.sqrt(downRets.reduce((acc, r) => acc + (r - avgRet) * (r - avgRet), 0) / (downRets.length - 1)) : 0;
  const annualScale = Math.sqrt(8760);
  const sharpeRatio = sdRet > 0 ? (avgRet / sdRet) * annualScale : 0;
  const sortinoRatio = downSd > 0 ? (avgRet / downSd) * annualScale : sharpeRatio;

  let grossProfit = 0;
  let grossLoss = 0;
  let wins = 0;
  let losses = 0;
  let sumTradePct = 0;
  let totalFees = 0;
  let totalSlippage = 0;
  for (const tr of trades) {
    totalFees += tr.feePaid;
    totalSlippage += Math.abs(tr.entryPrice - tr.exitPrice) * tr.qty * slipRate * 0.1;
    sumTradePct += tr.pnlPct;
    if (tr.pnl > 0) {
      grossProfit += tr.pnl;
      wins++;
    } else {
      grossLoss += Math.abs(tr.pnl);
      losses++;
    }
  }
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;
  const winRatePct = trades.length > 0 ? (wins / trades.length) * 100 : 0;
  const avgTradePct = trades.length > 0 ? sumTradePct / trades.length : 0;
  const tradeFrequencyPer100Bars = candles.length > 0 ? (trades.length / candles.length) * 100 : 0;
  const exposurePct = candles.length > 0 ? (barsInMarket / candles.length) * 100 : 0;
  const maxDdPct = Math.max(...equityCurve.map((p) => p.drawdown), 0);

  return {
    metrics: {
      initialCapital,
      finalEquity,
      netReturnPct,
      maxDrawdownPct: maxDdPct,
      sharpeRatio,
      sortinoRatio,
      profitFactor,
      winRatePct,
      totalTrades: trades.length,
      winningTrades: wins,
      losingTrades: losses,
      avgTradePct,
      totalFees,
      totalSlippage,
      tradeFrequencyPer100Bars,
      exposurePct,
    },
    equityCurve,
    trades,
  };
}

export function walkForwardSplit(candles: Candle[], trainFraction = 0.7): { inSample: Candle[]; outOfSample: Candle[] } {
  const n = candles.length;
  if (n < 60) return { inSample: candles, outOfSample: [] };
  const split = Math.max(30, Math.min(n - 30, Math.floor(n * trainFraction)));
  return {
    inSample: candles.slice(0, split),
    outOfSample: candles.slice(split),
  };
}