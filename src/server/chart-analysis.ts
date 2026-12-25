import type { Candle } from '@/lib/adapters/types';

export type AnnotationKind =
  | 'support' | 'resistance' | 'trendline' | 'supply_zone' | 'demand_zone'
  | 'order_block' | 'fvg' | 'liquidity' | 'fib' | 'entry' | 'stop_loss' | 'take_profit' | 'note';

export type ChartAnnotation = {
  id: string;
  kind: AnnotationKind;
  label: string;
  price1: number;
  price2?: number;
  time1?: string | number;
  time2?: string | number;
  color?: string;
  confidence?: number;
};

export type TradeProposal = {
  side: 'BUY' | 'SELL' | 'HOLD';
  decision: 'BUY' | 'SELL' | 'HOLD' | 'REJECT';
  entry: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  riskReward: number | null;
  confidence: number;
  reasoning: string[];
};

export type ChartAnalysisResult = {
  symbol: string;
  tf: string;
  strategy: string;
  asOf: string;
  lastPrice: number;
  trend: 'uptrend' | 'downtrend' | 'range';
  marketStructure: string;
  indicators: {
    sma20: number | null;
    sma50: number | null;
    ema20: number | null;
    rsi14: number | null;
    macdHist: number | null;
    bbUpper: number | null;
    bbLower: number | null;
    atr14: number | null;
  };
  support: number[];
  resistance: number[];
  annotations: ChartAnnotation[];
  proposal: TradeProposal;
  summary: string;
};

function num(c: Candle, k: keyof Candle): number {
  const v = (c as any)[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function sma(arr: number[], p: number): number | null {
  if (arr.length < p) return null;
  let s = 0;
  for (let i = arr.length - p; i < arr.length; i++) s += arr[i];
  return s / p;
}

function ema(arr: number[], p: number): number | null {
  if (arr.length < p) return null;
  const k = 2 / (p + 1);
  let e = arr.slice(0, p).reduce((a, b) => a + b, 0) / p;
  for (let i = p; i < arr.length; i++) e = arr[i] * k + e * (1 - k);
  return e;
}

function rsi(arr: number[], p = 14): number | null {
  if (arr.length < p + 1) return null;
  let gains = 0, losses = 0;
  for (let i = arr.length - p; i < arr.length; i++) {
    const d = arr[i] - arr[i - 1];
    if (d >= 0) gains += d; else losses -= d;
  }
  if (losses === 0) return 100;
  const rs = (gains / p) / (losses / p);
  return 100 - 100 / (1 + rs);
}

function stddev(arr: number[], p: number): number | null {
  if (arr.length < p) return null;
  const slice = arr.slice(-p);
  const mean = slice.reduce((a, b) => a + b, 0) / p;
  const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / p;
  return Math.sqrt(variance);
}

function atr(candles: Candle[], p = 14): number | null {
  if (candles.length < p + 1) return null;
  let sum = 0;
  for (let i = candles.length - p; i < candles.length; i++) {
    const h = num(candles[i], 'h'), l = num(candles[i], 'l'), pc = num(candles[i - 1], 'c');
    sum += Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }
  return sum / p;
}

function macdHist(arr: number[]): number | null {
  if (arr.length < 35) return null;
  const e12 = ema(arr, 12), e26 = ema(arr, 26);
  if (e12 == null || e26 == null) return null;
  return e12 - e26;
}

export function analyzeChart(input: {
  symbol: string;
  tf: string;
  candles: Candle[];
  strategy?: string;
}): ChartAnalysisResult {
  const candles = input.candles || [];
  const closes = candles.map((c) => num(c, 'c'));
  const highs = candles.map((c) => num(c, 'h'));
  const lows = candles.map((c) => num(c, 'l'));
  const lastPrice = closes[closes.length - 1] ?? 0;
  const s20 = sma(closes, 20);
  const s50 = sma(closes, 50);
  const e20 = ema(closes, 20);
  const r14 = rsi(closes, 14);
  const mh = macdHist(closes);
  const sd = stddev(closes, 20);
  const bbU = s20 != null && sd != null ? s20 + 2 * sd : null;
  const bbL = s20 != null && sd != null ? s20 - 2 * sd : null;
  const a14 = atr(candles, 14);

  // Swing highs/lows
  const swingHighs: { idx: number; price: number }[] = [];
  const swingLows: { idx: number; price: number }[] = [];
  const win = 3;
  for (let i = win; i < candles.length - win; i++) {
    const h = highs[i], l = lows[i];
    let isH = true, isL = true;
    for (let j = i - win; j <= i + win; j++) {
      if (j === i) continue;
      if (highs[j] >= h) isH = false;
      if (lows[j] <= l) isL = false;
    }
    if (isH) swingHighs.push({ idx: i, price: h });
    if (isL) swingLows.push({ idx: i, price: l });
  }

  // Trend from last swings
  let trend: 'uptrend' | 'downtrend' | 'range' = 'range';
  if (swingHighs.length >= 2 && swingLows.length >= 2) {
    const h1 = swingHighs[swingHighs.length - 1].price;
    const h0 = swingHighs[swingHighs.length - 2].price;
    const l1 = swingLows[swingLows.length - 1].price;
    const l0 = swingLows[swingLows.length - 2].price;
    if (h1 > h0 && l1 > l0) trend = 'uptrend';
    else if (h1 < h0 && l1 < l0) trend = 'downtrend';
  }

  // Support / resistance from recent pivots
  const recentLows = swingLows.slice(-6).map((s) => s.price).filter((p) => p < lastPrice * 1.002).sort((a, b) => b - a);
  const recentHighs = swingHighs.slice(-6).map((s) => s.price).filter((p) => p > lastPrice * 0.998).sort((a, b) => a - b);
  const support = recentLows.slice(0, 3);
  const resistance = recentHighs.slice(0, 3);

  // Order blocks & FVG
  const annotations: ChartAnnotation[] = [];
  const avgBody = candles.slice(-30).reduce((a, c) => a + Math.abs(num(c, 'c') - num(c, 'o')), 0) / Math.max(1, Math.min(30, candles.length));

  for (let i = candles.length - 15; i < candles.length - 1; i++) {
    if (i < 2) continue;
    const c0 = candles[i - 2], c1 = candles[i - 1], c2 = candles[i];
    // Bullish FVG: high[i-2] < low[i]
    if (num(c0, 'h') < num(c2, 'l')) {
      annotations.push({
        id: 'fvg-bull-' + i,
        kind: 'fvg',
        label: 'Bullish FVG',
        price1: num(c0, 'h'),
        price2: num(c2, 'l'),
        time1: (c0 as any).t ?? i - 2,
        time2: (c2 as any).t ?? i,
        color: '#22c55e',
        confidence: 70,
      });
    }
    // Bearish FVG: low[i-2] > high[i]
    if (num(c0, 'l') > num(c2, 'h')) {
      annotations.push({
        id: 'fvg-bear-' + i,
        kind: 'fvg',
        label: 'Bearish FVG',
        price1: num(c2, 'h'),
        price2: num(c0, 'l'),
        time1: (c2 as any).t ?? i,
        time2: (c0 as any).t ?? i - 2,
        color: '#ef4444',
        confidence: 70,
      });
    }
    // Order block: strong body candle
    const body1 = Math.abs(num(c1, 'c') - num(c1, 'o'));
    if (body1 > avgBody * 1.5) {
      const bull = num(c1, 'c') > num(c1, 'o');
      annotations.push({
        id: 'ob-' + (bull ? 'bull-' : 'bear-') + i,
        kind: 'order_block',
        label: bull ? 'Bullish Order Block' : 'Bearish Order Block',
        price1: Math.min(num(c1, 'o'), num(c1, 'c')),
        price2: Math.max(num(c1, 'o'), num(c1, 'c')),
        time1: (c1 as any).t ?? i - 1,
        time2: (c2 as any).t ?? i,
        color: bull ? '#0ea5e9' : '#f97316',
        confidence: 75,
      });
    }
  }

  // Support / resistance annotations
  support.slice(0, 2).forEach((p, idx) => {
    annotations.push({ id: 'sup-' + idx, kind: 'support', label: 'Support ' + (idx + 1), price1: p, color: '#22c55e', confidence: 80 });
  });
  resistance.slice(0, 2).forEach((p, idx) => {
    annotations.push({ id: 'res-' + idx, kind: 'resistance', label: 'Resistance ' + (idx + 1), price1: p, color: '#ef4444', confidence: 80 });
  });

  // Fibonacci retracement from major swing range
  const lookback = closes.slice(-60);
  const hi60 = Math.max(...lookback);
  const lo60 = Math.min(...lookback);
  if (hi60 > lo60) {
    annotations.push({
      id: 'fib-1',
      kind: 'fib',
      label: 'Fib 0.618 (' + (hi60 - (hi60 - lo60) * 0.618).toFixed(2) + ')',
      price1: hi60 - (hi60 - lo60) * 0.618,
      price2: hi60 - (hi60 - lo60) * 0.382,
      color: '#a855f7',
      confidence: 65,
    });
  }

  // Proposal logic
  const reasons: string[] = [];
  let decision: TradeProposal['decision'] = 'HOLD';
  let side: TradeProposal['side'] = 'HOLD';
  let entry: number | null = null;
  let stopLoss: number | null = null;
  let takeProfit: number | null = null;
  let confidence = 50;

  if (trend === 'uptrend' && s20 != null && lastPrice >= s20) {
    confidence += 15;
    reasons.push('Price above SMA20 in uptrend structure');
    if (r14 != null && r14 < 70) confidence += 10;
    if (mh != null && mh > 0) confidence += 10;
    const sup = support[0] ?? (a14 != null ? lastPrice - 2 * a14 : lastPrice * 0.98);
    const res = resistance[0] ?? (a14 != null ? lastPrice + 3 * a14 : lastPrice * 1.04);
    const sl = sup - (a14 != null ? 0.5 * a14 : 0);
    if (sl < lastPrice) {
      side = 'BUY';
      decision = 'BUY';
      entry = lastPrice;
      stopLoss = sl;
      takeProfit = res > lastPrice ? res : lastPrice + (lastPrice - sl) * 2;
      reasons.push('Entry near support/SMA with invalidation below structure');
    }
  } else if (trend === 'downtrend' && s20 != null && lastPrice <= s20) {
    confidence += 15;
    reasons.push('Price below SMA20 in downtrend structure');
    if (r14 != null && r14 > 30) confidence += 10;
    if (mh != null && mh < 0) confidence += 10;
    const res = resistance[0] ?? (a14 != null ? lastPrice + 2 * a14 : lastPrice * 1.02);
    const sup = support[0] ?? (a14 != null ? lastPrice - 3 * a14 : lastPrice * 0.96);
    const sl = res + (a14 != null ? 0.5 * a14 : 0);
    if (sl > lastPrice) {
      side = 'SELL';
      decision = 'SELL';
      entry = lastPrice;
      stopLoss = sl;
      takeProfit = sup < lastPrice ? sup : lastPrice - (sl - lastPrice) * 2;
      reasons.push('Short near resistance with invalidation above structure');
    }
  } else {
    reasons.push('No clear trend alignment / waiting for confirmation');
    decision = 'HOLD';
  }

  if (decision === 'HOLD') confidence = Math.min(confidence, 55);
  confidence = Math.max(0, Math.min(100, Math.round(confidence)));

  if (entry != null) {
    annotations.push({ id: 'entry', kind: 'entry', label: 'Entry ' + entry.toFixed(2), price1: entry, color: '#38bdf8', confidence });
    if (stopLoss != null) annotations.push({ id: 'sl', kind: 'stop_loss', label: 'SL ' + stopLoss.toFixed(2), price1: stopLoss, color: '#ef4444', confidence });
    if (takeProfit != null) annotations.push({ id: 'tp', kind: 'take_profit', label: 'TP ' + takeProfit.toFixed(2), price1: takeProfit, color: '#22c55e', confidence });
  }

  const riskReward = entry != null && stopLoss != null && takeProfit != null && Math.abs(entry - stopLoss) > 0
    ? Number((Math.abs(takeProfit - entry) / Math.abs(entry - stopLoss)).toFixed(2))
    : null;

  const summary = input.symbol + ' ' + input.tf + ': ' + trend + ', RSI ' + (r14 != null ? r14.toFixed(1) : 'n/a') + ', decision ' + decision + ' (conf ' + confidence + '%)';

  return {
    symbol: input.symbol,
    tf: input.tf,
    strategy: input.strategy ?? 'autonomous_chart_engine',
    asOf: new Date().toISOString(),
    lastPrice,
    trend,
    marketStructure: trend === 'uptrend' ? 'Higher highs / higher lows' : trend === 'downtrend' ? 'Lower highs / lower lows' : 'Range / consolidation',
    indicators: {
      sma20: s20,
      sma50: s50,
      ema20: e20,
      rsi14: r14,
      macdHist: mh,
      bbUpper: bbU,
      bbLower: bbL,
      atr14: a14,
    },
    support,
    resistance,
    annotations,
    proposal: {
      side,
      decision,
      entry,
      stopLoss,
      takeProfit,
      riskReward,
      confidence,
      reasoning: reasons,
    },
    summary,
  };
}