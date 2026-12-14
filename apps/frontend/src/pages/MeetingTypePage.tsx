import { Link } from '@tanstack/react-router';
import { TypeDetails } from '../features/public-booking/TypeDetails';

export function MeetingTypePage({ code }: { code: string }) {
  return (
    <main className="types-page">
      <TypeDetails key={code} code={code} />
      <Link className="text-link" to="/book">
        Все типы встреч
      </Link>
    </main>
  );
}
