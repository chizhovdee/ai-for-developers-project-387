import type { FastifyInstance } from 'fastify';
import {
  createMeetingType,
  deleteMeetingType,
  listMeetingTypes,
  readMeetingTypeByCode,
} from '../services/meeting-types.js';
import { getAvailability } from '../services/scheduling.js';
import type { RouteContext } from './context.js';
import { positiveId } from './parameters.js';

export function registerMeetingTypeRoutes(app: FastifyInstance, { db, clock }: RouteContext) {
  app.get('/api/meeting-types', async () => listMeetingTypes(db));
  app.post<{ Body: unknown }>('/api/meeting-types', async (request, reply) =>
    reply.code(201).send(createMeetingType(db, request.body)),
  );
  app.delete<{ Params: { id: string } }>('/api/meeting-types/:id', async (request, reply) => {
    deleteMeetingType(db, positiveId(request.params.id));
    return reply.code(204).send();
  });
  app.get<{ Params: { code: string } }>('/api/meeting-types/by-code/:code', async (request) =>
    readMeetingTypeByCode(db, request.params.code),
  );
  app.get<{ Params: { id: string } }>('/api/meeting-types/:id/availability', async (request) =>
    getAvailability(db, positiveId(request.params.id, 'Некорректный id типа встречи'), clock()),
  );
}
