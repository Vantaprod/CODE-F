import { describe, it, expect, beforeEach, vi } from 'vitest';
vi.mock('@/lib/adapters/registry', () => ({
  getQuote: vi.fn().mockResolvedValue({ ok: true, data: { symbol: 'BTCUSD', last: 50000, bid: 49999, ask: 50001, change: 500, changePct: 1 }, provenance: { kind: 'live', source: 'test' }, asOf: new Date().toISOString() }),
  getCandles: vi.fn().mockResolvedValue({ ok: false, error: 'mock' }),
}));
import { getDb } from '@/server/db';
import { submitOrder } from '@/server/orders';
import { resetDb, seedAccount } from '../helpers/db';

describe('execution gateway', () => {
  beforeEach(() => { resetDb(); seedAccount(); });

  it('valid MARKET order -> fills, gateway_decisions row allow=1 consumed=1', async () => {
    const db = getDb();
    const r = await submitOrder({ clientOrderId: 'gw-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 });
    expect(r.ok).toBe(true);
    const gwd = db.prepare('SELECT * FROM gateway_decisions WHERE client_order_id=?').all('gw-1') as any[];
    expect(gwd.length).toBe(1);
    expect(gwd[0].allow).toBe(1);
    expect(gwd[0].consumed).toBe(1);
  });

  it('duplicate clientOrderId -> second rejected, no double-exec', async () => {
    const db = getDb();
    await submitOrder({ clientOrderId: 'gw-2', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 });
    const r2 = await submitOrder({ clientOrderId: 'gw-2', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 });
    expect(r2.ok).toBe(false);
    const execs = db.prepare("SELECT * FROM executions WHERE order_id='gw-2'").all() as any[];
    expect(execs.length).toBe(1);
  });

  it('risk-rejected -> gateway_decisions allow=0, no execution', async () => {
    const db = getDb();
    const r = await submitOrder({ clientOrderId: 'gw-3', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 1000 });
    expect(r.ok).toBe(false);
    const gwd = db.prepare('SELECT * FROM gateway_decisions WHERE client_order_id=?').get('gw-3') as any;
    expect(gwd).toBeTruthy();
    expect(gwd.allow).toBe(0);
    const execs = db.prepare("SELECT * FROM executions WHERE order_id='gw-3'").all() as any[];
    expect(execs.length).toBe(0);
  });

  it('two sequential orders each get their own gateway_decisions row', async () => {
    const db = getDb();
    await submitOrder({ clientOrderId: 'gw-4a', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 });
    await submitOrder({ clientOrderId: 'gw-4b', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 });
    const gwdA = db.prepare('SELECT * FROM gateway_decisions WHERE client_order_id=?').get('gw-4a') as any;
    const gwdB = db.prepare('SELECT * FROM gateway_decisions WHERE client_order_id=?').get('gw-4b') as any;
    expect(gwdA.id).not.toBe(gwdB.id);
    expect(gwdA.consumed).toBe(1);
    expect(gwdB.consumed).toBe(1);
  });
});