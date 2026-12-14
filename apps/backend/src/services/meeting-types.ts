import type { DatabaseSync } from 'node:sqlite';
import { writerTransaction } from '../storage/transaction.js';
import { isMeetingTypeCodeTaken } from '../storage/errors.js';
import { OperationFailure } from '../domain/failures.js';
import {
  requireAvailableType,
  validateCode,
  validateMeetingType,
} from '../domain/meeting-types.js';
import * as types from '../repositories/meeting-types.js';

export function listMeetingTypes(db: DatabaseSync) {
  return { items: types.listActive(db) };
}

export function createMeetingType(db: DatabaseSync, body: unknown) {
  const input = validateMeetingType(body);
  try {
    return types.insert(db, input);
  } catch (error) {
    if (isMeetingTypeCodeTaken(error)) {
      throw new OperationFailure('conflict', 'MEETING_TYPE_CODE_TAKEN', 'Этот код уже занят', [
        { field: 'code', message: 'Этот код уже занят' },
      ]);
    }
    throw error;
  }
}

export function readMeetingTypeByCode(db: DatabaseSync, code: string) {
  const type = requireAvailableType(types.findByCode(db, validateCode(code)), 'read');
  const { deleted: _deleted, ...available } = type;
  return available;
}

// Serialize with confirmation's writer transaction. Success is reported only
// after commit; a failed commit leaves neither deletion nor an open transaction.
export function deleteMeetingType(db: DatabaseSync, id: number) {
  writerTransaction(db, () => {
    if (!types.findById(db, id))
      throw new OperationFailure('not-found', 'MEETING_TYPE_NOT_FOUND', 'Тип встречи не найден');
    types.markDeleted(db, id);
  });
}
