import { getDb } from '../db';
import { fillOrder } from '../paper-broker';
import { getQuote as getAdapterQuote } from '@/lib/adapters/registry';
import type { BrokerConnector, PlaceOrderInput, PlaceOrderResult, AccountInfo, ConnectorPosition } from './types';
import { validateGatewayContext, consumeGatewayDecision, type GatewayContext } from './gateway-context';

export const PAPER_BROKER_ID = 'paper';
export const PAPER_BROKER_NAME = 'Paper Trading';

export class PaperConnector implements BrokerConnector {
  readonly brokerId = PAPER_BROKER_ID;
  readonly brokerName = PAPER_BROKER_NAME;

  async connect(accountId: string): Promise<{ ok: boolean; error?: string }> { return { ok: true }; }
  async disconnect(accountId: string): Promise<void> {}
  async getHealth(accountId: string): Promise<{ status: 'connected' | 'disconnected' | 'degraded'; lastHeartbeat?: string }> {
    return { status: 'connected', lastHeartbeat: new Date().toISOString() };
  }

  async getAccountInfo(accountId: string): Promise<AccountInfo | null> {
    const db = getDb();
    const acct = db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId) as any;
    if (!acct) return null;
    const positions = db.prepare("SELECT qty, avg_price, side FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED')").all(accountId) as any[];
    let posVal = 0;
    for (const p of positions) {
      const signed = p.side === 'long' ? p.qty : -p.qty;
      posVal += signed * p.avg_price;
    }
    return { id: acct.id, name: acct.name, currency: acct.currency, cash: acct.cash, equity: acct.cash + posVal, realizedPnl: acct.realized_pnl, peakEquity: acct.peak_equity };
  }

  async getQuote(accountId: string, symbol: string): Promise<{ last: number; bid: number; ask: number } | null> {
    const r = await getAdapterQuote(symbol);
    if (!r.ok || !r.data) return null;
    return { last: r.data.last, bid: r.data.bid ?? r.data.last, ask: r.data.ask ?? r.data.last };
  }

  async getPositions(accountId: string): Promise<ConnectorPosition[]> {
    const db = getDb();
    const rows = db.prepare("SELECT * FROM positions WHERE account_id = ? AND state IN ('OPEN','PARTIALLY_CLOSED')").all(accountId) as any[];
    return rows.map((r) => ({ id: r.id, symbol: r.symbol, side: r.side, qty: r.qty, avgPrice: r.avg_price, state: r.state, source: r.source, brokerPositionId: r.broker_position_id ?? undefined }));
  }

  async getPendingOrders(accountId: string): Promise<any[]> {
    const db = getDb();
    return db.prepare("SELECT * FROM orders WHERE account_id = ? AND status IN ('OPEN','WAITING_FOR_ENTRY')").all(accountId) as any[];
  }

  async getTradeHistory(accountId: string, since?: string): Promise<any[]> {
    const db = getDb();
    if (since) return db.prepare('SELECT * FROM executions WHERE order_id IN (SELECT id FROM orders WHERE account_id = ?) AND executed_at >= ? ORDER BY executed_at DESC LIMIT 200').all(accountId, since) as any[];
    return db.prepare('SELECT * FROM executions WHERE order_id IN (SELECT id FROM orders WHERE account_id = ?) ORDER BY executed_at DESC LIMIT 200').all(accountId) as any[];
  }

  async validateOrder(accountId: string, input: PlaceOrderInput): Promise<{ ok: boolean; reason?: string }> {
    if (input.qty <= 0) return { ok: false, reason: 'qty must be > 0' };
    return { ok: true };
  }

  async placeOrder(accountId: string, input: PlaceOrderInput, ctx: GatewayContext): Promise<PlaceOrderResult> {
    const v = validateGatewayContext(ctx);
    if (!v.ok) throw new Error('GatewayContextInvalid: ' + v.reason);
    const consumed = consumeGatewayDecision(ctx.decisionId, 'paper-connector');
    if (!consumed) throw new Error('GatewayDecisionRace: decision already consumed');
    const q = await this.getQuote(accountId, input.symbol);
    if (!q) return { ok: false, error: 'quote unavailable for ' + input.symbol };
    const effectiveType: 'MARKET' | 'LIMIT' = input.type === 'STOP' ? 'MARKET' : input.type === 'STOP_LIMIT' ? 'LIMIT' : input.type;
    const fill = fillOrder({ orderId: input.clientOrderId, accountId, symbol: input.symbol, side: input.side, type: effectiveType, qty: input.qty, limitPrice: input.limitPrice, quote: q });
    if (!fill.ok) return { ok: false, error: fill.reason ?? 'fill rejected' };
    return { ok: true, newOrderStatus: fill.newOrderStatus, executionId: fill.executionId, fillPrice: fill.fillPrice, fillQty: fill.fillQty, fee: fill.fee };
  }

  async modifyPosition(accountId: string, positionId: string, changes: { stopLoss?: number; takeProfit?: number }): Promise<{ ok: boolean; error?: string }> {
    const db = getDb();
    const pos = db.prepare('SELECT * FROM positions WHERE id = ? AND account_id = ?').get(positionId, accountId) as any;
    if (!pos) return { ok: false, error: 'Position not found' };
    const now = new Date().toISOString();
    db.prepare('UPDATE positions SET stop_loss = COALESCE(?, stop_loss), take_profit = COALESCE(?, take_profit), updated_at = ? WHERE id = ?')
      .run(changes.stopLoss ?? null, changes.takeProfit ?? null, now, positionId);
    return { ok: true };
  }

  async closePosition(accountId: string, positionId: string, qty?: number): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'Direct position close not supported in paper mode' };
  }
}