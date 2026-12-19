import { Link } from '@tanstack/react-router';

export function SiteNavigation() {
  return (
    <nav className="site-navigation" aria-label="Основная навигация">
      <Link to="/book">Записаться</Link>
      <Link to="/owner">Админка</Link>
    </nav>
  );
}
