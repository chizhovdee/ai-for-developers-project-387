import type { QueryClient } from '@tanstack/react-query';
import { getAvailabilityQueryKey } from '@calendar/api-client/query';
import { apiOptions } from './client';

export function markAvailabilityStale(cache: QueryClient) {
  // Occupied intervals span every type. Keep the generated operation identity,
  // omitting only the path to match all its cached type-specific snapshots.
  const { _id, baseUrl } = getAvailabilityQueryKey({ ...apiOptions(), path: { id: 0 } })[0];
  void cache.invalidateQueries({ queryKey: [{ _id, baseUrl }], refetchType: 'none' });
}
