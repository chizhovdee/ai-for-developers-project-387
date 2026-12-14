import { DatabaseSync } from 'node:sqlite';
import { existsSync, writeFileSync } from 'node:fs';

// Test-only scheduling adapter. Pause inside the real implicit INSERT transaction,
// after SQLite acquired its writer lock; do not change journal mode or timeout.
const prepare = DatabaseSync.prototype.prepare;
const installed = new WeakSet();
DatabaseSync.prototype.prepare = function (sql, ...options) {
  if (sql.startsWith('INSERT INTO meeting_types') && !installed.has(this)) {
    installed.add(this);
    this.function('test_insert_gate', () => {
      const gate = process.env.TEST_INSERT_GATE;
      writeFileSync(`${gate}.entered`, '');
      const deadline = Date.now() + 10_000;
      const sleeper = new Int32Array(new SharedArrayBuffer(4));
      while (!existsSync(`${gate}.release`)) {
        if (Date.now() > deadline) throw new Error('Insert gate was not released');
        Atomics.wait(sleeper, 0, 0, 5);
      }
    });
    this.exec(
      "CREATE TEMP TRIGGER test_insert_gate BEFORE INSERT ON meeting_types WHEN NEW.code = 'shared' BEGIN SELECT test_insert_gate(); END",
    );
  }
  return prepare.call(this, sql, ...options);
};
