import { Link } from '@tanstack/react-router';

export function OwnerNavigation() {
  return (
    <nav className="owner-navigation" aria-label="Разделы владельца">
      <Link to="/owner/types">Типы встреч</Link>
      <Link to="/owner/meetings">Предстоящие и текущие встречи</Link>
    </nav>
  );
}
