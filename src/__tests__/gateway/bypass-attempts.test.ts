import { describe, it, expect, beforeEach, vi } from 'vitest';
vi.mock('@/lib/adapters/registry', () => ({
  getQuote: vi.fn().mockResolvedValue({ ok: true, data: { symbol: 'BTCUSD', last: 50000, bid: 49999, ask: 50001, change: 0, changePct: 0 }, provenance: { kind: 'live', source: 'test' }, asOf: new Date().toISOString() }),
}));
import { getDb } from '@/server/db';
import { PaperConnector } from '@/server/brokers/paper-connector';
import { createGatewayContext } from '@/server/brokers/gateway-context';
import { resetDb, seedAccount } from '../helpers/db';

describe('gateway bypass attempts', () => {
  beforeEach(() => { resetDb(); seedAccount(); });

  it('direct placeOrder without context throws', async () => {
    const conn = new PaperConnector();
    await expect(conn.placeOrder('paper-1', { clientOrderId: 'bp-1', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 }, null as any)).rejects.toThrow(/GatewayContextInvalid/);
  });

  it('fake context without brand throws', async () => {
    const conn = new PaperConnector();
    await expect(conn.placeOrder('paper-1', { clientOrderId: 'bp-2', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 }, { decisionId: 'fake' } as any)).rejects.toThrow(/missing_brand/);
  });

  it('nonexistent decision throws', async () => {
    const conn = new PaperConnector();
    const ctx = createGatewayContext({ decisionId: 'nope', accountId: 'paper-1', source: 'manual', actor: 'x' });
    await expect(conn.placeOrder('paper-1', { clientOrderId: 'bp-3', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 }, ctx)).rejects.toThrow(/decision_not_found/);
  });

  it('consumed decision rejected', async () => {
    const db = getDb();
    db.prepare('INSERT INTO gateway_decisions (id, created_at, client_order_id, account_id, actor, source, allow, consumed) VALUES (?, ?, ?, ?, ?, ?, 1, 1)').run('gwd-c', new Date().toISOString(), 'x', 'paper-1', 'local-user', 'manual');
    const conn = new PaperConnector();
    const ctx = createGatewayContext({ decisionId: 'gwd-c', accountId: 'paper-1', source: 'manual', actor: 'local-user' });
    await expect(conn.placeOrder('paper-1', { clientOrderId: 'bp-4', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 }, ctx)).rejects.toThrow(/decision_already_consumed/);
  });

  it('account mismatch rejected', async () => {
    const db = getDb();
    db.prepare('INSERT INTO gateway_decisions (id, created_at, client_order_id, account_id, actor, source, allow, consumed) VALUES (?, ?, ?, ?, ?, ?, 1, 0)').run('gwd-m', new Date().toISOString(), 'x', 'paper-2', 'local-user', 'manual');
    const conn = new PaperConnector();
    const ctx = createGatewayContext({ decisionId: 'gwd-m', accountId: 'paper-1', source: 'manual', actor: 'local-user' });
    await expect(conn.placeOrder('paper-1', { clientOrderId: 'bp-5', symbol: 'BTCUSD', side: 'BUY', type: 'MARKET', qty: 0.001 }, ctx)).rejects.toThrow(/account_mismatch/);
  });
});