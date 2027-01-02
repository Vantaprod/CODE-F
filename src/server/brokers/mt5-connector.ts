import { getDb } from '../db';
import { decryptSecret } from '../vault';
import type { BrokerConnector, PlaceOrderInput, PlaceOrderResult, AccountInfo, ConnectorPosition } from './types';

export class MT5Connector implements BrokerConnector {
  readonly brokerId = 'mt5';
  readonly brokerName = 'MetaTrader 5';
  private accountId: string;

  constructor(accountId: string) {
    this.accountId = accountId;
  }

  private getConnection(): { worker_endpoint: string; worker_secret: string } | null {
    const db = getDb();
    const row = db.prepare('SELECT * FROM account_connections WHERE account_id = ?').get(this.accountId) as any;
    if (!row) return null;
    try {
      const secret = decryptSecret(row.worker_secret_ref);
      return { worker_endpoint: row.worker_endpoint, worker_secret: secret };
    } catch {
      return null;
    }
  }

  private async call(path: string): Promise<any> {
    const conn = this.getConnection();
    if (!conn) return { ok: false, error: 'no MT5 connection configured for ' + this.accountId };
    try {
      const r = await fetch(conn.worker_endpoint + path, {
        headers: { 'x-worker-secret': conn.worker_secret },
      });
      const body = await r.json().catch(() => ({ ok: false, error: 'invalid json' }));
      return body;
    } catch (e: any) {
      return { ok: false, error: 'worker fetch failed: ' + String(e?.message ?? e) };
    }
  }

  async connect(accountId: string): Promise<{ ok: boolean; error?: string }> {
    const r = await this.call('/health');
    if (!r.ok) return { ok: false, error: r.error ?? 'unreachable' };
    if (!r.connected) return { ok: false, error: r.error ?? 'not connected to MT5' };
    return { ok: true };
  }

  async disconnect(accountId: string): Promise<void> {
    // Worker owns the MT5 terminal; disconnect handled by stopping worker/terminal
  }

  async getHealth(accountId: string): Promise<{ status: 'connected' | 'disconnected' | 'degraded'; lastHeartbeat?: string; detail?: string }> {
    const r = await this.call('/health');
    if (r.ok && r.connected) return { status: 'connected', lastHeartbeat: new Date().toISOString() };
    if (r.ok && !r.connected) return { status: 'degraded', detail: r.error ?? 'worker up, MT5 not connected' };
    return { status: 'disconnected', detail: r.error ?? 'worker unreachable' };
  }

  async getAccountInfo(accountId: string): Promise<AccountInfo | null> {
    const r = await this.call('/account_info');
    if (!r.ok || !r.data) return null;
    return {
      id: accountId,
      name: 'MT5 ' + r.data.login + '@' + r.data.server,
      currency: r.data.currency,
      cash: r.data.balance,
      equity: r.data.equity,
      realizedPnl: 0,
      peakEquity: r.data.equity,
      margin: r.data.margin,
      margin_free: r.data.margin_free,
      leverage: r.data.leverage,
      hedging_mode: r.data.hedging_mode,
      broker_login: String(r.data.login ?? ''),
      broker_server: String(r.data.server ?? ''),
    };
  }

  resolveBrokerSymbol(symbol: string): string {
    try {
      const db = getDb();
      const row = db.prepare('SELECT broker_symbol FROM symbol_mappings WHERE account_id = ? AND canonical_symbol = ?')
        .get(this.accountId, symbol.toUpperCase()) as any;
      if (row?.broker_symbol) return String(row.broker_symbol);
    } catch {}
    return symbol;
  }

  async getQuote(accountId: string, symbol: string): Promise<{ last: number; bid: number; ask: number } | null> {
    const brokerSymbol = this.resolveBrokerSymbol(symbol);
    const r = await this.call('/quote?symbol=' + encodeURIComponent(brokerSymbol));
    if (!r.ok || !r.data) return null;
    return { last: r.data.last, bid: r.data.bid, ask: r.data.ask };
  }

  async getPositions(accountId: string): Promise<ConnectorPosition[]> {
    const r = await this.call('/positions');
    if (!r.ok || !Array.isArray(r.data)) return [];
    const out: ConnectorPosition[] = [];
    for (const p of r.data as any[]) {
      // Real mt5_worker.py /positions returns `ticket` (number). Accept
      // `brokerPositionId` as a fallback for any callers that pass the
      // normalized shape directly.
      const ticket = p?.ticket ?? p?.brokerPositionId;
      if (ticket == null || ticket === '') continue;
      out.push({
        id: 'mt5-' + String(ticket),
        symbol: p.symbol,
        side: p.side,
        qty: p.qty,
        avgPrice: p.avgPrice,
        state: 'OPEN' as const,
        source: 'mt5',
        brokerPositionId: String(ticket),
      });
    }
    return out;
  }

  async listSymbols(accountId: string, query?: string): Promise<{ count: number; symbols: string[] } | null> {
    const q = query ? '?q=' + encodeURIComponent(query) : '';
    const r = await this.call('/symbols' + q);
    if (!r.ok || !r.data) return null;
    return { count: Number(r.data.count ?? 0), symbols: Array.isArray(r.data.symbols) ? r.data.symbols : [] };
  }
  async getPendingOrders(accountId: string): Promise<any[]> {
    const r = await this.call('/orders');
    return r.ok && Array.isArray(r.data) ? r.data : [];
  }

  async getTradeHistory(accountId: string, since?: string): Promise<any[]> {
    const q = since ? '?since=' + encodeURIComponent(since) : '';
    const r = await this.call('/history_deals' + q);
    return r.ok && Array.isArray(r.data) ? r.data : [];
  }

  private async callPost(path: string, body: any, timeoutMs = 8000): Promise<any> {
    const conn = this.getConnection();
    if (!conn) return { ok: false, error: 'no MT5 connection configured for ' + this.accountId };
    const controller = new AbortController();
    const to = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const r = await fetch(conn.worker_endpoint + path, {
        method: 'POST',
        headers: { 'x-worker-secret': conn.worker_secret, 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      const j = await r.json().catch(() => ({ ok: false, error: 'invalid json' }));
      return j;
    } catch (e: any) {
      return { ok: false, error: 'worker fetch failed: ' + String(e?.message ?? e) };
    } finally {
      clearTimeout(to);
    }
  }

  async validateOrder(accountId: string, input: PlaceOrderInput): Promise<{ ok: boolean; reason?: string }> {
    if (!input.symbol || !input.side || !input.qty || input.qty <= 0) {
      return { ok: false, reason: 'symbol, side, qty>0 required' };
    }
    const inputType = (input as any).type;
    if (inputType && inputType !== 'MARKET') {
      return { ok: false, reason: 'LIMIT/STOP broker execution not implemented in Phase 4a (MARKET only)' };
    }
    const h = await this.getHealth(accountId);
    if (h.status !== 'connected') {
      return { ok: false, reason: 'worker ' + h.status + (h.detail ? ': ' + h.detail : '') };
    }
    return { ok: true };
  }

  async placeOrder(accountId: string, input: PlaceOrderInput, ctx: any): Promise<PlaceOrderResult> {
    const v = await this.validateOrder(accountId, input);
    if (!v.ok) return { ok: false, error: v.reason ?? 'validation failed' };
    const brokerSymbol = this.resolveBrokerSymbol(input.symbol);
    const payload: any = {
      symbol: brokerSymbol,
      side: input.side,
      qty: input.qty,
      clientOrderId: input.clientOrderId,
    };
    if ((input as any).stopLoss != null) payload.sl = (input as any).stopLoss;
    if ((input as any).takeProfit != null) payload.tp = (input as any).takeProfit;
    const r = await this.callPost('/order_send', payload);
    if (!r.ok) return { ok: false, error: r.error ?? 'order_send failed' };
    const d = r.data ?? {};
    return {
      ok: true,
      orderId: d.ticket != null ? String(d.ticket) : undefined,
      filledQty: d.volume != null ? Number(d.volume) : input.qty,
      avgPrice: d.price != null ? Number(d.price) : undefined,
      raw: d,
    };
  }

  async modifyPosition(accountId: string, positionId: string, changes: { stopLoss?: number; takeProfit?: number }): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'MT5 position modification not enabled until Phase 4' };
  }

  async closePosition(accountId: string, positionId: string, qty?: number): Promise<{ ok: boolean; error?: string }> {
    return { ok: false, error: 'MT5 position close not enabled until Phase 4' };
  }
}