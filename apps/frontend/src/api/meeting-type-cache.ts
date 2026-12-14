import type { QueryClient } from '@tanstack/react-query';
import type { MeetingType, MeetingTypeList } from '@calendar/api-client';
import {
  getBookingQueryKey,
  getMeetingTypeByCodeQueryKey,
  listBookingsQueryKey,
  listMeetingTypesQueryKey,
} from '@calendar/api-client/query';
import { apiOptions } from './client';
import { markAvailabilityStale } from './availability-cache';

export const refreshMeetingTypes = (cache: QueryClient) =>
  cache.invalidateQueries({ queryKey: listMeetingTypesQueryKey(apiOptions()) });

export async function recordDeletedType(cache: QueryClient, item: MeetingType) {
  await cache.cancelQueries({ queryKey: listMeetingTypesQueryKey(apiOptions()) });
  cache.setQueryData<MeetingTypeList>(
    listMeetingTypesQueryKey(apiOptions()),
    (current) =>
      current && { ...current, items: current.items.filter((type) => type.id !== item.id) },
  );
  void cache.invalidateQueries({
    queryKey: getMeetingTypeByCodeQueryKey({ ...apiOptions(), path: { code: item.code } }),
    refetchType: 'none',
  });
  markAvailabilityStale(cache);
  const { _id, baseUrl } = getBookingQueryKey({ ...apiOptions(), path: { id: 0 } })[0];
  void cache.invalidateQueries({ queryKey: [{ _id, baseUrl }], refetchType: 'none' });
  void cache.invalidateQueries({
    queryKey: listBookingsQueryKey(apiOptions()),
    refetchType: 'none',
  });
}
