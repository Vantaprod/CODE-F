import { describe, it, expect, beforeEach } from 'vitest';
import { getDb, migratePositionV2 } from '@/server/db';
import { resetDb, seedAccount } from '../helpers/db';

describe('position v2 migration', () => {
  beforeEach(() => { resetDb(); seedAccount(); });

  it('migrates v1 positions to v2 preserving all rows and values', () => {
    const db = getDb();
    // Simulate v1 schema
    db.exec('DROP TABLE IF EXISTS positions');
    db.exec(`
      CREATE TABLE positions (
        account_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        qty REAL NOT NULL,
        avg_price REAL NOT NULL,
        opened_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (account_id, symbol)
      );
    `);
    const now = new Date().toISOString();
    db.prepare("INSERT INTO positions VALUES (?, ?, ?, ?, ?, ?)").run('paper-1', 'BTCUSD', 0.5, 50000, now, now);
    db.prepare("INSERT INTO positions VALUES (?, ?, ?, ?, ?, ?)").run('paper-1', 'ETHUSD', 2, 3000, now, now);

    migratePositionV2(db);

    const cols = db.prepare('PRAGMA table_info(positions)').all() as Array<{ name: string }>;
    expect(cols.some((c) => c.name === 'state')).toBe(true);
    expect(cols.some((c) => c.name === 'side')).toBe(true);
    expect(cols.some((c) => c.name === 'qty_initial')).toBe(true);

    const rows = db.prepare('SELECT * FROM positions ORDER BY symbol').all() as any[];
    expect(rows.length).toBe(2);
    expect(rows[0].symbol).toBe('BTCUSD');
    expect(rows[0].qty).toBe(0.5);
    expect(rows[0].qty_initial).toBe(0.5);
    expect(rows[0].state).toBe('OPEN');
    expect(rows[0].side).toBe('long');
    expect(rows[0].source).toBe('paper');
    expect(rows[0].id).toBe('pos-paper-1-BTCUSD');
  });

  it('migration is idempotent — running twice on v2 is no-op', () => {
    const db = getDb();
    migratePositionV2(db);
    migratePositionV2(db);
    const cols = db.prepare('PRAGMA table_info(positions)').all() as Array<{ name: string }>;
    expect(cols.some((c) => c.name === 'state')).toBe(true);
  });
});