import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createMeetingTypeMutation, deleteMeetingTypeMutation } from '@calendar/api-client/query';
import type { MeetingType } from '@calendar/api-client';
import { apiOptions } from '../../api/client';
import { recordDeletedType, refreshMeetingTypes } from '../../api/meeting-type-cache';

export function useCreateType() {
  const cache = useQueryClient();
  return useMutation({
    ...createMeetingTypeMutation(apiOptions()),
    retry: false,
    onSuccess: () => refreshMeetingTypes(cache),
  });
}

export function useDeleteType(item: MeetingType) {
  const cache = useQueryClient();
  return useMutation({
    ...deleteMeetingTypeMutation(apiOptions()),
    retry: false,
    onSuccess: () => recordDeletedType(cache, item),
  });
}
