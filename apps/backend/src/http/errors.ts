import type { FastifyInstance } from 'fastify';
import { OperationFailure } from '../domain/failures.js';
import { storageFailure } from '../storage/errors.js';

const operationStatus = { invalid: 400, 'not-found': 404, conflict: 409 } as const;

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof OperationFailure) {
      return reply.code(operationStatus[error.kind]).send({
        code: error.code,
        message: error.message,
        ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
      });
    }
    const failure = storageFailure(error);
    if (failure) {
      if (failure.code === 'STORAGE_UNAVAILABLE') request.log.error(error);
      return reply.code(503).send(failure);
    }
    const details = error as { statusCode?: number };
    if (details.statusCode && details.statusCode >= 400 && details.statusCode < 500) {
      return reply.code(400).send({ code: 'VALIDATION_ERROR', message: 'Некорректный запрос' });
    }
    request.log.error(error);
    return reply.code(500).send({ code: 'INTERNAL_ERROR', message: 'Не удалось выполнить запрос' });
  });
}
