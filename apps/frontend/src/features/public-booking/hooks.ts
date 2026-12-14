import { useQuery } from '@tanstack/react-query';
import { availabilityOptions, publicTypeOptions } from '../../api/queries';

export const usePublicType = (code: string) => useQuery(publicTypeOptions(code));
export const useAvailability = (id: number) => useQuery(availabilityOptions(id));
