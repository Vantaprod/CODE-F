export function ensureAuxTables(db: any): void {
  try {
    db.exec(`
CREATE TABLE IF NOT EXISTS chart_annotations (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, tf TEXT NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL,
  price1 REAL, price2 REAL, time1 TEXT, time2 TEXT, color TEXT, confidence REAL,
  strategy TEXT, meta_json TEXT, created_at TEXT NOT NULL, created_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_annotations_sym_tf ON chart_annotations(symbol, tf, created_at DESC);
CREATE TABLE IF NOT EXISTS analysis_runs (
  id TEXT PRIMARY KEY, symbol TEXT NOT NULL, tf TEXT NOT NULL, strategy TEXT, decision TEXT NOT NULL,
  confidence REAL, summary TEXT, annotations_json TEXT, indicators_json TEXT, mtf_json TEXT,
  proposal_json TEXT, reasoning_json TEXT, created_at TEXT NOT NULL, created_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_analysis_created ON analysis_runs(created_at DESC);
CREATE TABLE IF NOT EXISTS autonomous_activity (
  id TEXT PRIMARY KEY, at TEXT NOT NULL, type TEXT NOT NULL, symbol TEXT, message TEXT NOT NULL,
  detail_json TEXT, outcome TEXT
);
CREATE INDEX IF NOT EXISTS idx_auto_activity_at ON autonomous_activity(at DESC);
CREATE TABLE IF NOT EXISTS economic_events (
  id TEXT PRIMARY KEY, event_time TEXT NOT NULL, country TEXT NOT NULL, impact TEXT NOT NULL,
  event_name TEXT NOT NULL, category TEXT, actual TEXT, forecast TEXT, previous TEXT, deviation TEXT
);
CREATE INDEX IF NOT EXISTS idx_econ_time ON economic_events(event_time ASC);
`);
    const cols = db.prepare('PRAGMA table_info(orders)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'trigger_price')) db.exec('ALTER TABLE orders ADD COLUMN trigger_price REAL');
    if (!cols.some((c) => c.name === 'original_type')) db.exec('ALTER TABLE orders ADD COLUMN original_type TEXT');
  } catch (e) {
    console.error('[aux-tables] ensureAuxTables error:', e);
  }
}