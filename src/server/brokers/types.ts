export interface PlaceOrderInput {
  clientOrderId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
  qty: number;
  limitPrice?: number;
  triggerPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
}

export interface PlaceOrderResult {
  orderId?: string;
  filledQty?: number;
  avgPrice?: number;
  raw?: any;
  ok: boolean;
  error?: string;
  newOrderStatus?: 'FILLED' | 'OPEN' | 'REJECTED' | 'WAITING_FOR_ENTRY';
  executionId?: string;
  fillPrice?: number;
  fillQty?: number;
  fee?: number;
}

export interface AccountInfo {
  id: string; name: string; currency: string;
  cash: number; equity: number; realizedPnl: number; peakEquity: number;
  // Optional broker-connector extras (populated by MT5Connector from worker /account_info)
  margin?: number;
  margin_free?: number;
  leverage?: number;
  hedging_mode?: string;
  broker_login?: string;
  broker_server?: string;
}

export interface ConnectorPosition {
  id: string; symbol: string; side: 'long' | 'short';
  qty: number; avgPrice: number;
  state: 'OPEN' | 'PARTIALLY_CLOSED' | 'CLOSED';
  source: string; brokerPositionId?: string;
}

export interface BrokerConnector {
  readonly brokerId: string;
  readonly brokerName: string;
  connect(accountId: string): Promise<{ ok: boolean; error?: string }>;
  disconnect(accountId: string): Promise<void>;
  getHealth(accountId: string): Promise<{ status: 'connected' | 'disconnected' | 'degraded'; lastHeartbeat?: string; detail?: string }>;
  getAccountInfo(accountId: string): Promise<AccountInfo | null>;
  getQuote(accountId: string, symbol: string): Promise<{ last: number; bid: number; ask: number } | null>;
  getPositions(accountId: string): Promise<ConnectorPosition[]>;
  getPendingOrders(accountId: string): Promise<any[]>;
  getTradeHistory(accountId: string, since?: string): Promise<any[]>;
  validateOrder(accountId: string, input: PlaceOrderInput): Promise<{ ok: boolean; reason?: string }>;
  placeOrder(accountId: string, input: PlaceOrderInput, ctx: any): Promise<PlaceOrderResult>;
  modifyPosition(accountId: string, positionId: string, changes: { stopLoss?: number; takeProfit?: number }): Promise<{ ok: boolean; error?: string }>;
  closePosition(accountId: string, positionId: string, qty?: number): Promise<{ ok: boolean; error?: string }>;
}