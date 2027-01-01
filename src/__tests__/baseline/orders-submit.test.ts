import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('@/lib/adapters/registry', () => ({
  getQuote: vi.fn().mockResolvedValue({
    ok: true,
    data: { symbol: 'BTCUSD', last: 50000, bid: 49999, ask: 50001, change: 500, changePct: 1 },
    provenance: { kind: 'live', source: 'test' },
    asOf: new Date().toISOString(),
  }),
  getCandles: vi.fn().mockResolvedValue({ ok: false, error: 'mock' }),
}));

import { getDb } from '@/server/db';
import { submitOrder } from '@/server/orders';
import { resetDb, seedAccount } from '../helpers/db';

describe('orders-submit baseline', () => {
  beforeEach(() => { resetDb(); seedAccount(); });

  it('MARKET BUY fills and writes audit trail', async () => {
    const db = getDb();
    const r = await submitOrder({
      clientOrderId: 'cid-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001,
    });
    expect(r.ok).toBe(true);
    const o = db.prepare('SELECT status FROM orders WHERE id=?').get('cid-1') as any;
    expect(o.status).toBe('FILLED');
    const audits = db.prepare("SELECT action FROM audit_log WHERE target='cid-1'").all() as any[];
    const actions = audits.map(a => a.action);
    expect(actions).toContain('ORDER_SUBMITTED');
  });

  it('duplicate clientOrderId is rejected (idempotency)', async () => {
    await submitOrder({ clientOrderId: 'cid-2', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 });
    const r2 = await submitOrder({ clientOrderId: 'cid-2', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 });
    expect(r2.ok).toBe(false);
  });
});