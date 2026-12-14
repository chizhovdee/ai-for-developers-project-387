import type { DatabaseSync } from 'node:sqlite';
import { requireAvailableType } from '../domain/meeting-types.js';
import {
  normalizeBooking,
  requireCancellable,
  requireMatchingAttempt,
} from '../domain/bookings.js';
import { OperationFailure } from '../domain/failures.js';
import { validateSlot } from '../domain/availability.js';
import { writerTransaction } from '../storage/transaction.js';
import * as bookings from '../repositories/bookings.js';
import * as types from '../repositories/meeting-types.js';

export function listBookings(db: DatabaseSync, now: Date) {
  return {
    serverNow: now.toISOString(),
    items: bookings.listUpcoming(db, now),
  };
}

export function readBooking(db: DatabaseSync, id: number, now: Date) {
  const booking = bookings.findById(db, id);
  if (!booking)
    throw new OperationFailure('not-found', 'BOOKING_NOT_FOUND', 'Бронирование не найдено');
  return {
    serverNow: now.toISOString(),
    booking,
  };
}

// Cancellation and creation share the writer lock. Read the clock only after
// acquiring it: a stale page (or time spent waiting) cannot extend the deadline.
export function cancelBooking(db: DatabaseSync, id: number, clock: () => Date) {
  return writerTransaction(db, () => {
    const now = clock();
    const row = bookings.cancellationState(db, id);
    if (!row)
      throw new OperationFailure('not-found', 'BOOKING_NOT_FOUND', 'Бронирование не найдено');
    requireCancellable(row, now);
    if (row.status !== 'cancelled') bookings.markCancelled(db, id);
    return readBooking(db, id, now);
  });
}

// This synchronous boundary owns the whole short transaction; callers cannot
// interleave operations or observe success before COMMIT.
export function confirmBooking(db: DatabaseSync, body: unknown, clock: () => Date) {
  const input = normalizeBooking(body);
  function savedResult() {
    const saved = bookings.findAttempt(db, input.requestId);
    if (!saved) return undefined;
    requireMatchingAttempt(saved, input);
    return saved.id;
  }
  // Replays need no write lock and are not subject to today's schedule.
  const saved = savedResult();
  if (saved) return { created: false, result: readBooking(db, saved, clock()) };
  return writerTransaction(db, () => {
    const raced = savedResult();
    const now = clock();
    if (raced) {
      return { created: false, result: readBooking(db, raced, now) };
    }
    const type = requireAvailableType(types.findById(db, input.meetingTypeId), 'book');
    const endsAt = validateSlot(input.startsAt, type.durationMinutes, now);
    if (bookings.overlaps(db, input.startsAt, endsAt))
      throw new OperationFailure(
        'conflict',
        'SLOT_CONFLICT',
        'Это время уже занято. Выберите другой слот',
      );
    const id = bookings.insert(db, input, endsAt);
    const result = readBooking(db, id, now);
    return { created: true, result };
  });
}
