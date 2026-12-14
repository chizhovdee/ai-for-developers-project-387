import type { DatabaseSync } from 'node:sqlite';

// Acquire the writer before running business checks (including the clock).
// No result, including a raced replay, escapes before a successful commit.
export function writerTransaction<T>(db: DatabaseSync, action: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
