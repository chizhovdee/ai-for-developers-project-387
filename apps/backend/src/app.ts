import Fastify from 'fastify';
import { defaultDatabasePath, openStorage } from './storage/connection.js';
import { registerBookingRoutes } from './http/bookings.js';
import { registerMeetingTypeRoutes } from './http/meeting-types.js';
import { registerErrorHandler } from './http/errors.js';
import { registerFrontendRoutes } from './http/frontend.js';

export async function buildApp({
  serveFrontend = false,
  databasePath = defaultDatabasePath,
  clock = () => new Date(),
} = {}) {
  const app = Fastify({ logger: true });
  const db = openStorage(databasePath);
  app.addHook('onClose', async () => db.close());
  registerErrorHandler(app);
  app.get('/api/health', async () => ({ status: 'ok' }));
  const context = { db, clock };
  registerBookingRoutes(app, context);
  registerMeetingTypeRoutes(app, context);
  if (serveFrontend) await registerFrontendRoutes(app);
  return app;
}
