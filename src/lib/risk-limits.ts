export type LimitCategory = 'exposure' | 'loss' | 'leverage' | 'concentration' | 'liquidity';

export type RiskLimit = {
  id: string;
  name: string;
  category: LimitCategory;
  value: number;
  unit: string;
  hardLimit: boolean;
  notes: string;
};

export type LimitVersion = {
  version: number;
  timestamp: string;
  user: string;
  changes: Array<{ id: string; name: string; oldValue: number; newValue: number }>;
};

export type LimitStore = {
  current: RiskLimit[];
  history: LimitVersion[];
};

export const DEFAULT_LIMITS: RiskLimit[] = [
  { id: 'max-portfolio-exposure', name: 'Max portfolio exposure', category: 'exposure', value: 100, unit: '% of equity', hardLimit: true, notes: 'Total notional exposure across all positions.' },
  { id: 'max-single-instrument', name: 'Max single instrument exposure', category: 'concentration', value: 20, unit: '% of equity', hardLimit: true, notes: 'Largest single-instrument notional.' },
  { id: 'max-asset-class', name: 'Max asset-class exposure', category: 'concentration', value: 40, unit: '% of equity', hardLimit: true, notes: 'Largest asset-class group.' },
  { id: 'max-correlated', name: 'Max correlated exposure', category: 'concentration', value: 50, unit: '% of equity', hardLimit: false, notes: 'Sum of positions with pairwise correlation > 0.7.' },
  { id: 'daily-loss', name: 'Daily loss limit', category: 'loss', value: 2, unit: '% of equity', hardLimit: true, notes: 'Hard stop for the trading session.' },
  { id: 'max-drawdown', name: 'Maximum drawdown', category: 'loss', value: 15, unit: '% of peak equity', hardLimit: true, notes: 'Triggers kill switch when breached.' },
  { id: 'max-leverage', name: 'Maximum leverage', category: 'leverage', value: 1.0, unit: 'x equity', hardLimit: true, notes: '1.0 = no leverage; over 1.0 requires explicit authorisation.' },
  { id: 'max-order-notional', name: 'Max single-order notional', category: 'liquidity', value: 100000, unit: 'USD', hardLimit: true, notes: 'Per-order notional ceiling regardless of equity.' },
  { id: 'max-position-count', name: 'Max open positions', category: 'concentration', value: 20, unit: 'positions', hardLimit: false, notes: 'Diversification control.' },
];

const STORAGE_KEY = 'codef.risklimits.v1';

export function loadLimitStore(): LimitStore {
  if (typeof window === 'undefined') return { current: DEFAULT_LIMITS, history: [] };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { current: DEFAULT_LIMITS, history: [] };
    const parsed = JSON.parse(raw) as LimitStore;
    if (!parsed.current || !Array.isArray(parsed.current)) return { current: DEFAULT_LIMITS, history: [] };
    return parsed;
  } catch {
    return { current: DEFAULT_LIMITS, history: [] };
  }
}

export function saveLimitStore(store: LimitStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore
  }
}

export function updateLimit(
  store: LimitStore,
  id: string,
  newValue: number,
  user = 'local-user',
): { store: LimitStore; ok: boolean; error?: string } {
  if (!Number.isFinite(newValue)) return { store, ok: false, error: 'Value must be finite number' };
  const limit = store.current.find((l) => l.id === id);
  if (!limit) return { store, ok: false, error: 'Unknown limit id' };
  if (newValue < 0) return { store, ok: false, error: 'Limit must be non-negative' };
  const oldValue = limit.value;
  if (oldValue === newValue) return { store, ok: true };

  const nextCurrent = store.current.map((l) => (l.id === id ? { ...l, value: newValue } : l));
  const nextVersion = (store.history[store.history.length - 1]?.version ?? 0) + 1;
  const change: LimitVersion = {
    version: nextVersion,
    timestamp: new Date().toISOString(),
    user,
    changes: [{ id, name: limit.name, oldValue, newValue }],
  };
  return { store: { current: nextCurrent, history: [...store.history, change] }, ok: true };
}

export function resetLimits(): LimitStore {
  return { current: DEFAULT_LIMITS, history: [] };
}