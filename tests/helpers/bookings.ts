import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

/** Independent fixture writer. Never exposed by the application API. Times are epoch milliseconds. */
export function insertBooking(
  databasePath: string,
  meetingTypeId: number,
  startsAt: string,
  endsAt: string,
  status = 'confirmed',
) {
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec('PRAGMA foreign_keys = ON');
    return db
      .prepare(`
      INSERT INTO bookings
        (meetingTypeId, startsAt, endsAt, guestName, guestEmail, note, status, requestId)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
      .run(
        meetingTypeId,
        Date.parse(startsAt),
        Date.parse(endsAt),
        'Вымышленный гость',
        'guest@example.test',
        'Вымышленная заметка',
        status,
        randomUUID(),
      );
  } finally {
    db.close();
  }
}
