import { OperationFailure } from './failures.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// Europe/Moscow has used UTC+03:00 without seasonal changes since 2014.
const MOSCOW_OFFSET = 3 * 60 * MINUTE;
const WINDOW_DAYS = 14;
const OPENING_HOUR = 9;
const CLOSING_HOUR = 18;

function windowFirstDay(now: Date) {
  const ownerNow = new Date(now.getTime() + MOSCOW_OFFSET);
  return (
    Date.UTC(ownerNow.getUTCFullYear(), ownerNow.getUTCMonth(), ownerNow.getUTCDate()) +
    (ownerNow.getUTCHours() >= CLOSING_HOUR ? DAY : 0)
  );
}

function workingDay(day: number) {
  const weekday = new Date(day).getUTCDay();
  return {
    isWorking: weekday !== 0 && weekday !== 6,
    opening: day + OPENING_HOUR * 60 * MINUTE - MOSCOW_OFFSET,
    closing: day + CLOSING_HOUR * 60 * MINUTE - MOSCOW_OFFSET,
  };
}

// Listing and confirmation share the same admissibility rules; only
// confirmation turns a refusal into an operation failure.
function slotFailure(start: number, durationMinutes: number, now: Date, firstDay: number) {
  if (start <= now.getTime())
    return new OperationFailure(
      'invalid',
      'SLOT_IN_PAST',
      'Начало встречи уже прошло. Выберите другое время',
    );
  const ownerStart = new Date(start + MOSCOW_OFFSET);
  const day = Date.UTC(
    ownerStart.getUTCFullYear(),
    ownerStart.getUTCMonth(),
    ownerStart.getUTCDate(),
  );
  if (day < firstDay || day >= firstDay + WINDOW_DAYS * DAY)
    return new OperationFailure(
      'invalid',
      'SLOT_OUTSIDE_WINDOW',
      'Время вне актуального окна записи. Выберите другой слот',
    );
  const { isWorking, opening, closing } = workingDay(day);
  const end = start + durationMinutes * MINUTE;
  if (!isWorking || start < opening || end > closing)
    return new OperationFailure(
      'invalid',
      'SLOT_OUTSIDE_WORKING_HOURS',
      'Интервал вне рабочего времени',
    );
  if ((start - opening) % (durationMinutes * MINUTE) !== 0)
    return new OperationFailure(
      'invalid',
      'SLOT_OFF_GRID',
      'Начало должно соответствовать сетке длительности встречи от 09:00',
    );
  return undefined;
}

export function validateSlot(start: number, durationMinutes: number, now: Date) {
  const failure = slotFailure(start, durationMinutes, now, windowFirstDay(now));
  if (failure) throw failure;
  return start + durationMinutes * MINUTE;
}

export function calculateAvailability(
  durationMinutes: number,
  now: Date,
  occupied: { startsAt: number; endsAt: number }[],
) {
  const firstDay = windowFirstDay(now);
  const slots: { startsAt: string; endsAt: string }[] = [];
  for (let day = firstDay; day < firstDay + WINDOW_DAYS * DAY; day += DAY) {
    const { isWorking, opening, closing } = workingDay(day);
    if (!isWorking) continue;
    for (
      let start = opening;
      start + durationMinutes * MINUTE <= closing;
      start += durationMinutes * MINUTE
    ) {
      const end = start + durationMinutes * MINUTE;
      if (slotFailure(start, durationMinutes, now, firstDay)) continue;
      if (occupied.some((booking) => start < booking.endsAt && end > booking.startsAt)) continue;
      slots.push({ startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() });
    }
  }
  return {
    serverNow: now.toISOString(),
    ownerTimeZone: 'Europe/Moscow',
    windowStartDate: new Date(firstDay).toISOString().slice(0, 10),
    windowEndDate: new Date(firstDay + (WINDOW_DAYS - 1) * DAY).toISOString().slice(0, 10),
    slots,
  };
}
