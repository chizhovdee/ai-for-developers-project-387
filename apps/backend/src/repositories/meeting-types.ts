import type { DatabaseSync } from 'node:sqlite';
import type { MeetingType } from '../domain/meeting-types.js';

type ActiveMeetingType = Omit<MeetingType, 'deleted'>;
type MeetingTypeRow = ActiveMeetingType & { deleted: number };
const columns = 'id, code, name, description, durationMinutes';

function project(row: MeetingTypeRow | undefined): MeetingType | undefined {
  return row ? { ...row, deleted: Boolean(row.deleted) } : undefined;
}

// Repositories use the caller's connection/transaction; they never acquire a lock.
export function listActive(db: DatabaseSync) {
  return db
    .prepare(`SELECT ${columns} FROM meeting_types WHERE deleted = 0 ORDER BY id`)
    .all() as ActiveMeetingType[];
}

export function findById(db: DatabaseSync, id: number) {
  const row = db.prepare(`SELECT ${columns}, deleted FROM meeting_types WHERE id = ?`).get(id) as
    | MeetingTypeRow
    | undefined;
  return project(row);
}

export function findByCode(db: DatabaseSync, code: string) {
  const row = db
    .prepare(`SELECT ${columns}, deleted FROM meeting_types WHERE code = ?`)
    .get(code) as MeetingTypeRow | undefined;
  return project(row);
}

export function insert(db: DatabaseSync, input: Omit<ActiveMeetingType, 'id'>): ActiveMeetingType {
  const result = db
    .prepare(
      'INSERT INTO meeting_types (code, name, description, durationMinutes) VALUES (?, ?, ?, ?)',
    )
    .run(input.code, input.name, input.description, input.durationMinutes);
  return db
    .prepare(`SELECT ${columns} FROM meeting_types WHERE id = ?`)
    .get(result.lastInsertRowid) as ActiveMeetingType;
}

export function markDeleted(db: DatabaseSync, id: number) {
  db.prepare('UPDATE meeting_types SET deleted = 1 WHERE id = ?').run(id);
}
