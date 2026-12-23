import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/server/auth';
import { getCandles, getOrderBook } from '@/lib/adapters/registry';
import type { Candle } from '@/lib/adapters/types';
import {
  sma, rsi, macd, bollinger, atr, returnsOf,
  stdev, skewness, kurtosis, correlation, zScore, annualizedVol, mean,
} from '@/lib/quant';

export const dynamic = 'force-dynamic';

const BASKET = ['BTCUSD', 'ETHUSD', 'SPX', 'NDX', 'EURUSD', 'XAUUSD', 'WTI', 'VIX'];

type AssetSnap = {
  symbol: string;
  last: number;
  changePct: number;
  rsi14: number;
  macdHist: number;
  macdHistPct: number;
  atrPct: number;
  vol20: number;
  volRatio: number;
  zRet: number;
  zVol: number;
  trend: 'TRENDING_UP' | 'TRENDING_DOWN' | 'RANGE' | 'HIGH_VOLATILITY';
  source: string;
  bars: number;
};

async function buildSnap(symbol: string): Promise<AssetSnap | null> {
  const res = await getCandles(symbol, '1h', 200);
  if (!res.ok || !res.data || res.data.length < 30) return null;
  const candles: Candle[] = res.data;
  const closes = candles.map((c) => c.c);
  const vols = candles.map((c) => c.v);
  const rets = returnsOf(closes);
  const last = closes[closes.length - 1];
  const prev = closes[closes.length - 2] ?? last;
  const changePct = prev > 0 ? ((last - prev) / prev) * 100 : 0;
  const r = rsi(closes, 14);
  const rLast = r[r.length - 1] ?? 50;
  const m = macd(closes);
  const mHist = m.hist[m.hist.length - 1] ?? 0;
  const macdHistPct = last > 0 ? (mHist / last) * 100 : 0;
  const a = atr(candles, 14);
  const aLast = a[a.length - 1] ?? 0;
  const atrPct = last > 0 ? (aLast / last) * 100 : 0;
  const vol20 = annualizedVol(rets.slice(-60), 8760) * 100;
  const recentVol = stdev(rets.slice(-10));
  const baseVol = stdev(rets.slice(-60));
  const volRatio = baseVol > 0 ? recentVol / baseVol : 1;
  const zRet = zScore(rets.slice(-60), rets[rets.length - 1]);
  const zVol = zScore(vols.slice(-60), vols[vols.length - 1]);
  const s20 = sma(closes, 20);
  const s50 = sma(closes, 50);
  const f20 = s20[s20.length - 1];
  const f50 = s50[s50.length - 1];
  let trend: AssetSnap['trend'] = 'RANGE';
  if (atrPct > 3.5 && volRatio > 1.4) trend = 'HIGH_VOLATILITY';
  else if (f20 != null && f50 != null && f20 > f50 && rLast > 50) trend = 'TRENDING_UP';
  else if (f20 != null && f50 != null && f20 < f50 && rLast < 50) trend = 'TRENDING_DOWN';
  return {
    symbol,
    last,
    changePct,
    rsi14: rLast,
    macdHist: mHist,
    macdHistPct,
    atrPct,
    vol20,
    volRatio,
    zRet,
    zVol,
    trend,
    source: res.provenance.source,
    bars: candles.length,
  };
}

export async function GET(req: NextRequest) {
  const _auth = requireAuth(req);
  if (!_auth.ok) return _auth.error;
  try {
    const snapsRaw = await Promise.all(BASKET.map((s) => buildSnap(s)));
    const snaps = snapsRaw.filter((x): x is AssetSnap => x != null);
    if (snaps.length === 0) {
      return NextResponse.json({ ok: false, error: 'No live market data available for basket.' }, { status: 503 });
    }

    // Timestamp-aligned hourly return maps for true cross-asset correlation
    const retMaps = new Map<string, Map<number, number>>();
    for (const sym of BASKET) {
      const res = await getCandles(sym, '1h', 200);
      if (res.ok && res.data && res.data.length > 30) {
        const candles = res.data;
        const map = new Map<number, number>();
        for (let i = 1; i < candles.length; i++) {
          const prev = candles[i - 1].c;
          if (prev > 0) {
            const bucket = Math.floor(candles[i].t / 3600000) * 3600000;
            map.set(bucket, (candles[i].c - prev) / prev);
          }
        }
        retMaps.set(sym, map);
      }
    }
    const corrSymbols = Array.from(retMaps.keys());
    const corrMatrix: Array<{ row: string; values: Record<string, number> }> = [];
    let totalCommon = 0;
    let pairCount = 0;
    for (const a of corrSymbols) {
      const values: Record<string, number> = {};
      const mapA = retMaps.get(a)!;
      for (const b of corrSymbols) {
        if (a === b) { values[b] = 1; continue; }
        const mapB = retMaps.get(b)!;
        const xs: number[] = [];
        const ys: number[] = [];
        const smaller = mapA.size <= mapB.size ? mapA : mapB;
        const larger = mapA.size <= mapB.size ? mapB : mapA;
        const swapped = mapA.size > mapB.size;
        for (const [k, v] of smaller) {
          const other = larger.get(k);
          if (other != null) {
            if (swapped) { xs.push(other); ys.push(v); } else { xs.push(v); ys.push(other); }
          }
        }
        totalCommon += xs.length;
        pairCount++;
        const c = xs.length >= 10 ? correlation(xs, ys) : 0;
        values[b] = Number(c.toFixed(2));
      }
      corrMatrix.push({ row: a, values });
    }
    const avgCommonBars = pairCount > 0 ? totalCommon / pairCount : 0;

    // Order book liquidity for BTCUSD
    let spreadBps = 0;
    let depthImbalance = 0;
    let bidLevels = 0;
    const ob = await getOrderBook('BTCUSD', 20);
    if (ob.ok && ob.data) {
      const bestBid = ob.data.bids[0]?.price ?? 0;
      const bestAsk = ob.data.asks[0]?.price ?? 0;
      const mid = (bestBid + bestAsk) / 2;
      spreadBps = mid > 0 ? ((bestAsk - bestBid) / mid) * 10000 : 0;
      const bidSize = ob.data.bids.reduce((s, l) => s + l.size, 0);
      const askSize = ob.data.asks.reduce((s, l) => s + l.size, 0);
      depthImbalance = bidSize + askSize > 0 ? (bidSize - askSize) / (bidSize + askSize) : 0;
      bidLevels = ob.data.bids.length;
    }

    const bullCount = snaps.filter((s) => s.trend === 'TRENDING_UP').length;
    const bearCount = snaps.filter((s) => s.trend === 'TRENDING_DOWN').length;
    const highVolCount = snaps.filter((s) => s.trend === 'HIGH_VOLATILITY').length;
    const rangeCount = snaps.length - bullCount - bearCount - highVolCount;
    const breadthPct = (bullCount / snaps.length) * 100;

    let overallRegime = 'RANGE / MIXED';
    if (highVolCount >= 2) overallRegime = 'HIGH VOLATILITY / STRESS';
    else if (bullCount > snaps.length / 2) overallRegime = 'RISK-ON TRENDING UP';
    else if (bearCount > snaps.length / 2) overallRegime = 'RISK-OFF TRENDING DOWN';

    const avgVol20 = mean(snaps.map((s) => s.vol20));
    const avgAtrPct = mean(snaps.map((s) => s.atrPct));
    const avgRsi = mean(snaps.map((s) => s.rsi14));
    const avgMacdPct = mean(snaps.map((s) => s.macdHistPct));
    const minBars = Math.min(...snaps.map((s) => s.bars));

    const vixSnap = snaps.find((s) => s.symbol === 'VIX');
    const vixLevel = vixSnap ? vixSnap.last : null;

    const dominantCount = Math.max(bullCount, bearCount, rangeCount, highVolCount);
    const regimeConfidence = Math.min(90, Math.max(35, Math.round(40 + (dominantCount / snaps.length) * 35 + Math.min(10, snaps.length))));
    const globalMacroConf = Math.min(88, Math.round(45 + Math.abs(breadthPct - 50) * 0.5 + snaps.length * 2));

    const techSignal = avgMacdPct > 0 && avgRsi > 52 ? 'BULLISH' : avgMacdPct < 0 && avgRsi < 48 ? 'BEARISH' : 'NEUTRAL';
    const quantSignal = avgRsi > 65 ? 'OVERBOUGHT_MEAN_REVERSION' : avgRsi < 35 ? 'OVERSOLD_MEAN_REVERSION' : 'NEUTRAL';
    const volSignal = highVolCount >= 2 ? 'ELEVATED_RISK' : 'CONTAINED';
    const conflicts: Array<{ pair: string; detail: string }> = [];
    if (techSignal === 'BULLISH' && quantSignal === 'OVERBOUGHT_MEAN_REVERSION') {
      conflicts.push({ pair: 'Technical vs Quantitative', detail: 'Technical momentum is positive while RSI/quant mean-reversion flags overbought conditions.' });
    }
    if (techSignal === 'BEARISH' && quantSignal === 'OVERSOLD_MEAN_REVERSION') {
      conflicts.push({ pair: 'Technical vs Quantitative', detail: 'Technical trend is negative while RSI/quant flags oversold bounce risk.' });
    }
    if (techSignal !== 'NEUTRAL' && volSignal === 'ELEVATED_RISK') {
      conflicts.push({ pair: 'Directional vs Volatility', detail: 'Directional signal present but volatility regime is elevated; position sizing should be reduced.' });
    }
    if (conflicts.length === 0) {
      conflicts.push({ pair: 'All models aligned', detail: 'No material conflict detected across technical, quantitative and volatility engines in the current window.' });
    }

    const anomalies: Array<{ symbol: string; kind: string; z: number; detail: string }> = [];
    for (const s of snaps) {
      if (Math.abs(s.zRet) > 1.5) {
        anomalies.push({
          symbol: s.symbol,
          kind: 'RETURN_OUTLIER',
          z: Number(s.zRet.toFixed(2)),
          detail: 'Latest hourly return deviates by ' + s.zRet.toFixed(2) + ' sigma from 60-bar distribution.',
        });
      }
      if (Math.abs(s.zVol) > 2) {
        anomalies.push({
          symbol: s.symbol,
          kind: 'VOLUME_OUTLIER',
          z: Number(s.zVol.toFixed(2)),
          detail: 'Latest bar volume is ' + s.zVol.toFixed(2) + ' sigma above rolling mean.',
        });
      }
    }

    const calibration: Array<{ symbol: string; bias: string; probUp: number; hitRatePct: number; horizon: string }> = [];
    for (const s of snaps.slice(0, 6)) {
      const res = await getCandles(s.symbol, '1h', 200);
      if (!res.ok || !res.data || res.data.length < 80) continue;
      const closes = res.data.map((c) => c.c);
      let hits = 0;
      let total = 0;
      for (let i = 60; i < closes.length - 1; i++) {
        const mom = closes[i] - closes[i - 5];
        const next = closes[i + 1] - closes[i];
        if (mom !== 0 && next !== 0) {
          total++;
          if ((mom > 0 && next > 0) || (mom < 0 && next < 0)) hits++;
        }
      }
      const hitRate = total > 0 ? (hits / total) * 100 : 50;
      const bias = s.trend === 'TRENDING_UP' ? 'BULLISH_BIAS' : s.trend === 'TRENDING_DOWN' ? 'BEARISH_BIAS' : 'NEUTRAL';
      const probUp = bias === 'BULLISH_BIAS' ? Math.min(85, 50 + hitRate / 5) : bias === 'BEARISH_BIAS' ? Math.max(15, 50 - hitRate / 5) : 50;
      calibration.push({
        symbol: s.symbol,
        bias,
        probUp: Number(probUp.toFixed(1)),
        hitRatePct: Number(hitRate.toFixed(1)),
        horizon: 'next 1h bar (momentum baseline)',
      });
    }

    const btcSnap = snaps.find((s) => s.symbol === 'BTCUSD');
    const ethSnap = snaps.find((s) => s.symbol === 'ETHUSD');
    const btcMom = btcSnap ? btcSnap.changePct : 0;
    const ethMom = ethSnap ? ethSnap.changePct : 0;
    const vixInverse = vixLevel != null ? ((20 - vixLevel) / 20) * 100 : 0;
    const sentimentScore = (breadthPct - 50) * 0.6 + (btcMom + ethMom) * 5 + vixInverse * 0.2;
    const sentimentLabel = sentimentScore > 8 ? 'constructive / risk-seeking' : sentimentScore < -8 ? 'defensive / risk-averse' : 'balanced';
    const sentimentInputs = (btcSnap ? 1 : 0) + (ethSnap ? 1 : 0) + (vixLevel != null ? 1 : 0) + (snaps.length > 0 ? 1 : 0);
    const sentimentConf = Math.min(60, Math.round(35 + (sentimentInputs / 4) * 20 + Math.min(5, Math.abs(sentimentScore) / 5)));

    const techAgree = snaps.filter((s) => (avgRsi >= 50 ? s.rsi14 >= 50 : s.rsi14 < 50)).length;
    const techConf = Math.min(85, Math.round(40 + (techAgree / snaps.length) * 30 + Math.min(15, minBars / 10)));
    const quantConf = Math.min(85, Math.round(50 + snaps.length * 2.5 + Math.min(10, minBars / 30)));
    const volConf = Math.min(85, Math.round(50 + (highVolCount > 0 ? 10 : 5) + (vixLevel != null ? 10 : 0) + Math.min(10, snaps.length)));
    const liqConf = ob.ok ? Math.min(82, Math.round(55 + Math.min(12, Math.max(0, 20 - spreadBps)) + (bidLevels >= 10 ? 8 : 4))) : 30;
    const avgHit = calibration.length > 0 ? mean(calibration.map((c) => c.hitRatePct)) : 50;
    const predConf = Math.min(75, Math.round(45 + Math.min(20, Math.abs(avgHit - 50) * 0.6) + Math.min(10, calibration.length * 1.5)));
    const riskConf = Math.min(85, Math.round(45 + corrSymbols.length * 2 + Math.min(15, avgCommonBars / 4)));
    const strategyConf = Math.min(85, Math.round(40 + (dominantCount / snaps.length) * 40 + (highVolCount > 0 ? 5 : 0)));

    const nowIso = new Date().toISOString();
    const sources = Array.from(new Set(snaps.map((s) => s.source)));

    const engines = [
      {
        id: 'global-macro',
        name: 'Global Macro Intelligence',
        status: 'online' as const,
        latestAnalysis: 'Cross-asset risk proxy: ' + (breadthPct > 55 ? 'risk-on' : breadthPct < 45 ? 'risk-off' : 'mixed') + '. Breadth ' + breadthPct.toFixed(0) + '% bullish (' + bullCount + ' up / ' + bearCount + ' down / ' + rangeCount + ' range across ' + snaps.length + ' assets). VIX ' + (vixLevel != null ? vixLevel.toFixed(2) : 'n/a') + '.',
        confidence: globalMacroConf,
        modelVersion: 'macro-proxy-1.0',
        evidence: [
          'Equity indices SPX/NDX trend: ' + (snaps.find((s) => s.symbol === 'SPX')?.trend ?? 'n/a') + ' / ' + (snaps.find((s) => s.symbol === 'NDX')?.trend ?? 'n/a'),
          'Gold XAUUSD trend: ' + (snaps.find((s) => s.symbol === 'XAUUSD')?.trend ?? 'n/a'),
          'BTC/ETH trend: ' + (snaps.find((s) => s.symbol === 'BTCUSD')?.trend ?? 'n/a') + ' / ' + (snaps.find((s) => s.symbol === 'ETHUSD')?.trend ?? 'n/a'),
        ],
        limitations: 'Macro proxy computed from live market prices only. No live macro calendar, GDP/CPI/PMI feeds connected in Phase 1-2.',
      },
      {
        id: 'economic',
        name: 'Economic Intelligence',
        status: 'unavailable' as const,
        latestAnalysis: 'No live macroeconomic release feed connected. Economic calendar, consensus, actual vs forecast, and central-bank scheduling cannot be ingested.',
        confidence: 0,
        modelVersion: 'econ-adapter-missing',
        evidence: ['Adapter status: not configured', 'Phase 5 requires licensed macro-calendar vendor'],
        limitations: 'Unavailable until economic data adapter is connected with timestamped provenance.',
      },
      {
        id: 'news',
        name: 'News Intelligence',
        status: 'unavailable' as const,
        latestAnalysis: 'No live newswire adapter connected. Breaking-news ingestion, entity tagging and sentiment extraction are not operational.',
        confidence: 0,
        modelVersion: 'news-adapter-missing',
        evidence: ['Adapter status: not configured', 'Requires licensed news wire API'],
        limitations: 'Unavailable until news wire adapter is connected.',
      },
      {
        id: 'sentiment',
        name: 'Sentiment Intelligence',
        status: 'degraded' as const,
        latestAnalysis: 'Market-implied sentiment proxy: score ' + sentimentScore.toFixed(1) + ' -> ' + sentimentLabel + '. Inputs: breadth ' + breadthPct.toFixed(1) + '%, BTC 1h ' + btcMom.toFixed(2) + '%, ETH 1h ' + ethMom.toFixed(2) + '%, VIX ' + (vixLevel != null ? vixLevel.toFixed(2) : 'n/a') + '.',
        confidence: sentimentConf,
        modelVersion: 'sentiment-proxy-1.0',
        evidence: [
          'Sentiment score: ' + sentimentScore.toFixed(1) + ' (thresholds +/-8)',
          'BTC 1h change: ' + btcMom.toFixed(2) + '%',
          'ETH 1h change: ' + ethMom.toFixed(2) + '%',
          'VIX level: ' + (vixLevel != null ? vixLevel.toFixed(2) : 'n/a'),
          'Basket breadth: ' + breadthPct.toFixed(1) + '% bullish',
        ],
        limitations: 'Proxy derived from price/vol only. No social media, options skew or fund-flow feed connected.',
      },
      {
        id: 'technical',
        name: 'Technical Intelligence',
        status: 'online' as const,
        latestAnalysis: 'Basket technical composite: ' + techSignal + '. Average RSI(14) ' + avgRsi.toFixed(1) + ', average normalized MACD hist ' + avgMacdPct.toFixed(3) + '% of price.',
        confidence: techConf,
        modelVersion: 'tech-indicators-1.0',
        evidence: snaps.slice(0, 5).map((s) => s.symbol + ' RSI ' + s.rsi14.toFixed(1) + ', ATR ' + s.atrPct.toFixed(2) + '%, MACD% ' + s.macdHistPct.toFixed(3)),
        limitations: 'Computed on 1h bars from public adapters. Technical analysis is probabilistic; not predictive guarantee.',
      },
      {
        id: 'quantitative',
        name: 'Quantitative Intelligence',
        status: 'online' as const,
        latestAnalysis: 'Cross-sectional dispersion and distribution stats computed over rolling 60-bar window across ' + snaps.length + ' assets. Average annualized vol20 ' + avgVol20.toFixed(1) + '%.',
        confidence: quantConf,
        modelVersion: 'quant-stats-1.0',
        evidence: [
          'Mean ATR% ' + avgAtrPct.toFixed(2),
          'Basket symbols analysed: ' + snaps.map((s) => s.symbol).join(', '),
          'Minimum bars in basket: ' + minBars,
        ],
        limitations: 'No order-flow microstructure or proprietary factor model connected.',
      },
      {
        id: 'liquidity',
        name: 'Liquidity Intelligence',
        status: ob.ok ? ('online' as const) : ('degraded' as const),
        latestAnalysis: ob.ok
          ? 'BTCUSD top-of-book spread ' + spreadBps.toFixed(2) + ' bps, depth imbalance ' + (depthImbalance * 100).toFixed(1) + '% (' + (depthImbalance > 0 ? 'bid-heavy' : 'ask-heavy') + ').'
          : 'No live L2 order book available for current symbol. Volume proxy only.',
        confidence: liqConf,
        modelVersion: 'liquidity-l2-1.0',
        evidence: [
          'Order book source: ' + (ob.ok ? ob.provenance.source : 'unavailable'),
          'Depth levels requested: 20',
          'Bid levels received: ' + bidLevels,
        ],
        limitations: 'L2 depth currently available for crypto via Binance; non-crypto uses volume proxy only.',
      },
      {
        id: 'volatility',
        name: 'Volatility Intelligence',
        status: 'online' as const,
        latestAnalysis: 'Volatility regime: ' + (highVolCount >= 2 ? 'ELEVATED' : 'CONTAINED') + '. Average annualized vol20 ' + avgVol20.toFixed(1) + '%; high-volatility assets: ' + highVolCount + ' of ' + snaps.length + '.',
        confidence: volConf,
        modelVersion: 'vol-regime-1.0',
        evidence: [
          'VIX: ' + (vixLevel != null ? vixLevel.toFixed(2) : 'n/a'),
          'Average ATR%: ' + avgAtrPct.toFixed(2),
        ],
        limitations: 'Realized volatility from bar data; options-implied vol surface not connected. For VIX, vol20 measures realized volatility of the VIX index price itself, not SPX implied volatility.',
      },
      {
        id: 'prediction',
        name: 'Prediction Engine',
        status: 'online' as const,
        latestAnalysis: 'Probabilistic next-hour directional bias across top liquid symbols. Momentum baseline hit rate calibrated on rolling history; output is probabilistic, not guaranteed.',
        confidence: predConf,
        modelVersion: 'pred-momentum-prob-1.0',
        evidence: calibration.slice(0, 4).map((c) => c.symbol + ': ' + c.bias + ' (P_up ' + c.probUp + '%, baseline hit ' + c.hitRatePct + '%)'),
        limitations: 'Baseline momentum probability model only. No trained ML ensemble connected yet; treat as probabilistic assessment.',
      },
      {
        id: 'portfolio',
        name: 'Portfolio Intelligence',
        status: 'unavailable' as const,
        latestAnalysis: 'No portfolio or account is connected. Portfolio-level P&L attribution, factor exposure and position-level risk cannot be computed.',
        confidence: 0,
        modelVersion: 'portfolio-adapter-missing',
        evidence: ['Account binding: none', 'Positions: 0'],
        limitations: 'Requires account/portfolio service in Phase 5.',
      },
      {
        id: 'risk',
        name: 'Risk Intelligence',
        status: 'online' as const,
        latestAnalysis: 'Cross-asset pairwise timestamp-aligned correlation computed over common hourly buckets (' + avgCommonBars.toFixed(0) + ' avg common bars/pair). Regime: ' + overallRegime + '.',
        confidence: riskConf,
        modelVersion: 'risk-matrix-1.0',
        evidence: [
          'Symbols with return series: ' + corrSymbols.join(', '),
          'Avg common aligned bars per pair: ' + avgCommonBars.toFixed(0),
        ],
        limitations: 'Market-level risk proxy only. No account equity, margin or open-position risk until portfolio service exists.',
      },
      {
        id: 'strategy',
        name: 'Strategy Intelligence',
        status: 'online' as const,
        latestAnalysis: overallRegime.includes('VOLATILITY')
          ? 'Regime favours volatility-aware breakouts and tight risk controls; mean-reversion risk elevated.'
          : overallRegime.includes('TRENDING')
            ? 'Regime favours trend-following and momentum crossover families; mean-reversion less reliable.'
            : 'Regime is range/mixed; mean-reversion and band strategies may suit, but confirm out-of-sample.',
        confidence: strategyConf,
        modelVersion: 'strategy-regime-1.0',
        evidence: [
          'Breadth: ' + bullCount + ' up, ' + bearCount + ' down, ' + rangeCount + ' range, ' + highVolCount + ' high-vol',
          'Recommended test families: ' + (overallRegime.includes('TRENDING') ? 'SMA/EMA cross, MACD trend, Donchian' : 'RSI reversion, Bollinger bands'),
        ],
        limitations: 'Regime recommendation is qualitative; must be validated in Strategy Lab backtests with transaction costs.',
      },
    ];

    return NextResponse.json({
      ok: true,
      data: {
        regime: {
          overall: overallRegime,
          breadthPct: Number(breadthPct.toFixed(1)),
          bullCount,
          bearCount,
          rangeCount,
          highVolCount,
          avgVol20: Number(avgVol20.toFixed(1)),
          avgAtrPct: Number(avgAtrPct.toFixed(2)),
          avgRsi: Number(avgRsi.toFixed(1)),
          vixLevel: vixLevel != null ? Number(vixLevel.toFixed(2)) : null,
          confidence: regimeConfidence,
        },
        engines,
        snaps,
        corrMatrix,
        anomalies,
        conflicts,
        calibration,
      },
      provenance: {
        kind: 'live',
        source: sources.join(' / '),
        note: 'Computed server-side from live market adapters; engines without feed report unavailable/degraded honestly. Correlation is pairwise timestamp-aligned; composite MACD is normalized by price.',
      },
      asOf: nowIso,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}