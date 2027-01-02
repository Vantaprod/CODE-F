import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getDb } from '@/server/db';
import { encryptSecret } from '@/server/vault';
import { MT5Connector } from '@/server/brokers/mt5-connector';
import { resetDb, seedAccount } from '../helpers/db';

function setupConnection(accountId: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR REPLACE INTO accounts (id, name, currency, initial_balance, cash, peak_equity, realized_pnl, account_type, created_at, updated_at) VALUES (?, 'MT5 Demo', 'USD', 0, 0, 0, 0, 'broker', ?, ?)"
  ).run(accountId, now, now);
  db.prepare(`
    INSERT OR REPLACE INTO account_connections
    (account_id, broker_id, broker_login, broker_server, encrypted_password_ref, account_mode, hedging_mode, worker_endpoint, worker_secret_ref, symbol_mapping_profile, worker_status, last_heartbeat_at, last_connected_at, last_error, created_at, updated_at)
    VALUES (?, 'mt5', '10014308580', 'MetaQuotes-Demo', ?, 'demo', NULL, 'http://127.0.0.1:3105', ?, NULL, 'unconfigured', NULL, NULL, NULL, ?, ?)
  `).run(accountId, encryptSecret('pw'), encryptSecret('s'.repeat(64)), now, now);
  return db;
}

function addMapping(accountId: string, canonical: string, broker: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT OR REPLACE INTO symbol_mappings (id, account_id, canonical_symbol, broker_symbol, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run('sm-' + accountId + '-' + canonical, accountId, canonical, broker, now, now);
}

function stub(opts: { connected?: boolean; positions?: any[]; pending?: any[]; orderSend?: any; modify?: any; close?: any }) {
  let captured: any = { orderSend: null, modify: null, close: null };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: any) => {
    const u = String(url);
    if (u.includes('/health')) {
      return { ok: true, json: async () => (opts.connected === false ? { ok: true, connected: false, error: 'degraded' } : { ok: true, connected: true }) };
    }
    if (u.includes('/positions')) return { ok: true, json: async () => ({ ok: true, data: opts.positions ?? [] }) };
    if (u.includes('/orders')) return { ok: true, json: async () => ({ ok: true, data: opts.pending ?? [] }) };
    if (u.includes('/order_send')) {
      captured.orderSend = init?.body ? JSON.parse(init.body) : null;
      return { ok: true, json: async () => (opts.orderSend ?? { ok: true, data: { ticket: 999888, price: 1.08, volume: 0.1 } }) };
    }
    if (u.includes('/position_modify')) {
      captured.modify = init?.body ? JSON.parse(init.body) : null;
      return { ok: true, json: async () => (opts.modify ?? { ok: true, data: {} }) };
    }
    if (u.includes('/position_close')) {
      captured.close = init?.body ? JSON.parse(init.body) : null;
      return { ok: true, json: async () => (opts.close ?? { ok: true, data: {} }) };
    }
    return { ok: true, json: async () => ({ ok: false, error: 'not mocked: ' + u }) };
  }));
  return captured;
}

describe('MT5 execution 4b (LIMIT/STOP, modify, close, broker_orders)', () => {
  beforeEach(() => { resetDb(); seedAccount(); vi.unstubAllGlobals(); });

  it('LIMIT BUY includes type + price in /order_send payload', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    const cap = stub({ connected: true });
    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-l1', symbol: 'EURUSD', side: 'BUY', qty: 0.1, type: 'LIMIT', price: 1.05 } as any, null);
    expect(r.ok).toBe(true);
    expect(cap.orderSend.type).toBe('LIMIT');
    expect(cap.orderSend.price).toBe(1.05);
    expect(cap.orderSend.symbol).toBe('EURUSDm');
  });

  it('STOP SELL without price -> validation rejects', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    stub({ connected: true });
    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-s1', symbol: 'EURUSD', side: 'SELL', qty: 0.1, type: 'STOP' } as any, null);
    expect(r.ok).toBe(false);
    expect(String(r.error)).toContain('price > 0 required');
  });

  it('modifyPosition posts /position_modify with ticket + sl/tp', async () => {
    setupConnection('mt5-demo-1');
    const cap = stub({ connected: true });
    const c = new MT5Connector('mt5-demo-1');
    const r = await c.modifyPosition('mt5-demo-1', '555111', { stopLoss: 1.07, takeProfit: 1.09 });
    expect(r.ok).toBe(true);
    expect(cap.modify.ticket).toBe('555111');
    expect(cap.modify.sl).toBe(1.07);
    expect(cap.modify.tp).toBe(1.09);
  });

  it('closePosition posts /position_close with ticket + qty', async () => {
    setupConnection('mt5-demo-1');
    const cap = stub({ connected: true });
    const c = new MT5Connector('mt5-demo-1');
    const r = await c.closePosition('mt5-demo-1', '555111', 0.2);
    expect(r.ok).toBe(true);
    expect(cap.close.ticket).toBe('555111');
    expect(cap.close.qty).toBe(0.2);
  });

  it('placeOrder records broker_orders SUBMITTED row', async () => {
    setupConnection('mt5-demo-1');
    addMapping('mt5-demo-1', 'EURUSD', 'EURUSDm');
    stub({ connected: true, orderSend: { ok: true, data: { ticket: 777888, price: 1.0802, volume: 0.1 } } });
    const c = new MT5Connector('mt5-demo-1');
    const r = await c.placeOrder('mt5-demo-1', { clientOrderId: 'co-rec', symbol: 'EURUSD', side: 'BUY', type: 'MARKET', qty: 0.1 } as any, null);
    expect(r.ok).toBe(true);
    const row = getDb().prepare('SELECT * FROM broker_orders WHERE account_id = ?').get('mt5-demo-1') as any;
    expect(row).toBeTruthy();
    expect(row.status).toBe('SUBMITTED');
    expect(row.broker_ticket).toBe('777888');
    expect(row.order_type).toBe('MARKET');
    expect(row.client_order_id).toBe('co-rec');
  });
});