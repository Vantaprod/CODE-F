import { getDb, getSetting } from './db';
import { getCandles } from '@/lib/adapters/registry';
import { submitOrder } from './orders';
import { logAudit } from './audit';
import type { Candle } from '@/lib/adapters/types';
import { sma, rsi, bollinger, macd } from '@/lib/quant';
import type { StrategyType, BacktestParams } from '@/lib/backtest';

export type DeployedRow = {
  id: string;
  library_id: string;
  name: string;
  symbol: string;
  tf: string;
  strategy_type: string;
  params_json: string;
  size_usd: number;
  stop_loss_pct: number;
  take_profit_pct: number;
  trailing_stop_pct: number;
  trailing_peak_price: number | null;
  backtest_stats_json: string | null;
  status: string;
  created_at: string;
  deployed_at: string;
  paused_at: string | null;
  undeployed_at: string | null;
  last_evaluated_at: string | null;
  last_signal: string | null;
  last_signal_at: string | null;
  last_order_id: string | null;
  last_order_status: string | null;
  last_eval_summary: string | null;
  eval_count: number;
  signal_count: number;
  order_count: number;
  rejection_count: number;
  consecutive_rejections: number;
};

type Signal = -1 | 0 | 1;

function computeSignal(
  type: StrategyType,
  params: BacktestParams,
  closes: number[],
  highs: number[],
  lows: number[],
): Signal {
  const i = closes.length - 1;
  if (i < 2) return 0;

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
    if (r > ob) return -1;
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
    if (c < l) return -1;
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

type UpdateFields = {
  last_evaluated_at?: string;
  last_signal?: string;
  last_signal_at?: string | null;
  last_order_id?: string;
  last_order_status?: string;
  last_eval_summary?: string;
  signal_count_inc?: number;
  order_count_inc?: number;
  rejection_count_inc?: number;
  consecutive_rejections_inc?: number;
  consecutive_rejections_set?: number;
};

function updateDeployment(db: any, id: string, fields: UpdateFields) {
  const sets: string[] = ['eval_count = eval_count + 1'];
  const params: any[] = [];

  if (fields.last_evaluated_at !== undefined) { sets.push('last_evaluated_at = ?'); params.push(fields.last_evaluated_at); }
  if (fields.last_signal !== undefined) { sets.push('last_signal = ?'); params.push(fields.last_signal); }
  if (fields.last_signal_at !== undefined) { sets.push('last_signal_at = ?'); params.push(fields.last_signal_at); }
  if (fields.last_order_id !== undefined) { sets.push('last_order_id = ?'); params.push(fields.last_order_id); }
  if (fields.last_order_status !== undefined) { sets.push('last_order_status = ?'); params.push(fields.last_order_status); }
  if (fields.last_eval_summary !== undefined) { sets.push('last_eval_summary = ?'); params.push(fields.last_eval_summary); }
  if (fields.signal_count_inc) { sets.push('signal_count = signal_count + ?'); params.push(fields.signal_count_inc); }
  if (fields.order_count_inc) { sets.push('order_count = order_count + ?'); params.push(fields.order_count_inc); }
  if (fields.rejection_count_inc) { sets.push('rejection_count = rejection_count + ?'); params.push(fields.rejection_count_inc); }
  if (fields.consecutive_rejections_inc) { sets.push('consecutive_rejections = consecutive_rejections + ?'); params.push(fields.consecutive_rejections_inc); }
  if (fields.consecutive_rejections_set !== undefined) { sets.push('consecutive_rejections = ?'); params.push(fields.consecutive_rejections_set); }

  const sql = 'UPDATE deployed_strategies SET ' + sets.join(', ') + ' WHERE id = ?';
  params.push(id);
  db.prepare(sql).run(...params);
}

function insertSignal(
  dep: DeployedRow,
  signal: string,
  price: number,
  orderId: string | null,
  orderStatus: string | null,
  summary: string,
) {
  try {
    const db = getDb();
    const id = 'sig-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    db.prepare(
      'INSERT INTO strategy_signals (id, deployment_id, symbol, tf, strategy_type, signal, price, at, order_id, order_status, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      id,
      dep.id,
      dep.symbol,
      dep.tf,
      dep.strategy_type,
      signal,
      price,
      new Date().toISOString(),
      orderId,
      orderStatus,
      summary,
    );
  } catch {
    // Signal logging is non-fatal ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â evaluation continues even if the log write fails
  }
}

export async function evaluateDeployment(dep: DeployedRow): Promise<{
  signal: Signal;
  action: 'BUY' | 'SELL' | 'HOLD' | 'ERROR';
  orderId?: string;
  orderStatus?: string;
  summary: string;
}> {
  const db = getDb();
  const now = new Date().toISOString();

  // Mode gate ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â PAPER only
  const mode = getSetting('trading_mode') ?? 'observe';
  if (mode !== 'paper') {
    const summary = 'Mode is ' + mode + ' ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â skipping evaluation (PAPER only)';
    updateDeployment(db, dep.id, { last_evaluated_at: now, last_signal: 'HOLD', last_eval_summary: summary });
    return { signal: 0, action: 'HOLD', summary };
  }

  // Kill switch gate
  const killSwitch = getSetting('kill_switch_state') ?? 'ARMED';
  if (killSwitch === 'TRIGGERED') {
    const summary = 'Kill switch is TRIGGERED ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â skipping evaluation';
    updateDeployment(db, dep.id, { last_evaluated_at: now, last_signal: 'HOLD', last_eval_summary: summary });
    return { signal: 0, action: 'HOLD', summary };
  }

  // Fetch candles
  const candlesRes = await getCandles(dep.symbol, dep.tf, 200);
  if (!candlesRes.ok) {
    const summary = 'Candle fetch failed: ' + (candlesRes.error ?? 'unknown error');
    updateDeployment(db, dep.id, { last_evaluated_at: now, last_signal: 'ERROR', last_eval_summary: summary });
    insertSignal(dep, 'ERROR', 0, null, null, summary);
    return { signal: 0, action: 'ERROR', summary };
  }
  if (!candlesRes.data || candlesRes.data.length < 30) {
    const summary = 'Candle fetch failed: insufficient bars (' + (candlesRes.data ? candlesRes.data.length : 0) + ')';
    updateDeployment(db, dep.id, { last_evaluated_at: now, last_signal: 'ERROR', last_eval_summary: summary });
    insertSignal(dep, 'ERROR', 0, null, null, summary);
    return { signal: 0, action: 'ERROR', summary };
  }
  const candles: Candle[] = candlesRes.data;
  const closes = candles.map((c) => c.c);
  const highs = candles.map((c) => c.h);
  const lows = candles.map((c) => c.l);
  const lastPrice = closes[closes.length - 1];

  // Position state (shared across deployments on same symbol ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â see docs note)
  const posRow = db.prepare("SELECT qty, avg_price FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED') AND symbol = ?")
    .get('paper-1', dep.symbol) as { qty: number; avg_price: number } | undefined;
  const currentPosition = posRow?.qty ?? 0;
  const avgPrice = posRow?.avg_price ?? 0;

  /* ---------------- STOP-LOSS / TAKE-PROFIT ---------------- */

  const stopPct = Number(dep.stop_loss_pct ?? 0);
  const takePct = Number(dep.take_profit_pct ?? 0);
  const trailingPct = Number(dep.trailing_stop_pct ?? 0);

  // Phase 6K: trailing peak tracking â€” update on every eval, reset when flat
  let effectivePeak = dep.trailing_peak_price ?? 0;
  if (currentPosition !== 0 && trailingPct > 0) {
    const isLongP = currentPosition > 0;
    let newPeak: number;
    if (effectivePeak === 0) {
      newPeak = isLongP ? Math.max(avgPrice, lastPrice) : Math.min(avgPrice, lastPrice);
    } else {
      newPeak = isLongP ? Math.max(effectivePeak, lastPrice) : Math.min(effectivePeak, lastPrice);
    }
    if (newPeak !== effectivePeak) {
      db.prepare('UPDATE deployed_strategies SET trailing_peak_price = ? WHERE id = ?').run(newPeak, dep.id);
      effectivePeak = newPeak;
    }
  } else if (currentPosition === 0 && effectivePeak > 0) {
    db.prepare('UPDATE deployed_strategies SET trailing_peak_price = NULL WHERE id = ?').run(dep.id);
    effectivePeak = 0;
  }
  if (currentPosition !== 0 && avgPrice > 0 && (stopPct > 0 || takePct > 0 || trailingPct > 0)) {
    const isLong = currentPosition > 0;
    const currentPct = isLong
      ? ((lastPrice - avgPrice) / avgPrice) * 100
      : ((avgPrice - lastPrice) / avgPrice) * 100;

    let spTpAction: 'STOP_LOSS' | 'TAKE_PROFIT' | 'TRAILING_STOP' | null = null;
    let trailDist = 0;
    if (stopPct > 0 && currentPct <= -stopPct) spTpAction = 'STOP_LOSS';
    else if (takePct > 0 && currentPct >= takePct) spTpAction = 'TAKE_PROFIT';
    else if (trailingPct > 0 && effectivePeak > 0) {
      trailDist = isLong
        ? ((effectivePeak - lastPrice) / effectivePeak) * 100
        : ((lastPrice - effectivePeak) / effectivePeak) * 100;
      if (trailDist >= trailingPct) spTpAction = 'TRAILING_STOP';
    }

    if (spTpAction) {
      const closeSide: 'BUY' | 'SELL' = isLong ? 'SELL' : 'BUY';
      const closeQty = Math.abs(currentPosition);
      const clientOrderId = 'strat-' + spTpAction.toLowerCase().replace('_', '-') + '-' + dep.id.slice(0, 8) + '-' + Date.now();
      const actor = 'strategy:' + dep.name.slice(0, 32);

      const result = await submitOrder({
        clientOrderId,
        symbol: dep.symbol,
        side: closeSide,
        type: 'MARKET',
        qty: closeQty,
        actor,
      });

      if (result.ok) {
        const summary = spTpAction === 'TRAILING_STOP'
          ? 'TRAILING_STOP triggered (peak ' + effectivePeak.toFixed(2) + ', retraced ' + trailDist.toFixed(2) + '%) - ' + closeSide + ' ' + closeQty + ' ' + dep.symbol + ' accepted'
          : spTpAction + ' triggered (' + currentPct.toFixed(2) + '%) - ' +
          closeSide + ' ' + closeQty + ' ' + dep.symbol + ' accepted';
        updateDeployment(db, dep.id, {
          last_evaluated_at: now,
          last_signal: closeSide,
          last_signal_at: now,
          last_order_id: clientOrderId,
          last_order_status: result.order.status,
          last_eval_summary: summary,
          signal_count_inc: 1,
          order_count_inc: 1,
          consecutive_rejections_set: 0,
        });
        insertSignal(dep, spTpAction, lastPrice, clientOrderId, result.order.status, summary);
        logAudit({
          category: 'STRATEGY',
          actor,
          action: spTpAction === 'STOP_LOSS' ? 'STRATEGY_STOP_LOSS' : spTpAction === 'TAKE_PROFIT' ? 'STRATEGY_TAKE_PROFIT' : 'STRATEGY_TRAILING_STOP',
          target: clientOrderId,
          detail: {
            deploymentId: dep.id,
            symbol: dep.symbol,
            currentPct: currentPct.toFixed(2),
            peakPrice: effectivePeak > 0 ? effectivePeak.toFixed(2) : null,
            trailDistancePct: trailDist > 0 ? trailDist.toFixed(2) : null,
            trigger: spTpAction,
          },
          outcome: 'OK',
        });

        // Auto-pause on stop-loss so the strategy does not immediately re-enter
        if (spTpAction === 'STOP_LOSS' || spTpAction === 'TRAILING_STOP') {
          db.prepare('UPDATE deployed_strategies SET status = ?, paused_at = ? WHERE id = ?')
            .run('paused', now, dep.id);
          logAudit({
            category: 'STRATEGY',
            actor: 'system',
            action: 'STRATEGY_AUTO_PAUSED',
            target: dep.id.slice(0, 8),
            detail: { reason: spTpAction === 'TRAILING_STOP' ? 'trailing stop triggered' : 'stop-loss triggered' },
            outcome: 'OK',
          });
        }

        return {
          signal: closeSide === 'SELL' ? -1 : 1,
          action: closeSide,
          orderId: clientOrderId,
          orderStatus: result.order.status,
          summary,
        };
      } else {
        const reason = result.error || 'rejected';
        const summary = spTpAction + ' triggered but exit REJECTED: ' + reason;
        updateDeployment(db, dep.id, {
          last_evaluated_at: now,
          last_signal: closeSide,
          last_signal_at: now,
          last_eval_summary: summary,
          rejection_count_inc: 1,
          consecutive_rejections_inc: 1,
        });
        insertSignal(dep, spTpAction, lastPrice, clientOrderId, 'REJECTED', summary);
        logAudit({
          category: 'STRATEGY',
          actor: 'system',
          action: 'STRATEGY_SP_TP_REJECTED',
          target: dep.id.slice(0, 8),
          detail: { trigger: spTpAction, reason },
          outcome: 'REJECTED',
        });
        return { signal: closeSide === 'SELL' ? -1 : 1, action: closeSide, summary };
      }
    }
  }

  /* ---------------- NORMAL SIGNAL EVALUATION ---------------- */

  let params: BacktestParams = {};
  try { params = JSON.parse(dep.params_json) as BacktestParams; } catch {}
  const signal = computeSignal(dep.strategy_type as StrategyType, params, closes, highs, lows);
  const signalLabel = signal > 0 ? 'BUY' : signal < 0 ? 'SELL' : 'HOLD';
  const allowShort = params.allowShort ?? true;

  let action: 'BUY' | 'SELL' | 'HOLD' = 'HOLD';
  let orderQty = 0;

  if (signal > 0) {
    if (currentPosition <= 0) {
      action = 'BUY';
      const targetQty = lastPrice > 0 ? dep.size_usd / lastPrice : 0;
      orderQty = Math.abs(currentPosition) + targetQty;
    }
  } else if (signal < 0) {
    if (currentPosition > 0) {
      action = 'SELL';
      orderQty = allowShort ? currentPosition + (lastPrice > 0 ? dep.size_usd / lastPrice : 0) : currentPosition;
    } else if (currentPosition === 0 && allowShort) {
      action = 'SELL';
      orderQty = lastPrice > 0 ? dep.size_usd / lastPrice : 0;
    }
  }

  if (action === 'HOLD') {
    const summary = 'Signal=' + signalLabel + ' | position=' + currentPosition + ' | no action';
    updateDeployment(db, dep.id, {
      last_evaluated_at: now,
      last_signal: signalLabel,
      last_eval_summary: summary,
      signal_count_inc: signal !== 0 ? 1 : undefined,
    });
    return { signal, action: 'HOLD', summary };
  }

  const roundedQty = Number(orderQty.toFixed(6));
  if (roundedQty <= 0) {
    const summary = 'Computed qty is zero ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â skipping';
    updateDeployment(db, dep.id, { last_evaluated_at: now, last_signal: signalLabel, last_eval_summary: summary });
    return { signal, action: 'HOLD', summary };
  }

  const clientOrderId = 'strat-' + dep.id.slice(0, 8) + '-' + Date.now();
  const actor = 'strategy:' + dep.name.slice(0, 32);
  const result = await submitOrder({
    clientOrderId,
    symbol: dep.symbol,
    side: action,
    type: 'MARKET',
    qty: roundedQty,
    actor,
  });

  if (result.ok) {
    const summary = 'Signal ' + signalLabel + ' -> ' + action + ' ' + roundedQty + ' ' + dep.symbol + ' accepted';
    updateDeployment(db, dep.id, {
      last_evaluated_at: now,
      last_signal: signalLabel,
      last_signal_at: now,
      last_order_id: clientOrderId,
      last_order_status: result.order.status,
      last_eval_summary: summary,
      signal_count_inc: 1,
      order_count_inc: 1,
      consecutive_rejections_set: 0,
    });
    insertSignal(dep, signalLabel, lastPrice, clientOrderId, result.order.status, summary);
    logAudit({
      category: 'STRATEGY',
      actor,
      action: 'STRATEGY_ORDER_SUBMITTED',
      target: clientOrderId,
      detail: { deploymentId: dep.id, symbol: dep.symbol, side: action, qty: roundedQty, signal: signalLabel },
      outcome: 'OK',
    });
    return { signal, action, orderId: clientOrderId, orderStatus: result.order.status, summary };
  } else {
    const reason = result.error || 'rejected';
    const summary = 'Signal ' + signalLabel + ' -> ' + action + ' ' + roundedQty + ' ' + dep.symbol + ' REJECTED: ' + reason;
    updateDeployment(db, dep.id, {
      last_evaluated_at: now,
      last_signal: signalLabel,
      last_signal_at: now,
      last_order_id: clientOrderId,
      last_order_status: result.order?.status ?? 'REJECTED',
      last_eval_summary: summary,
      signal_count_inc: 1,
      rejection_count_inc: 1,
      consecutive_rejections_inc: 1,
    });
    insertSignal(dep, signalLabel, lastPrice, clientOrderId, 'REJECTED', summary);
    logAudit({
      category: 'STRATEGY',
      actor,
      action: 'STRATEGY_ORDER_REJECTED',
      target: clientOrderId,
      detail: { deploymentId: dep.id, symbol: dep.symbol, side: action, qty: roundedQty, reason },
      outcome: 'REJECTED',
    });

    const row = db.prepare('SELECT consecutive_rejections FROM deployed_strategies WHERE id = ?').get(dep.id) as { consecutive_rejections: number };
    if (row.consecutive_rejections >= 5) {
      db.prepare('UPDATE deployed_strategies SET status = ?, paused_at = ? WHERE id = ?').run('paused', now, dep.id);
      logAudit({
        category: 'STRATEGY',
        actor: 'system',
        action: 'STRATEGY_AUTO_PAUSED',
        target: dep.id.slice(0, 8),
        detail: { reason: 'consecutive rejections >= 5' },
        outcome: 'OK',
      });
    }
    return { signal, action, orderId: clientOrderId, orderStatus: 'REJECTED', summary };
  }
}

export function listDeployments(status?: string): DeployedRow[] {
  const db = getDb();
  if (status) {
    return db.prepare('SELECT * FROM deployed_strategies WHERE status = ? ORDER BY deployed_at DESC').all(status) as unknown as DeployedRow[];
  }
  return db.prepare('SELECT * FROM deployed_strategies ORDER BY deployed_at DESC').all() as unknown as DeployedRow[];
}

export function listActiveDeployments(): DeployedRow[] {
  return listDeployments('active');
}

export async function evaluateAllActive(): Promise<{ evaluated: number; errors: number }> {
  const active = listActiveDeployments();
  let evaluated = 0;
  let errors = 0;
  for (const dep of active) {
    try {
      await evaluateDeployment(dep);
      evaluated++;
    } catch (e) {
      errors++;
      console.warn('[strategy-runner] ' + dep.name + ' eval error:', String(e));
    }
  }
  return { evaluated, errors };
}

export function createDeployment(input: {
  libraryId: string;
  name: string;
  symbol: string;
  tf: string;
  strategyType: StrategyType;
  params: BacktestParams;
  sizeUsd?: number;
  stopLossPct?: number;
  takeProfitPct?: number;
  trailingStopPct?: number;
  backtestStats?: Record<string, unknown> | null;
}): DeployedRow {
  const db = getDb();
  const now = new Date().toISOString();
  const id = 'dep-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  db.prepare(
    'INSERT INTO deployed_strategies (id, library_id, name, symbol, tf, strategy_type, params_json, size_usd, stop_loss_pct, take_profit_pct, trailing_stop_pct, backtest_stats_json, status, created_at, deployed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    id,
    input.libraryId,
    input.name,
    input.symbol,
    input.tf,
    input.strategyType,
    JSON.stringify(input.params),
    input.sizeUsd ?? 1000,
    input.stopLossPct ?? 0,
    input.takeProfitPct ?? 0,
    input.trailingStopPct ?? 0,
    input.backtestStats ? JSON.stringify(input.backtestStats) : null,
    'active',
    now,
    now,
  );
  return db.prepare('SELECT * FROM deployed_strategies WHERE id = ?').get(id) as unknown as DeployedRow;
}