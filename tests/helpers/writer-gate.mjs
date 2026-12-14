import { DatabaseSync } from 'node:sqlite';
import { existsSync, writeFileSync } from 'node:fs';

// Test-only adapter: pause inside the actual production writer, never replace its result.
const prepare = DatabaseSync.prototype.prepare;
const installed = new WeakSet();
DatabaseSync.prototype.prepare = function (sql, ...options) {
  const deletion = process.env.TEST_WRITER_OPERATION === 'delete';
  const matches = deletion
    ? sql.startsWith('UPDATE meeting_types SET deleted = 1')
    : sql.includes('INSERT INTO bookings');
  if (matches && !installed.has(this)) {
    installed.add(this);
    this.function('test_writer_gate', () => {
      const gate = process.env.TEST_WRITER_GATE;
      if (!existsSync(`${gate}.armed`)) return;
      writeFileSync(`${gate}.entered`, '');
      const deadline = Date.now() + 10_000;
      const sleeper = new Int32Array(new SharedArrayBuffer(4));
      while (!existsSync(`${gate}.release`)) {
        if (Date.now() > deadline) throw new Error('Writer gate was not released');
        Atomics.wait(sleeper, 0, 0, 5);
      }
    });
    this.exec(
      deletion
        ? 'CREATE TEMP TRIGGER test_writer_gate BEFORE UPDATE OF deleted ON meeting_types BEGIN SELECT test_writer_gate(); END'
        : 'CREATE TEMP TRIGGER test_writer_gate BEFORE INSERT ON bookings BEGIN SELECT test_writer_gate(); END',
    );
  }
  return prepare.call(this, sql, ...options);
};
