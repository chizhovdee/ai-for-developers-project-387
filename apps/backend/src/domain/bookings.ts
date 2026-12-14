import { OperationFailure } from './failures.js';

export type BookingInput = ReturnType<typeof normalizeBooking>;

export function requireMatchingAttempt(saved: BookingInput, input: BookingInput) {
  for (const field of ['meetingTypeId', 'startsAt', 'guestName', 'guestEmail', 'note'] as const) {
    if (saved[field] !== input[field])
      throw new OperationFailure(
        'conflict',
        'REQUEST_ID_REUSED',
        'Идентификатор подтверждения уже использован с другими данными',
      );
  }
}

export function requireCancellable(
  booking: { status: 'confirmed' | 'cancelled'; endsAt: number },
  now: Date,
) {
  if (booking.status !== 'cancelled' && booking.endsAt <= now.getTime())
    throw new OperationFailure('conflict', 'BOOKING_ALREADY_ENDED', 'Время встречи прошло');
}

function invalid(field: string, message: string): never {
  throw new OperationFailure('invalid', 'VALIDATION_ERROR', 'Проверьте поля формы', [
    { field, message },
  ]);
}

export function normalizeBooking(body: unknown) {
  const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  function text(field: string, max: number) {
    const raw = input[field];
    if (typeof raw !== 'string') invalid(field, 'Введите текст');
    const value = raw.trim();
    if (!value || value.length > max) invalid(field, `От 1 до ${max} символов`);
    return value;
  }
  const meetingTypeId = input['meetingTypeId'];
  if (
    typeof meetingTypeId !== 'number' ||
    !Number.isSafeInteger(meetingTypeId) ||
    meetingTypeId < 1
  )
    invalid('meetingTypeId', 'Некорректный тип встречи');
  const startsAt = text('startsAt', 24);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(startsAt) ||
    !Number.isFinite(Date.parse(startsAt)) ||
    new Date(startsAt).toISOString() !== startsAt
  )
    invalid('startsAt', 'Нужен момент UTC с миллисекундами и Z');
  const requestId = text('requestId', 36).toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId))
    invalid('requestId', 'Нужен UUID v4');
  const guestName = text('guestName', 100);
  const guestEmail = text('guestEmail', 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail))
    invalid('guestEmail', 'Введите корректный email');
  const rawNote = input['note'];
  if (rawNote != null && typeof rawNote !== 'string') invalid('note', 'Введите текст');
  const note = typeof rawNote === 'string' ? rawNote.trim() : '';
  if (note.length > 2000) invalid('note', 'Не более 2000 символов');
  return {
    meetingTypeId,
    startsAt: Date.parse(startsAt),
    guestName,
    guestEmail,
    note: note || null,
    requestId,
  };
}
