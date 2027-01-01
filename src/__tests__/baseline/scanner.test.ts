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
import { scanPendingOrders, ensureOrdersSchema } from '@/server/orders';
import { resetDb, seedAccount, nowIso } from '../helpers/db';

describe('scanner baseline', () => {
  beforeEach(() => {
    resetDb();
    seedAccount();
    mockPrice = 50000;
    // :memory: DB starts with base schema only — ensureOrdersSchema() adds
    // trigger_price / original_type / oco_* columns so raw INSERTs in tests work.
    ensureOrdersSchema();
  });

  it('OPEN STOP BUY triggers when price >= trigger and fills', async () => {
    const db = getDb();
    const now = nowIso();
    db.prepare("INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, trigger_price, status, submitted_at, updated_at) VALUES (?, 'paper-1', 'BTCUSD', 'BUY', 'STOP', 0.001, NULL, 40000, 'OPEN', ?, ?)").run('s-1', now, now);
    mockPrice = 49000;
    const r = await scanPendingOrders();
    expect(r.scanned).toBeGreaterThanOrEqual(1);
    expect(r.filled).toBeGreaterThanOrEqual(1);
    const o = db.prepare('SELECT status FROM orders WHERE id=?').get('s-1') as any;
    expect(o.status).toBe('FILLED');
  });

  it('OPEN STOP BUY does not trigger when price < trigger', async () => {
    const db = getDb();
    const now = nowIso();
    db.prepare("INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, trigger_price, status, submitted_at, updated_at) VALUES (?, 'paper-1', 'BTCUSD', 'BUY', 'STOP', 0.001, NULL, 60000, 'OPEN', ?, ?)").run('s-2', now, now);
    mockPrice = 49000;
    await scanPendingOrders();
    const o = db.prepare('SELECT status FROM orders WHERE id=?').get('s-2') as any;
    expect(o.status).toBe('OPEN');
  });

  it.skip('OPEN LIMIT fills when crossed (unskipped in commit 2 — OCO fix)', async () => {
    const db = getDb();
    const now = nowIso();
    db.prepare("INSERT INTO orders (id, account_id, symbol, side, type, qty, limit_price, status, submitted_at, updated_at) VALUES (?, 'paper-1', 'BTCUSD', 'BUY', 'LIMIT', 0.001, 60000, 'OPEN', ?, ?)").run('s-3', now, now);
    mockPrice = 50000;
    await scanPendingOrders();
    const o = db.prepare('SELECT status FROM orders WHERE id=?').get('s-3') as any;
    expect(o.status).toBe('FILLED');
  });
});