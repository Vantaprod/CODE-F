import { describe, it, expect, beforeEach, vi } from 'vitest';

let mockPrice = 50000;
vi.mock('@/lib/adapters/registry', () => ({
  getQuote: vi.fn().mockImplementation(async () => ({
    ok: true,
    data: { symbol: 'BTCUSD', last: mockPrice, bid: mockPrice - 1, ask: mockPrice + 1, change: 0, changePct: 0 },
    provenance: { kind: 'live', source: 'test' },
    asOf: new Date().toISOString(),
  })),
}));

import { getDb } from '@/server/db';
import { submitOrder, scanPendingOrders, ensureOrdersSchema } from '@/server/orders';
import { resetDb, seedAccount } from '../helpers/db';

describe('OCO bracket baseline', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    mockPrice = 50000;
    ensureOrdersSchema();
  });

  it('bracket entry creates entry + SL + TP with matching oco_group_id', async () => {
    const db = getDb();
    const r = await submitOrder({
      clientOrderId: 'brk-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001,
      stopLoss: 40000, takeProfit: 60000,
    });
    expect(r.ok).toBe(true);
    const entry = db.prepare('SELECT oco_group_id, oco_role FROM orders WHERE id=?').get('brk-1') as any;
    expect(entry.oco_group_id).toBeTruthy();
    expect(entry.oco_role).toBe('entry');
    const exits = db.prepare("SELECT type, oco_role, status FROM orders WHERE oco_group_id=? AND oco_role != 'entry' ORDER BY oco_role").all(entry.oco_group_id) as any[];
    expect(exits.length).toBe(2);
    const sl = exits.find((e: any) => e.oco_role === 'stop_loss');
    const tp = exits.find((e: any) => e.oco_role === 'take_profit');
    expect(sl.type).toBe('STOP');
    expect(tp.type).toBe('LIMIT');
    expect(sl.status).toBe('OPEN');
    expect(tp.status).toBe('OPEN');
  });

  it('SL fires -> TP is cancelled (OCO sibling)', async () => {
    const db = getDb();
    const r = await submitOrder({
      clientOrderId: 'brk-2', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001,
      stopLoss: 60000, takeProfit: 70000,
    });
    expect(r.ok).toBe(true);
    const grp = (db.prepare('SELECT oco_group_id FROM orders WHERE id=?').get('brk-2') as any).oco_group_id;
    mockPrice = 50000;
    await scanPendingOrders();
    const tpRow = db.prepare("SELECT status, status_reason FROM orders WHERE oco_group_id=? AND oco_role='take_profit'").get(grp) as any;
    expect(tpRow.status).toBe('CANCELLED');
    expect(tpRow.status_reason).toContain('OCO sibling');
  });

  it('entry STOP not triggered -> exits WAITING_FOR_ENTRY -> on trigger -> OPEN', async () => {
    const db = getDb();
    const r = await submitOrder({
      clientOrderId: 'brk-3', symbol: 'BTCUSD', side: 'BUY', type: 'STOP', qty: 0.001,
      triggerPrice: 60000, stopLoss: 35000, takeProfit: 55000,
    });
    expect(r.ok).toBe(true);
    const grp = (db.prepare('SELECT oco_group_id FROM orders WHERE id=?').get('brk-3') as any).oco_group_id;
    const exits1 = db.prepare("SELECT status FROM orders WHERE oco_group_id=? AND oco_role!='entry'").all(grp) as any[];
    exits1.forEach((e: any) => expect(e.status).toBe('WAITING_FOR_ENTRY'));
    mockPrice = 65000;
    await scanPendingOrders();
    const exits2 = db.prepare("SELECT status FROM orders WHERE oco_group_id=? AND oco_role!='entry'").all(grp) as any[];
    exits2.forEach((e: any) => expect(e.status).toBe('OPEN'));
  });
});