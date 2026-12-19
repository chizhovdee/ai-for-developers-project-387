import { createRootRoute, createRoute, Link, Outlet, redirect } from '@tanstack/react-router';
import './App.css';
import './components/meeting-presentation.css';
import './components/navigation.css';
import { SiteNavigation } from './components/SiteNavigation';
import { LandingPage } from './pages/LandingPage';
import { MeetingTypesPage } from './pages/MeetingTypesPage';
import { MeetingTypePage } from './pages/MeetingTypePage';
import { OwnerTypesPage } from './pages/OwnerTypesPage';
import { BookingPage } from './pages/BookingPage';
import { OwnerMeetingsPage } from './pages/OwnerMeetingsPage';

function App() {
  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/">
          <svg
            className="brand-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v4M17 3v4M3 11h18M8 16h3" />
          </svg>
          <span>Запись на звонок</span>
        </Link>
        <SiteNavigation />
      </header>
      <Outlet />
    </div>
  );
}

const rootRoute = createRootRoute({ component: App });
const landingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: LandingPage,
});
const bookingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/book',
  component: MeetingTypesPage,
});

const ownerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/owner',
  beforeLoad: () => {
    throw redirect({ to: '/owner/types', replace: true });
  },
});
const ownerTypesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/owner/types',
  component: OwnerTypesPage,
});
const ownerMeetingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/owner/meetings',
  component: OwnerMeetingsPage,
});
const typeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/book/$code',
  component: () => <MeetingTypePage code={typeRoute.useParams().code} />,
});
const permanentBookingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/bookings/$id',
  component: () => (
    <BookingPage
      key={permanentBookingRoute.useParams().id}
      id={permanentBookingRoute.useParams().id}
    />
  ),
});

export const routeTree = rootRoute.addChildren([
  landingRoute,
  bookingRoute,
  ownerRoute,
  ownerTypesRoute,
  ownerMeetingsRoute,
  typeRoute,
  permanentBookingRoute,
]);
