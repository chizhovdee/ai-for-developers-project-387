import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

const projectRoot = path.resolve(import.meta.dirname, '..');
const oxlint = path.join(projectRoot, 'node_modules/.bin/oxlint');

async function createFixture(files: Record<string, string>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'import-boundaries-'));
  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const config = JSON.parse(
    await readFile(path.join(projectRoot, '.oxlintrc.json'), 'utf8'),
  ) as Record<string, unknown> & { $schema?: string };
  delete config.$schema;
  await writeFile(path.join(directory, '.oxlintrc.json'), JSON.stringify(config, null, 2));

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(directory, relativePath);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, contents);
  }

  return directory;
}

type OxlintDiagnostic = {
  code: string;
  filename: string;
  help?: string;
};

function parseDiagnostics(output: string): OxlintDiagnostic[] {
  try {
    return (JSON.parse(output) as { diagnostics?: OxlintDiagnostic[] }).diagnostics ?? [];
  } catch {
    throw new Error(`oxlint did not return JSON:\n${output}`);
  }
}

function lint(directory: string, files: string[]) {
  const result = spawnSync(
    oxlint,
    ['--config', '.oxlintrc.json', '--format=json', '--deny-warnings', ...files],
    {
      cwd: directory,
      encoding: 'utf8',
      timeout: 30_000,
    },
  );
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  return { status: result.status, diagnostics: parseDiagnostics(output) };
}

function restricted(diagnostics: OxlintDiagnostic[], filename: string, help: string): boolean {
  return diagnostics.some(
    (diagnostic) =>
      diagnostic.filename === filename &&
      diagnostic.code === 'eslint(no-restricted-imports)' &&
      diagnostic.help?.includes(help) === true,
  );
}

test('import boundaries reject documented architecture violations', async () => {
  const directory = await createFixture({
    'apps/backend/src/domain/violation.ts': [
      "import { openStorage } from '../storage/connection.js';",
      'export const violation = openStorage;',
    ].join('\n'),
    'apps/backend/src/repositories/violation.ts': [
      "import { router } from '../http/bookings.js';",
      'export const violation = router;',
    ].join('\n'),
    'apps/backend/src/services/violation.ts': [
      "import { router } from '../http/bookings.js';",
      'export const violation = router;',
    ].join('\n'),
    'apps/backend/src/storage/violation.ts': [
      "import { confirmBooking } from '../services/bookings.js';",
      'export const violation = confirmBooking;',
    ].join('\n'),
    'apps/backend/src/http/violation.ts': [
      "import { findById } from '../repositories/meeting-types.js';",
      'export const violation = findById;',
    ].join('\n'),
    'apps/backend/src/http/violation-storage.ts': [
      "import { openStorage } from '../storage/connection.js';",
      'export const violation = openStorage;',
    ].join('\n'),
    'apps/frontend/src/api/violation.ts': [
      "import { LandingPage } from '../pages/LandingPage';",
      'export const violation = LandingPage;',
    ].join('\n'),
    'apps/frontend/src/components/violation.ts': [
      "import { BookingDetails } from '../features/view-booking/BookingDetails';",
      'export const violation = BookingDetails;',
    ].join('\n'),
    'apps/frontend/src/features/public-booking/violation.ts': [
      "import { LandingPage } from '../../pages/LandingPage';",
      'export const violation = LandingPage;',
    ].join('\n'),
    'apps/frontend/src/helpers/violation.ts': [
      "import { useState } from 'react';",
      'export const violation = useState;',
    ].join('\n'),
    'apps/frontend/src/hooks/violation.ts': [
      "import { BookingDetails } from '../features/view-booking/BookingDetails';",
      'export const violation = BookingDetails;',
    ].join('\n'),
    'apps/frontend/src/pages/violation.ts': [
      "import { apiFailure } from '../api/client';",
      'export const violation = apiFailure;',
    ].join('\n'),
  });

  const result = lint(directory, [
    'apps/backend/src/domain/violation.ts',
    'apps/backend/src/repositories/violation.ts',
    'apps/backend/src/services/violation.ts',
    'apps/backend/src/storage/violation.ts',
    'apps/backend/src/http/violation.ts',
    'apps/backend/src/http/violation-storage.ts',
    'apps/frontend/src/api/violation.ts',
    'apps/frontend/src/components/violation.ts',
    'apps/frontend/src/features/public-booking/violation.ts',
    'apps/frontend/src/helpers/violation.ts',
    'apps/frontend/src/hooks/violation.ts',
    'apps/frontend/src/pages/violation.ts',
  ]);

  expect(result.status).toBe(1);
  expect(result.diagnostics).toHaveLength(12);
  expect(
    result.diagnostics.every((diagnostic) => diagnostic.code === 'eslint(no-restricted-imports)'),
  ).toBe(true);
  expect(
    restricted(
      result.diagnostics,
      'apps/backend/src/domain/violation.ts',
      'domain не зависит от services/repositories/storage/http',
    ),
  ).toBe(true);
  expect(
    restricted(
      result.diagnostics,
      'apps/backend/src/repositories/violation.ts',
      'repositories не вызывают services/http',
    ),
  ).toBe(true);
  expect(
    restricted(
      result.diagnostics,
      'apps/backend/src/services/violation.ts',
      'services не зависят от http',
    ),
  ).toBe(true);
  expect(
    restricted(
      result.diagnostics,
      'apps/backend/src/storage/violation.ts',
      'storage не зависит от services/repositories/http',
    ),
  ).toBe(true);
  expect(
    restricted(
      result.diagnostics,
      'apps/backend/src/http/violation.ts',
      'http-адаптер вызывает service, а не repositories',
    ),
  ).toBe(true);
  expect(
    restricted(
      result.diagnostics,
      'apps/backend/src/http/violation-storage.ts',
      'http-адаптер не управляет storage connection/transaction',
    ),
  ).toBe(true);
  for (const filename of [
    'apps/frontend/src/api/violation.ts',
    'apps/frontend/src/components/violation.ts',
    'apps/frontend/src/hooks/violation.ts',
  ]) {
    expect(
      restricted(result.diagnostics, filename, 'Нижний модуль не импортирует pages/features'),
    ).toBe(true);
  }
  expect(
    restricted(
      result.diagnostics,
      'apps/frontend/src/features/public-booking/violation.ts',
      'feature не импортирует page',
    ),
  ).toBe(true);
  expect(
    restricted(
      result.diagnostics,
      'apps/frontend/src/helpers/violation.ts',
      'helpers — расчёты без React',
    ),
  ).toBe(true);
  expect(
    restricted(
      result.diagnostics,
      'apps/frontend/src/pages/violation.ts',
      'page не разбирает HTTP-статусы/доменные коды',
    ),
  ).toBe(true);
});

test('import boundaries allow composition, feature reuse and SDK types in helpers', async () => {
  const directory = await createFixture({
    'apps/backend/src/http/valid.ts': [
      "import { confirmBooking } from '../services/bookings.js';",
      'export const valid = confirmBooking;',
    ].join('\n'),
    'apps/frontend/src/features/public-booking/valid.ts': [
      "import { availabilityOptions } from '../../api/queries';",
      'export const valid = availabilityOptions;',
    ].join('\n'),
    'apps/frontend/src/helpers/valid.ts': [
      "import type { Slot } from '@calendar/api-client';",
      'export type Valid = Slot;',
    ].join('\n'),
    'apps/frontend/src/pages/valid.ts': [
      "import { BookingDetails } from '../features/view-booking/BookingDetails';",
      'export const valid = BookingDetails;',
    ].join('\n'),
  });

  const result = lint(directory, [
    'apps/backend/src/http/valid.ts',
    'apps/frontend/src/features/public-booking/valid.ts',
    'apps/frontend/src/helpers/valid.ts',
    'apps/frontend/src/pages/valid.ts',
  ]);

  expect(result.status).toBe(0);
  expect(result.diagnostics).toEqual([]);
});
