import { useMutation, useQueryClient } from '@tanstack/react-query';
import { cancelBookingMutation } from '@calendar/api-client/query';
import { apiOptions } from '../../api/client';
import { bookingOptions } from '../../api/queries';
import { recordBooking } from '../../api/booking-cache';

export function useCancelBooking() {
  const cache = useQueryClient();
  return useMutation({
    ...cancelBookingMutation(apiOptions()),
    retry: false,
    onSuccess: (result) => recordBooking(cache, result),
  });
}

export function useReadBooking() {
  const cache = useQueryClient();
  return async (id: number) => {
    const result = await cache.fetchQuery({
      ...bookingOptions(id),
      staleTime: 0,
    });
    await recordBooking(cache, result);
    return result;
  };
}
