import type { DatabaseSync } from 'node:sqlite';

export type RouteContext = { db: DatabaseSync; clock: () => Date };
