import { Link } from '@tanstack/react-router';
import { BookingDetails } from '../features/view-booking/BookingDetails';

export function BookingPage({ id }: { id: string }) {
  return (
    <main className="types-page booking-page">
      <BookingDetails id={id} />
      <Link className="text-link" to="/book">
        Все типы встреч
      </Link>
    </main>
  );
}
