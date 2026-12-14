import { expect, test } from 'vitest';
import { calculateAvailability, validateSlot } from '../apps/backend/src/domain/availability';

const now = new Date('2026-12-28T05:00:00.000Z');

test('twenty-minute starts stay anchored at Moscow opening after partial occupancy', () => {
  const result = calculateAvailability(20, now, [
    { startsAt: Date.parse('2026-12-28T06:25:00Z'), endsAt: Date.parse('2026-12-28T06:35:00Z') },
  ]);
  expect(result.slots.slice(0, 3)).toEqual([
    { startsAt: '2026-12-28T06:00:00.000Z', endsAt: '2026-12-28T06:20:00.000Z' },
    { startsAt: '2026-12-28T06:40:00.000Z', endsAt: '2026-12-28T07:00:00.000Z' },
    { startsAt: '2026-12-28T07:00:00.000Z', endsAt: '2026-12-28T07:20:00.000Z' },
  ]);
  expect(() => validateSlot(Date.parse('2026-12-28T06:05:00Z'), 20, now)).toThrow(
    expect.objectContaining({ code: 'SLOT_OFF_GRID' }),
  );
  expect(validateSlot(Date.parse('2026-12-28T06:20:00Z'), 20, now)).toBe(
    Date.parse('2026-12-28T06:40:00Z'),
  );
});

test('non-dividing durations stop before closing and share listing/confirmation policy', () => {
  const slots = calculateAvailability(25, now, []).slots.filter((slot) =>
    slot.startsAt.startsWith('2026-12-28'),
  );
  expect(slots.slice(0, 3).map((slot) => slot.startsAt)).toEqual([
    '2026-12-28T06:00:00.000Z',
    '2026-12-28T06:25:00.000Z',
    '2026-12-28T06:50:00.000Z',
  ]);
  expect(slots.at(-1)).toEqual({
    startsAt: '2026-12-28T14:20:00.000Z',
    endsAt: '2026-12-28T14:45:00.000Z',
  });
  for (const duration of [5, 15, 20, 25, 30, 60, 480]) {
    for (const slot of calculateAvailability(duration, now, []).slots) {
      expect(validateSlot(Date.parse(slot.startsAt), duration, now)).toBe(Date.parse(slot.endsAt));
    }
  }
});

test('strictly future starts do not restart the grid and the fourteen-date window remains intact', () => {
  const result = calculateAvailability(20, new Date('2026-12-28T06:20:00Z'), []);
  expect(result.slots[0]?.startsAt).toBe('2026-12-28T06:40:00.000Z');
  expect(result.windowEndDate).toBe('2027-01-10');
  expect(result.slots.at(-1)).toEqual({
    startsAt: '2027-01-08T14:40:00.000Z',
    endsAt: '2027-01-08T15:00:00.000Z',
  });
});
