import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

export async function registerFrontendRoutes(app: FastifyInstance) {
  await app.register(fastifyStatic, {
    root: path.resolve(import.meta.dirname, '../../../frontend/dist'),
    cacheControl: false,
  });
  for (const route of [
    '/book',
    '/book/:code',
    '/bookings/:id',
    '/owner',
    '/owner/types',
    '/owner/meetings',
  ]) {
    app.get(route, async (_request, reply) => reply.sendFile('index.html'));
  }
}
