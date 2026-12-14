import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createBookingMutation } from '@calendar/api-client/query';
import type { ApiError, BookingResult, CreateBooking } from '@calendar/api-client';
import { apiFailure, apiOptions } from '../../api/client';
import { recordBooking } from '../../api/booking-cache';

const calendarRefusals = new Set([
  'SLOT_CONFLICT',
  'SLOT_IN_PAST',
  'SLOT_OUTSIDE_WINDOW',
  'SLOT_OUTSIDE_WORKING_HOURS',
  'SLOT_OFF_GRID',
  'MEETING_TYPE_UNAVAILABLE',
]);

// An attempt is intent, not server cache. Technical errors (including aborts)
// cannot establish rollback. Only a definite refusal releases this frozen UUID.
export function useConfirmationAttempt() {
  const cache = useQueryClient();
  const mutation = useMutation({ ...createBookingMutation(apiOptions()), retry: false });
  const attempt = useRef<Readonly<CreateBooking> | undefined>(undefined);
  const sending = useRef(false);
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [failure, setFailure] = useState<ApiError>();

  async function confirm(
    payload: Omit<CreateBooking, 'requestId'>,
  ): Promise<{ booking: BookingResult } | { calendar: true } | undefined> {
    if (sending.current) return;
    sending.current = true;
    setPending(true);
    setFailure(undefined);
    attempt.current ??= Object.freeze({ ...payload, requestId: crypto.randomUUID() });
    try {
      const result = await mutation.mutateAsync({ body: attempt.current });
      await recordBooking(cache, result);
      return { booking: result };
    } catch (error) {
      const refusal = apiFailure(error);
      // A 2xx whose body could not be consumed is not a refusal: the write
      // may already be committed, so retain its exact payload and UUID.
      if (refusal && refusal.status >= 400 && refusal.status < 500) {
        attempt.current = undefined;
        setUnknown(false);
        setFailure(refusal);
        if (calendarRefusals.has(refusal.code)) return { calendar: true };
      } else {
        setUnknown(true);
        setFailure({
          code: 'UNKNOWN_RESULT',
          message:
            'Не удалось подтвердить результат. Проверьте соединение и повторите прежнюю попытку.',
        });
      }
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  return { confirm, pending, unknown, failure };
}
