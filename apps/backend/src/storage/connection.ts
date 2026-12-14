import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const STORAGE_BUSY_TIMEOUT_MS = 250;
export const defaultDatabasePath = path.resolve(
  import.meta.dirname,
  '../../../../data/calendar.sqlite',
);

export function openStorage(databasePath: string) {
  mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath, { timeout: STORAGE_BUSY_TIMEOUT_MS });
  try {
    db.exec('PRAGMA foreign_keys = ON');
    // The lock also serializes migrations when two processes start together.
    db.exec('BEGIN IMMEDIATE');
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY) STRICT');
    for (const [version, file] of [
      [1, '001-meeting-types.sql'],
      [2, '002-bookings.sql'],
      [3, '003-booking-overlaps.sql'],
    ] as const) {
      if (!db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(version)) {
        db.exec(readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8'));
        db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(version);
      }
    }
    db.exec('COMMIT');
    return db;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
    throw error;
  }
}
