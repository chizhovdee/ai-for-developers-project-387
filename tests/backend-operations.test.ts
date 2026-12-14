import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, test } from 'vitest';
import { openStorage } from '../apps/backend/src/storage/connection';
import {
  createMeetingType,
  deleteMeetingType,
  listMeetingTypes,
  readMeetingTypeByCode,
} from '../apps/backend/src/services/meeting-types';
import { cancelBooking, confirmBooking, listBookings } from '../apps/backend/src/services/bookings';
import { getAvailability } from '../apps/backend/src/services/scheduling';

test('operations preserve a normalized attempt through deletion and cancellation without releasing its code', () => {
  const db = openStorage(':memory:');
  let now = new Date('2026-12-28T05:00:00.000Z');
  const clock = () => now;
  try {
    const type = createMeetingType(db, {
      code: ' consultation ',
      name: ' Знакомство ',
      description: ' Вопросы ',
      durationMinutes: 30,
    });
    expect(type).toEqual({
      id: 1,
      code: 'consultation',
      name: 'Знакомство',
      description: 'Вопросы',
      durationMinutes: 30,
    });
    const other = createMeetingType(db, {
      code: 'other',
      name: 'Знакомство',
      description: 'Вопросы',
      durationMinutes: 60,
    });
    const slot = { startsAt: '2026-12-28T06:00:00.000Z', endsAt: '2026-12-28T06:30:00.000Z' };
    const attempt = {
      meetingTypeId: type.id,
      startsAt: slot.startsAt,
      guestName: ' Гость ',
      guestEmail: ' guest@example.test ',
      note: ' ',
      requestId: randomUUID().toUpperCase(),
    };
    const created = confirmBooking(db, attempt, clock);
    expect(created.created).toBe(true);
    deleteMeetingType(db, type.id);
    expect(listMeetingTypes(db).items.map((item) => item.code)).toEqual(['other']);
    expect(() => readMeetingTypeByCode(db, 'consultation')).toThrow(
      expect.objectContaining({ code: 'MEETING_TYPE_UNAVAILABLE' }),
    );
    expect(() => createMeetingType(db, { ...type, name: 'Другая встреча' })).toThrow(
      expect.objectContaining({ code: 'MEETING_TYPE_CODE_TAKEN' }),
    );
    // Deletion preserves occupancy across types; cancellation, not deletion, releases it.
    expect(getAvailability(db, Number(other.id), now).slots).not.toContainEqual({
      startsAt: slot.startsAt,
      endsAt: '2026-12-28T07:00:00.000Z',
    });
    const cancelled = cancelBooking(db, Number(created.result.booking.id), clock);
    expect(cancelled.booking).toMatchObject({
      status: 'cancelled',
      meetingTypeDeleted: true,
      guestName: 'Гость',
      guestEmail: 'guest@example.test',
      note: null,
    });
    expect(listBookings(db, now).items).toEqual([]);
    expect(getAvailability(db, Number(other.id), now).slots).toContainEqual({
      startsAt: slot.startsAt,
      endsAt: '2026-12-28T07:00:00.000Z',
    });
    now = new Date('2027-03-01T10:00:00.000Z');
    const replay = confirmBooking(
      db,
      { ...attempt, guestName: 'Гость', note: null, requestId: attempt.requestId.toLowerCase() },
      clock,
    );
    expect(replay).toEqual({
      created: false,
      result: { serverNow: now.toISOString(), booking: cancelled.booking },
    });
    expect(() => confirmBooking(db, { ...attempt, guestName: 'Другой гость' }, clock)).toThrow(
      expect.objectContaining({ code: 'REQUEST_ID_REUSED' }),
    );
  } finally {
    db.close();
  }
});

test('confirmation and cancellation sample the clock while excluding another real writer', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-operations-'));
  const databasePath = path.join(directory, 'calendar.sqlite');
  const db = openStorage(databasePath);
  const contender = new DatabaseSync(databasePath, { timeout: 0 });
  const clockObservations: (number | undefined)[] = [];
  const clock = () => {
    let errorCode: number | undefined;
    try {
      contender.exec('BEGIN IMMEDIATE');
      contender.exec('ROLLBACK');
    } catch (error) {
      errorCode = (error as { errcode?: number }).errcode;
    }
    clockObservations.push(errorCode);
    return new Date('2026-12-28T05:00:00.000Z');
  };
  try {
    const type = createMeetingType(db, {
      code: 'clock',
      name: 'Знакомство',
      description: 'Вопросы',
      durationMinutes: 30,
    });
    const attempt = {
      meetingTypeId: type.id,
      startsAt: '2026-12-28T06:00:00.000Z',
      guestName: 'Гость',
      guestEmail: 'guest@example.test',
      requestId: randomUUID(),
    };
    const created = confirmBooking(db, attempt, clock);
    cancelBooking(db, created.result.booking.id, clock);
    // Replays, unlike new confirmations and cancellations, need no writer lock.
    confirmBooking(db, attempt, clock);
    expect(clockObservations).toEqual([5, 5, undefined]);
  } finally {
    contender.close();
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});
