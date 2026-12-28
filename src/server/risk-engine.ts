import type { AccountRow, PositionRow, RiskLimitRow } from './db';

export type RiskCheck = { id: string; name: string; pass: boolean; detail: string };
export type RiskDecision = { allow: boolean; code: string; reason: string; checks: RiskCheck[] };

export type OrderInput = {
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT';
  qty: number;
  limitPrice?: number;
};

export type EvaluationContext = {
  mode: string;
  killSwitch: string;
  order: OrderInput;
  quote: { last: number; bid: number; ask: number } | null;
  account: AccountRow;
  positions: PositionRow[];
  limits: RiskLimitRow[];
  dailyPnl: number;
};

function getLimit(limits: RiskLimitRow[], id: string): number | null {
  const l = limits.find((x) => x.id === id);
  return l ? l.value : null;
}

export function evaluateOrder(ctx: EvaluationContext): RiskDecision {
  const checks: RiskCheck[] = [];

  // 0. Kill switch — checked before anything else
  if (ctx.killSwitch === 'TRIGGERED') {
    checks.push({ id: 'kill-switch', name: 'Kill switch', pass: false, detail: 'TRIGGERED — all orders blocked' });
    return { allow: false, code: 'KILL_SWITCH_ACTIVE', reason: 'Kill switch is TRIGGERED. Clear it on the Risk page to resume paper trading.', checks };
  }
  checks.push({ id: 'kill-switch', name: 'Kill switch', pass: true, detail: 'ARMED' });

  // 1. Mode gate — OBSERVE / SUPERVISED / AUTONOMOUS all reject; only PAPER proceeds
  if (ctx.mode === 'observe') {
    checks.push({ id: 'mode', name: 'Trading mode', pass: false, detail: 'OBSERVE ONLY — no order path is armed.' });
    return { allow: false, code: 'MODE_OBSERVE', reason: 'Trading mode is OBSERVE ONLY. Switch to PAPER TRADING to submit paper orders.', checks };
  }
  if (ctx.mode === 'supervised') {
    checks.push({ id: 'mode', name: 'Trading mode', pass: false, detail: 'SUPERVISED LIVE requires manual approval queue — not deployed.' });
    return { allow: false, code: 'MODE_SUPERVISED_UNAVAILABLE', reason: 'Supervised live mode requires a manual approval queue that is not deployed in Phase 5.', checks };
  }
  if (ctx.mode === 'autonomous') {
    checks.push({ id: 'mode', name: 'Trading mode', pass: false, detail: 'AUTONOMOUS LIVE requires explicit authorisation — not granted.' });
    return { allow: false, code: 'MODE_AUTONOMOUS_NOT_GRANTED', reason: 'Autonomous live mode requires explicit authorisation which has not been granted.', checks };
  }
  if (ctx.mode !== 'paper') {
    checks.push({ id: 'mode', name: 'Trading mode', pass: false, detail: 'Unknown mode: ' + ctx.mode });
    return { allow: false, code: 'MODE_UNKNOWN', reason: 'Unknown trading mode.', checks };
  }
  checks.push({ id: 'mode', name: 'Trading mode', pass: true, detail: 'PAPER TRADING' });

  // 2. Quote availability
  if (!ctx.quote || ctx.quote.last <= 0) {
    checks.push({ id: 'quote', name: 'Quote availability', pass: false, detail: 'No live quote for ' + ctx.order.symbol });
    return { allow: false, code: 'QUOTE_UNAVAILABLE', reason: 'No live quote available for ' + ctx.order.symbol + '.', checks };
  }
  checks.push({ id: 'quote', name: 'Quote availability', pass: true, detail: 'Last ' + ctx.quote.last });

  // 3. Quantity validity
  if (!Number.isFinite(ctx.order.qty) || ctx.order.qty <= 0) {
    checks.push({ id: 'qty', name: 'Quantity valid', pass: false, detail: 'Quantity must be a positive finite number.' });
    return { allow: false, code: 'INVALID_QTY', reason: 'Order quantity is invalid.', checks };
  }
  if (ctx.order.type === 'LIMIT' && (!ctx.order.limitPrice || ctx.order.limitPrice <= 0)) {
    checks.push({ id: 'limit', name: 'Limit price', pass: false, detail: 'Limit order requires a positive limit price.' });
    return { allow: false, code: 'INVALID_LIMIT', reason: 'Limit order requires a valid limit price.', checks };
  }

  const refPrice = ctx.order.type === 'LIMIT' ? (ctx.order.limitPrice ?? ctx.quote.last) : ctx.quote.last;
  const orderNotional = refPrice * ctx.order.qty;

  // 4. Single-order notional limit
  const maxOrderNotional = getLimit(ctx.limits, 'max-order-notional');
  if (maxOrderNotional != null && orderNotional > maxOrderNotional) {
    checks.push({ id: 'order-notional', name: 'Max order notional', pass: false, detail: 'Order notional ' + orderNotional.toFixed(2) + ' exceeds limit ' + maxOrderNotional });
    return { allow: false, code: 'ORDER_NOTIONAL_LIMIT', reason: 'Order notional $' + orderNotional.toFixed(2) + ' exceeds single-order limit $' + maxOrderNotional + '.', checks };
  }
  checks.push({ id: 'order-notional', name: 'Max order notional', pass: true, detail: '$' + orderNotional.toFixed(2) + ' <= $' + maxOrderNotional });

  // 5. Position count
  const existingPos = ctx.positions.find((p) => p.symbol === ctx.order.symbol);
  const maxPos = getLimit(ctx.limits, 'max-position-count');
  if (!existingPos && maxPos != null && ctx.positions.length >= maxPos) {
    checks.push({ id: 'position-count', name: 'Max position count', pass: false, detail: 'Already at max: ' + ctx.positions.length + ' positions' });
    return { allow: false, code: 'POSITION_COUNT_LIMIT', reason: 'Maximum open positions reached (' + maxPos + ').', checks };
  }

  // 6. Cash / position
  if (ctx.order.side === 'BUY') {
    const needed = orderNotional * 1.001;
    if (ctx.account.cash < needed) {
      checks.push({ id: 'cash', name: 'Sufficient cash', pass: false, detail: 'Need $' + needed.toFixed(2) + ', have $' + ctx.account.cash.toFixed(2) });
      return { allow: false, code: 'INSUFFICIENT_CASH', reason: 'Insufficient cash to submit this buy order.', checks };
    }
    checks.push({ id: 'cash', name: 'Sufficient cash', pass: true, detail: '$' + ctx.account.cash.toFixed(2) + ' available' });
  } else {
    if (!existingPos || existingPos.qty <= 0) {
      checks.push({ id: 'position', name: 'Position exists', pass: false, detail: 'No long position to sell.' });
      return { allow: false, code: 'NO_POSITION', reason: 'Cannot sell: no long position in ' + ctx.order.symbol + '. Short selling is not enabled in paper mode.', checks };
    }
    if (existingPos.qty < ctx.order.qty) {
      checks.push({ id: 'position-size', name: 'Position size', pass: false, detail: 'Sell qty ' + ctx.order.qty + ' exceeds position ' + existingPos.qty });
      return { allow: false, code: 'INSUFFICIENT_POSITION', reason: 'Sell quantity exceeds current long position.', checks };
    }
    checks.push({ id: 'position', name: 'Position exists', pass: true, detail: existingPos.qty + ' units held' });
  }

  // 7. Equity — use cash + current quote mark for each position
  const equity = ctx.account.cash + ctx.positions.reduce((s, p) => {
    const price = p.symbol === ctx.order.symbol ? ctx.quote!.last : p.avg_price;
    return s + p.qty * price;
  }, 0);

  // 8. Single-instrument exposure post-trade
  const currentInstNotional = existingPos ? Math.abs(existingPos.qty * refPrice) : 0;
  const postInstNotional = ctx.order.side === 'BUY'
    ? currentInstNotional + orderNotional
    : Math.max(0, currentInstNotional - orderNotional);
  const maxSinglePct = getLimit(ctx.limits, 'max-single-instrument');
  if (maxSinglePct != null && equity > 0) {
    const postPct = (postInstNotional / equity) * 100;
    if (postPct > maxSinglePct) {
      checks.push({ id: 'single-instrument', name: 'Max single instrument', pass: false, detail: 'Post-trade ' + postPct.toFixed(1) + '% exceeds ' + maxSinglePct + '%' });
      return { allow: false, code: 'SINGLE_INSTRUMENT_LIMIT', reason: 'Post-trade single-instrument exposure would be ' + postPct.toFixed(1) + '%, above limit ' + maxSinglePct + '%.', checks };
    }
    checks.push({ id: 'single-instrument', name: 'Max single instrument', pass: true, detail: postPct.toFixed(1) + '% <= ' + maxSinglePct + '%' });
  }

  // 9. Portfolio exposure post-trade
  const totalNotional = ctx.positions.reduce((s, p) => {
    const price = p.symbol === ctx.order.symbol ? ctx.quote!.last : p.avg_price;
    return s + Math.abs(p.qty * price);
  }, 0);
  const postTotalNotional = ctx.order.side === 'BUY'
    ? totalNotional + orderNotional
    : Math.max(0, totalNotional - orderNotional);
  const maxPortPct = getLimit(ctx.limits, 'max-portfolio-exposure');
  if (maxPortPct != null && equity > 0) {
    const postPct = (postTotalNotional / equity) * 100;
    if (postPct > maxPortPct) {
      checks.push({ id: 'portfolio-exposure', name: 'Max portfolio exposure', pass: false, detail: 'Post-trade ' + postPct.toFixed(1) + '% exceeds ' + maxPortPct + '%' });
      return { allow: false, code: 'PORTFOLIO_EXPOSURE_LIMIT', reason: 'Post-trade portfolio exposure would be ' + postPct.toFixed(1) + '%, above limit ' + maxPortPct + '%.', checks };
    }
    checks.push({ id: 'portfolio-exposure', name: 'Max portfolio exposure', pass: true, detail: postPct.toFixed(1) + '% <= ' + maxPortPct + '%' });
  }

  // 10. Leverage
  const maxLev = getLimit(ctx.limits, 'max-leverage');
  if (maxLev != null && equity > 0) {
    const postLev = postTotalNotional / equity;
    if (postLev > maxLev) {
      checks.push({ id: 'leverage', name: 'Max leverage', pass: false, detail: 'Post-trade ' + postLev.toFixed(2) + 'x exceeds ' + maxLev + 'x' });
      return { allow: false, code: 'LEVERAGE_LIMIT', reason: 'Post-trade leverage would be ' + postLev.toFixed(2) + 'x, above limit ' + maxLev + 'x.', checks };
    }
    checks.push({ id: 'leverage', name: 'Max leverage', pass: true, detail: postLev.toFixed(2) + 'x <= ' + maxLev + 'x' });
  }

  // 11. Daily loss
  const dailyLossLimit = getLimit(ctx.limits, 'daily-loss');
  if (dailyLossLimit != null && equity > 0 && ctx.dailyPnl < 0) {
    const dailyLossPct = (Math.abs(ctx.dailyPnl) / equity) * 100;
    if (dailyLossPct > dailyLossLimit) {
      checks.push({ id: 'daily-loss', name: 'Daily loss limit', pass: false, detail: 'Daily loss ' + dailyLossPct.toFixed(2) + '% exceeds ' + dailyLossLimit + '%' });
      return { allow: false, code: 'DAILY_LOSS_LIMIT', reason: 'Daily loss limit breached (' + dailyLossPct.toFixed(2) + '% > ' + dailyLossLimit + '%). New orders rejected.', checks };
    }
    checks.push({ id: 'daily-loss', name: 'Daily loss limit', pass: true, detail: dailyLossPct.toFixed(2) + '% <= ' + dailyLossLimit + '%' });
  }

  // 12. Drawdown
  const maxDdLimit = getLimit(ctx.limits, 'max-drawdown');
  if (maxDdLimit != null && ctx.account.peak_equity > 0) {
    const ddPct = ((ctx.account.peak_equity - equity) / ctx.account.peak_equity) * 100;
    if (ddPct > maxDdLimit) {
      checks.push({ id: 'drawdown', name: 'Max drawdown', pass: false, detail: 'Drawdown ' + ddPct.toFixed(2) + '% exceeds ' + maxDdLimit + '%' });
      return { allow: false, code: 'DRAWDOWN_LIMIT', reason: 'Maximum drawdown breached (' + ddPct.toFixed(2) + '% > ' + maxDdLimit + '%). New orders rejected.', checks };
    }
    checks.push({ id: 'drawdown', name: 'Max drawdown', pass: true, detail: ddPct.toFixed(2) + '% <= ' + maxDdLimit + '%' });
  }

  return { allow: true, code: 'APPROVED', reason: 'All risk checks passed.', checks };
}