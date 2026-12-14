import type { DatabaseSync } from 'node:sqlite';
import { calculateAvailability } from '../domain/availability.js';
import { requireAvailableType } from '../domain/meeting-types.js';
import { findById } from '../repositories/meeting-types.js';
import { occupiedAfter } from '../repositories/bookings.js';

export function getAvailability(db: DatabaseSync, id: number, now: Date) {
  const type = requireAvailableType(findById(db, id), 'read');
  return calculateAvailability(type.durationMinutes, now, occupiedAfter(db, now));
}
