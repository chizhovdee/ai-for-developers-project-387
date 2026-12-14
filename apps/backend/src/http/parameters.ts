import { OperationFailure } from '../domain/failures.js';

export function positiveId(value: string, message = 'Некорректный id') {
  const id = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(id))
    throw new OperationFailure('invalid', 'VALIDATION_ERROR', message);
  return id;
}
