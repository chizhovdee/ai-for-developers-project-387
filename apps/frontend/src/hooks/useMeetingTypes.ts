import { useQuery } from '@tanstack/react-query';
import { meetingTypesOptions } from '../api/queries';

export const useMeetingTypes = () => useQuery(meetingTypesOptions());
