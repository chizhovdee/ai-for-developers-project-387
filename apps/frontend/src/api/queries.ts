import {
  getAvailabilityOptions,
  getBookingOptions,
  getMeetingTypeByCodeOptions,
  listBookingsOptions,
  listMeetingTypesOptions,
} from '@calendar/api-client/query';
import { apiOptions } from './client';

// Same-origin SDK options are shared by reads and explicit recovery, without React.
export const meetingTypesOptions = () => listMeetingTypesOptions(apiOptions());
export const publicTypeOptions = (code: string) =>
  getMeetingTypeByCodeOptions({ ...apiOptions(), path: { code } });
export const availabilityOptions = (id: number) =>
  getAvailabilityOptions({ ...apiOptions(), path: { id } });
export const bookingOptions = (id: number) => getBookingOptions({ ...apiOptions(), path: { id } });
export const ownerMeetingsOptions = () => listBookingsOptions(apiOptions());
