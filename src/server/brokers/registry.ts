import { getDb } from '../db';
import { PaperConnector, PAPER_BROKER_ID } from './paper-connector';
import type { BrokerConnector } from './types';

let paperConnector: PaperConnector | null = null;

export function getConnector(accountId: string): BrokerConnector {
  const db = getDb();
  const acct = db.prepare('SELECT id, account_type FROM accounts WHERE id = ?').get(accountId) as any;
  if (!acct) throw new Error('Account not found: ' + accountId);
  if ((acct.account_type ?? 'paper') === 'paper') {
    if (!paperConnector) paperConnector = new PaperConnector();
    return paperConnector;
  }
  throw new Error('Broker account type not yet supported: ' + acct.account_type);
}

export function getConnectorForBroker(brokerId: string): BrokerConnector {
  if (brokerId === PAPER_BROKER_ID) {
    if (!paperConnector) paperConnector = new PaperConnector();
    return paperConnector;
  }
  throw new Error('Broker not yet supported: ' + brokerId);
}