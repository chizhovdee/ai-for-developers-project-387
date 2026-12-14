import type { Slot } from '@calendar/api-client';

export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

export function guestZone(timeZone: string | undefined) {
  try {
    if (!timeZone) throw new Error('Missing device zone');
    new Intl.DateTimeFormat('ru', { timeZone }).format();
    return { timeZone, fallback: false };
  } catch {
    return { timeZone: 'Europe/Moscow', fallback: true };
  }
}

export function localDate(instant: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const part = (type: string) => parts.find((item) => item.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function intervalLabel(slot: Slot, timeZone: string) {
  const format = new Intl.DateTimeFormat('ru', {
    timeZone,
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${format.format(new Date(slot.startsAt))} — ${format.format(new Date(slot.endsAt))}`;
}

// The day heading supplies the local start date; the accessible label keeps the full interval.
export function slotTimeLabel(slot: Slot, timeZone: string) {
  const format = new Intl.DateTimeFormat('ru', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
  });
  return format.format(new Date(slot.startsAt));
}
