import { OwnerNavigation } from '../components/OwnerNavigation';
import { OwnerMeetingsSnapshot } from '../features/owner-meetings/OwnerMeetingsSnapshot';

export function OwnerMeetingsPage() {
  return (
    <main className="types-page booking-page">
      <OwnerNavigation />
      <OwnerMeetingsSnapshot />
    </main>
  );
}
