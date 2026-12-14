import type { FastifyInstance } from 'fastify';
import { cancelBooking, confirmBooking, listBookings, readBooking } from '../services/bookings.js';
import type { RouteContext } from './context.js';
import { positiveId } from './parameters.js';

export function registerBookingRoutes(app: FastifyInstance, { db, clock }: RouteContext) {
  app.get('/api/bookings', async () => listBookings(db, clock()));
  app.post<{ Body: unknown }>('/api/bookings', async (request, reply) => {
    const { created, result } = confirmBooking(db, request.body, clock);
    return reply.code(created ? 201 : 200).send(result);
  });
  app.get<{ Params: { id: string } }>('/api/bookings/:id', async (request) =>
    readBooking(db, positiveId(request.params.id), clock()),
  );
  app.post<{ Params: { id: string } }>('/api/bookings/:id/cancel', async (request) =>
    cancelBooking(db, positiveId(request.params.id), clock),
  );
}
