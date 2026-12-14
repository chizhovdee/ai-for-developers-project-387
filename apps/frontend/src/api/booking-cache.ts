import type { QueryClient } from '@tanstack/react-query';
import type { BookingList, BookingResult } from '@calendar/api-client';
import { getBookingQueryKey, listBookingsQueryKey } from '@calendar/api-client/query';
import { apiOptions } from './client';
import { markAvailabilityStale } from './availability-cache';

export async function recordBooking(cache: QueryClient, result: BookingResult) {
  // Reads started before the authoritative write must not overwrite it later.
  await cache.cancelQueries({
    queryKey: getBookingQueryKey({ ...apiOptions(), path: { id: result.booking.id } }),
  });
  await cache.cancelQueries({ queryKey: listBookingsQueryKey(apiOptions()) });
  cache.setQueryData(
    getBookingQueryKey({ ...apiOptions(), path: { id: result.booking.id } }),
    result,
  );
  if (result.booking.status === 'cancelled' || result.booking.endsAt <= result.serverNow) {
    // Authoritative removal precedes any fallible refresh of the owner's snapshot.
    cache.setQueryData<BookingList>(
      listBookingsQueryKey(apiOptions()),
      (current) =>
        current && {
          ...current,
          items: current.items.filter((item) => item.id !== result.booking.id),
        },
    );
  }
  void cache.invalidateQueries({
    queryKey: listBookingsQueryKey(apiOptions()),
    refetchType: 'none',
  });
  markAvailabilityStale(cache);
}
