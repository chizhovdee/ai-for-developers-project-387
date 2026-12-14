import { DatabaseSync } from 'node:sqlite';
import { existsSync, writeFileSync } from 'node:fs';

// Pause a real cancellation while its production transaction owns the writer.
const prepare = DatabaseSync.prototype.prepare;
const installed = new WeakSet();
DatabaseSync.prototype.prepare = function (sql, ...options) {
  if (sql.startsWith("UPDATE bookings SET status = 'cancelled'") && !installed.has(this)) {
    installed.add(this);
    this.function('test_cancellation_gate', () => {
      const gate = process.env.TEST_CANCELLATION_GATE;
      writeFileSync(`${gate}.entered`, '');
      const deadline = Date.now() + 10_000;
      const sleeper = new Int32Array(new SharedArrayBuffer(4));
      while (!existsSync(`${gate}.release`)) {
        if (Date.now() > deadline) throw new Error('Cancellation gate was not released');
        Atomics.wait(sleeper, 0, 0, 5);
      }
    });
    this.exec(
      'CREATE TEMP TRIGGER test_cancellation_gate BEFORE UPDATE OF status ON bookings BEGIN SELECT test_cancellation_gate(); END',
    );
  }
  return prepare.call(this, sql, ...options);
};
