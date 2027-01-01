import { describe, it, expect, beforeEach } from 'vitest';
import { getDb } from '@/server/db';
import { fillOrder } from '@/server/paper-broker';
import { resetDb, seedAccount, nowIso } from '../helpers/db';

function insertApprovedOrder(db: any, id: string, side: 'BUY'|'SELL', type: 'MARKET'|'LIMIT', qty: number, limitPrice: number | null = null): void {
  const now = nowIso();
  db.prepare(
    "INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, status, submitted_at, updated_at) VALUES (?, 'paper-1', 'BTCUSD', ?, ?, ?, ?, 'RISK_APPROVED', ?, ?)"
  ).run(id, side, type, qty, limitPrice, now, now);
}

describe('position lifecycle (v2)', () => {
  beforeEach(() => { resetDb(); seedAccount(); });

  it('fresh BUY opens a long position with side/qty_initial/source set', () => {
    const db = getDb();
    insertApprovedOrder(db, 'pl-1', 'BUY', 'MARKET', 0.001);
    const r = fillOrder({ orderId: 'pl-1', accountId: 'paper-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001, quote: { last: 50000, bid: 49999, ask: 50001 } });
    expect(r.ok).toBe(true);
    const pos = db.prepare("SELECT * FROM positions WHERE account_id=? AND symbol=? AND state IN ('OPEN','PARTIALLY_CLOSED')").get('paper-1', 'BTCUSD') as any;
    expect(pos).toBeTruthy();
    expect(pos.side).toBe('long');
    expect(pos.qty).toBeCloseTo(0.001, 6);
    expect(pos.qty_initial).toBeCloseTo(0.001, 6);
    expect(pos.state).toBe('OPEN');
    expect(pos.source).toBe('paper');
    expect(pos.id).toMatch(/^pos-/);
    const events = db.prepare("SELECT event_type FROM position_events WHERE position_id=?").all(pos.id) as any[];
    expect(events.length).toBe(1);
    expect(events[0].event_type).toBe('opened');
  });

  it('add to existing same-side position — qty grows, avg_price blends', () => {
    const db = getDb();
    insertApprovedOrder(db, 'pl-2a', 'BUY', 'MARKET', 0.001);
    fillOrder({ orderId: 'pl-2a', accountId: 'paper-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001, quote: { last: 50000, bid: 49999, ask: 50001 } });
    insertApprovedOrder(db, 'pl-2b', 'BUY', 'MARKET', 0.001);
    fillOrder({ orderId: 'pl-2b', accountId: 'paper-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001, quote: { last: 60000, bid: 59999, ask: 60001 } });
    const pos = db.prepare("SELECT * FROM positions WHERE account_id=? AND symbol=? AND state IN ('OPEN','PARTIALLY_CLOSED')").get('paper-1', 'BTCUSD') as any;
    expect(pos.qty).toBeCloseTo(0.002, 6);
    expect(pos.qty_initial).toBeCloseTo(0.001, 6); // qty_initial stays at the ORIGINAL open size
    expect(pos.avg_price).toBeGreaterThan(50000);
    expect(pos.avg_price).toBeLessThan(60000);
  });

  it('partial close — qty decreases, state=PARTIALLY_CLOSED, qty_initial unchanged', () => {
    const db = getDb();
    insertApprovedOrder(db, 'pl-3a', 'BUY', 'MARKET', 0.002);
    fillOrder({ orderId: 'pl-3a', accountId: 'paper-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.002, quote: { last: 50000, bid: 49999, ask: 50001 } });
    insertApprovedOrder(db, 'pl-3b', 'SELL', 'MARKET', 0.001);
    const r = fillOrder({ orderId: 'pl-3b', accountId: 'paper-1', symbol: 'BTCUSD', side: 'SELL', type: 'MARKET', qty: 0.001, quote: { last: 55000, bid: 54999, ask: 55001 } });
    expect(r.ok).toBe(true);
    const pos = db.prepare("SELECT * FROM positions WHERE account_id=? AND symbol=?").get('paper-1', 'BTCUSD') as any;
    expect(pos.qty).toBeCloseTo(0.001, 6);
    expect(pos.qty_initial).toBeCloseTo(0.002, 6);
    expect(pos.state).toBe('PARTIALLY_CLOSED');
    const events = db.prepare("SELECT event_type FROM position_events WHERE position_id=? ORDER BY created_at").all(pos.id) as any[];
    expect(events.length).toBe(2);
    expect(events.map(e => e.event_type)).toContain('partial_close');
    const ct = db.prepare("SELECT * FROM closed_trades WHERE account_id=? AND symbol=?").all('paper-1', 'BTCUSD') as any[];
    expect(ct.length).toBe(1);
    expect(ct[0].qty).toBeCloseTo(0.001, 6);
  });

  it('full close — state=CLOSED, qty=0, closed_at set, row NOT deleted', () => {
    const db = getDb();
    insertApprovedOrder(db, 'pl-4a', 'BUY', 'MARKET', 0.001);
    fillOrder({ orderId: 'pl-4a', accountId: 'paper-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001, quote: { last: 50000, bid: 49999, ask: 50001 } });
    const before = db.prepare("SELECT id FROM positions WHERE account_id=? AND symbol=?").get('paper-1', 'BTCUSD') as any;
    insertApprovedOrder(db, 'pl-4b', 'SELL', 'MARKET', 0.001);
    fillOrder({ orderId: 'pl-4b', accountId: 'paper-1', symbol: 'BTCUSD', side: 'SELL', type: 'MARKET', qty: 0.001, quote: { last: 55000, bid: 54999, ask: 55001 } });
    const pos = db.prepare("SELECT * FROM positions WHERE id=?").get(before.id) as any;
    expect(pos).toBeTruthy();
    expect(pos.state).toBe('CLOSED');
    expect(pos.qty).toBe(0);
    expect(pos.closed_at).toBeTruthy();
    expect(pos.close_reason).toBe('full_close');
  });

  it('reversal — old CLOSED(reversal), new OPEN opposite side with residual qty', () => {
    const db = getDb();
    insertApprovedOrder(db, 'pl-5a', 'BUY', 'MARKET', 0.001);
    fillOrder({ orderId: 'pl-5a', accountId: 'paper-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001, quote: { last: 50000, bid: 49999, ask: 50001 } });
    const old = db.prepare("SELECT id FROM positions WHERE account_id=? AND symbol=? AND state='OPEN'").get('paper-1', 'BTCUSD') as any;
    insertApprovedOrder(db, 'pl-5b', 'SELL', 'MARKET', 0.002);
    fillOrder({ orderId: 'pl-5b', accountId: 'paper-1', symbol: 'BTCUSD', side: 'SELL', type: 'MARKET', qty: 0.002, quote: { last: 55000, bid: 54999, ask: 55001 } });
    const oldAfter = db.prepare("SELECT * FROM positions WHERE id=?").get(old.id) as any;
    expect(oldAfter.state).toBe('CLOSED');
    expect(oldAfter.close_reason).toBe('reversal');
    expect(oldAfter.qty).toBe(0);
    const newOpen = db.prepare("SELECT * FROM positions WHERE account_id=? AND symbol=? AND state='OPEN'").get('paper-1', 'BTCUSD') as any;
    expect(newOpen).toBeTruthy();
    expect(newOpen.id).not.toBe(old.id);
    expect(newOpen.side).toBe('short');
    expect(newOpen.qty).toBeCloseTo(0.001, 6);
  });
});