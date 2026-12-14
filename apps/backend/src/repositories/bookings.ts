import type { DatabaseSync } from 'node:sqlite';
import type { BookingInput } from '../domain/bookings.js';

type BookingRow = {
  id: number;
  meetingTypeId: number;
  meetingTypeCode: string;
  meetingTypeName: string;
  durationMinutes: number;
  meetingTypeDeleted: number;
  startsAt: number;
  endsAt: number;
  guestName: string;
  guestEmail: string;
  note: string;
  status: 'confirmed' | 'cancelled';
};

const selection = `
    SELECT b.id, b.meetingTypeId, t.code AS meetingTypeCode, t.name AS meetingTypeName,
      t.durationMinutes, t.deleted AS meetingTypeDeleted, b.startsAt, b.endsAt,
      b.guestName, b.guestEmail, b.note, b.status
    FROM bookings b JOIN meeting_types t ON t.id = b.meetingTypeId`;

function project(row: BookingRow) {
  return {
    ...row,
    meetingTypeDeleted: Boolean(row.meetingTypeDeleted),
    note: row.note || null,
    startsAt: new Date(row.startsAt).toISOString(),
    endsAt: new Date(row.endsAt).toISOString(),
  };
}

export function listUpcoming(db: DatabaseSync, now: Date) {
  const rows = db
    .prepare(`${selection}
      WHERE b.status = 'confirmed' AND b.endsAt > ? ORDER BY b.startsAt, b.id`)
    .all(now.getTime()) as BookingRow[];
  return rows.map(project);
}

export function findById(db: DatabaseSync, id: number) {
  const row = db.prepare(`${selection} WHERE b.id = ?`).get(id) as BookingRow | undefined;
  return row ? project(row) : undefined;
}

export function findAttempt(db: DatabaseSync, requestId: string) {
  const row = db.prepare('SELECT * FROM bookings WHERE requestId = ?').get(requestId) as
    | (BookingInput & { id: number })
    | undefined;
  return row ? { ...row, note: row.note || null } : undefined;
}

export function cancellationState(db: DatabaseSync, id: number) {
  return db.prepare('SELECT status, endsAt FROM bookings WHERE id = ?').get(id) as
    | { status: 'confirmed' | 'cancelled'; endsAt: number }
    | undefined;
}

export function markCancelled(db: DatabaseSync, id: number) {
  db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(id);
}

export function occupiedAfter(db: DatabaseSync, now: Date) {
  return db
    .prepare("SELECT startsAt, endsAt FROM bookings WHERE status = 'confirmed' AND endsAt > ?")
    .all(now.getTime()) as { startsAt: number; endsAt: number }[];
}

export function overlaps(db: DatabaseSync, startsAt: number, endsAt: number) {
  return Boolean(
    db
      .prepare(
        "SELECT id FROM bookings WHERE status = 'confirmed' AND startsAt < ? AND endsAt > ? LIMIT 1",
      )
      .get(endsAt, startsAt),
  );
}

export function insert(db: DatabaseSync, input: BookingInput, endsAt: number) {
  const inserted = db
    .prepare(`
      INSERT INTO bookings (meetingTypeId, startsAt, endsAt, guestName, guestEmail, note, requestId, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'confirmed')
    `)
    .run(
      input.meetingTypeId,
      input.startsAt,
      endsAt,
      input.guestName,
      input.guestEmail,
      input.note ?? '',
      input.requestId,
    );
  return Number(inserted.lastInsertRowid);
}
