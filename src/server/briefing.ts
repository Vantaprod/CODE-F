import { getDb } from './db';
import { getQuote } from '@/lib/adapters/registry';
import { createNotification } from './notifications';

export type BriefingMarket = { symbol: string; last: number; change_pct: number; source: string };

export type BriefingContent = {
  regime: { overall: string; breadth_pct: number; high_vol_count: number };
  market: BriefingMarket[];
  account: { cash: number; realized_pnl: number; positions_count: number; peak_equity: number };
  activity: {
    orders_total: number;
    orders_filled: number;
    orders_rejected: number;
    orders_cancelled: number;
    audit_count: number;
    notifications_count: number;
  };
  highlights: string[];
  risks: string[];
};

export type Briefing = {
  id: string;
  generated_at: string;
  period_start: string;
  period_end: string;
  title: string;
  summary: string;
  content: BriefingContent;
};

export type BriefingSummary = {
  id: string;
  generated_at: string;
  period_start: string;
  period_end: string;
  title: string;
  summary: string;
};

const WATCH_SYMBOLS = ['SPX', 'NDX', 'VIX', 'EURUSD', 'XAUUSD', 'BTCUSD', 'ETHUSD', 'WTI'];

export async function generateWeeklyBriefing(opts?: { createNotification?: boolean }): Promise<Briefing> {
  const db = getDb();
  const now = new Date();
  const periodEnd = now.toISOString();
  const periodStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const acct = db.prepare('SELECT * FROM accounts WHERE id = ?').get('paper-1') as any;
  const positions = db.prepare("SELECT symbol, qty, avg_price FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED')").all('paper-1') as any[];

  const auditCount = (db.prepare('SELECT COUNT(*) AS c FROM audit_log WHERE timestamp >= ?').get(periodStart) as { c: number }).c;
  const ordersSubmitted = (db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE timestamp >= ? AND action = 'ORDER_SUBMITTED'").get(periodStart) as { c: number }).c;
  const ordersFilled = (db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE timestamp >= ? AND action = 'ORDER_FILLED'").get(periodStart) as { c: number }).c;
  const ordersRejected = (db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE timestamp >= ? AND (action = 'RISK_REJECTED' OR action = 'ORDER_CANCEL_REJECTED' OR action = 'BROKER_REJECTED')").get(periodStart) as { c: number }).c;
  const ordersCancelled = (db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE timestamp >= ? AND action = 'ORDER_CANCELLED'").get(periodStart) as { c: number }).c;
  const notifCount = (db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE timestamp >= ?').get(periodStart) as { c: number }).c;

  const market: BriefingMarket[] = [];
  let bullCount = 0;
  let highVol = 0;
  await Promise.all(WATCH_SYMBOLS.map(async (sym) => {
    try {
      const r = await getQuote(sym);
      if (r.ok && r.data) {
        market.push({ symbol: sym, last: r.data.last, change_pct: r.data.changePct, source: r.provenance.source });
        if (r.data.changePct > 0) bullCount++;
        if (Math.abs(r.data.changePct) > 3) highVol++;
      }
    } catch {}
  }));
  market.sort((a, b) => WATCH_SYMBOLS.indexOf(a.symbol) - WATCH_SYMBOLS.indexOf(b.symbol));

  const breadth = market.length > 0 ? (bullCount / market.length) * 100 : 50;
  const regime = highVol >= 2 ? 'HIGH VOLATILITY' : breadth > 60 ? 'RISK-ON' : breadth < 40 ? 'RISK-OFF' : 'MIXED';

  let positionsValue = 0;
  if (positions.length > 0) {
    await Promise.all(positions.map(async (p) => {
      try {
        const r = await getQuote(p.symbol);
        const mark = r.ok && r.data ? r.data.last : p.avg_price;
        positionsValue += p.qty * mark;
      } catch {
        positionsValue += p.qty * p.avg_price;
      }
    }));
  }
  const cash = acct?.cash ?? 0;
  const equity = cash + positionsValue;

  const highlights: string[] = [];
  highlights.push(`${ordersSubmitted} order(s) submitted  -  ${ordersFilled} filled, ${ordersRejected} rejected, ${ordersCancelled} cancelled`);
  if (acct) {
    const pnl = acct.realized_pnl ?? 0;
    highlights.push(`Paper account  -  cash $${cash.toFixed(2)}, realised P&L ${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)}, ${positions.length} open position(s)`);
    highlights.push(`Estimated equity $${equity.toFixed(2)} (cash + live marks)`);
  }
  if (notifCount > 0) highlights.push(`${notifCount} notification(s) generated in the last 7 days`);
  const biggest = market.slice().sort((a, b) => Math.abs(b.change_pct) - Math.abs(a.change_pct))[0];
  if (biggest) highlights.push(`Largest weekly move  -  ${biggest.symbol} ${biggest.change_pct >= 0 ? '+' : ''}${biggest.change_pct.toFixed(2)}%`);

  const risks: string[] = [];
  if (highVol >= 2) risks.push(`${highVol} asset(s) moved more than 3%  -  elevated volatility regime`);
  const vix = market.find((m) => m.symbol === 'VIX');
  if (vix && vix.last > 20) risks.push(`VIX at ${vix.last.toFixed(2)}  -  above 20`);
  if (acct && acct.peak_equity > 0) {
    const dd = ((acct.peak_equity - equity) / acct.peak_equity) * 100;
    if (dd > 10) risks.push(`Drawdown ${dd.toFixed(1)}% from peak equity $${acct.peak_equity.toFixed(2)}`);
  }
  if (ordersRejected > ordersFilled && ordersRejected > 0) {
    risks.push(`Rejections outnumber fills this week (${ordersRejected} rejections vs ${ordersFilled} fills)`);
  }
  if (risks.length === 0) risks.push('No material risk flags in the current window');

  const title = `Weekly Global Briefing  -  ${now.toISOString().slice(0, 10)}`;
  const summary =
    `${regime} regime  |  ${market.length} instruments  |  ${ordersFilled}/${ordersSubmitted} orders filled  |  cash $${cash.toFixed(2)}  |  realised P&L ${(acct?.realized_pnl ?? 0) >= 0 ? '+' : ''}$${(acct?.realized_pnl ?? 0).toFixed(2)}`;

  const content: BriefingContent = {
    regime: { overall: regime, breadth_pct: Number(breadth.toFixed(1)), high_vol_count: highVol },
    market,
    account: { cash, realized_pnl: acct?.realized_pnl ?? 0, positions_count: positions.length, peak_equity: acct?.peak_equity ?? 0 },
    activity: { orders_total: ordersSubmitted, orders_filled: ordersFilled, orders_rejected: ordersRejected, orders_cancelled: ordersCancelled, audit_count: auditCount, notifications_count: notifCount },
    highlights,
    risks,
  };

  const id = 'brief-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  db.prepare(`INSERT INTO briefings (id, generated_at, period_start, period_end, title, summary, content_json) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, periodEnd, periodStart, periodEnd, title, summary, JSON.stringify(content));

  if (opts?.createNotification !== false) {
    try {
      await createNotification({
        category: 'weekly-briefing',
        severity: 'info',
        headline: title,
        detail: summary + '  -  highlights: ' + highlights.slice(0, 2).join('  |  '),
        source: 'briefing',
      });
    } catch (e) {
      console.warn('[briefing] notification failed:', e);
    }
  }

  return { id, generated_at: periodEnd, period_start: periodStart, period_end: periodEnd, title, summary, content };
}

export function listBriefings(limit = 10): BriefingSummary[] {
  const db = getDb();
  const rows = db.prepare('SELECT id, generated_at, period_start, period_end, title, summary FROM briefings ORDER BY generated_at DESC LIMIT ?').all(limit) as any[];
  return rows.map((r) => ({ id: r.id, generated_at: r.generated_at, period_start: r.period_start, period_end: r.period_end, title: r.title, summary: r.summary }));
}

export function getLatestBriefing(): Briefing | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM briefings ORDER BY generated_at DESC LIMIT 1').get() as any;
  if (!row) return null;
  return { id: row.id, generated_at: row.generated_at, period_start: row.period_start, period_end: row.period_end, title: row.title, summary: row.summary, content: JSON.parse(row.content_json) as BriefingContent };
}