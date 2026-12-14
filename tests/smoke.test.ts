import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, onTestFinished, test } from 'vitest';
import {
  createMeetingType,
  deleteMeetingType,
  createBooking,
  cancelBooking,
  getBooking,
  getHealth,
  getMeetingTypeByCode,
  getAvailability,
  listMeetingTypes,
  listBookings,
} from '../packages/api-client/src/generated';
import { startProduction } from './helpers/production';
import { holdWriter } from './helpers/held-writer';
import { insertBooking } from './helpers/bookings';
import { randomUUID } from 'node:crypto';

const storageBusy = { code: 'STORAGE_BUSY', message: 'Хранилище занято. Повторите запрос' };

async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-http-'));
  const databasePath = path.join(directory, 'calendar.sqlite');
  const servers: Awaited<ReturnType<typeof startProduction>>[] = [];
  onTestFinished(async () => {
    await Promise.all(servers.map((server) => server.stop()));
    await rm(directory, { recursive: true, force: true });
  });
  async function start(
    now?: string,
    insertGate?: string,
    cancellationGate?: string,
    writerGate?: { path: string; operation: 'booking' | 'delete' },
  ) {
    const server = await startProduction(
      databasePath,
      now,
      insertGate,
      cancellationGate,
      writerGate,
    );
    servers.push(server);
    return server;
  }
  return { start, databasePath };
}

test('owner list is an ordered server-time snapshot across all types, including deleted types and distant meetings', async () => {
  const { start, databasePath } = await fixture();
  const now = '2026-12-28T07:00:00.000Z';
  const { address: baseUrl } = await start(now);
  const empty = await listBookings({ baseUrl, throwOnError: true });
  expect(empty.response.status).toBe(200);
  expect(empty.data).toEqual({ serverNow: now, items: [] });
  for (const [code, durationMinutes] of [
    ['short', 30],
    ['long', 60],
  ] as const) {
    await createMeetingType({
      baseUrl,
      body: { code, durationMinutes, name: code, description: 'Вопросы' },
      throwOnError: true,
    });
  }
  // Deliberately insert out of chronological order, outside the availability window too.
  insertBooking(databasePath, 2, '2027-03-01T07:00:00.000Z', '2027-03-01T08:00:00.000Z');
  insertBooking(databasePath, 1, now, '2026-12-28T07:30:00.000Z');
  insertBooking(databasePath, 2, '2026-12-28T06:00:00.000Z', now);
  insertBooking(
    databasePath,
    1,
    '2026-12-28T07:30:00.000Z',
    '2026-12-28T08:00:00.000Z',
    'cancelled',
  );
  insertBooking(databasePath, 1, '2026-12-27T06:00:00.000Z', '2026-12-27T06:30:00.000Z');
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec(
      "UPDATE meeting_types SET deleted = 1 WHERE id = 2; UPDATE bookings SET note = '' WHERE id = 2",
    );
  } finally {
    db.close();
  }
  const response = await listBookings({ baseUrl, throwOnError: true });
  expect(response.response.status).toBe(200);
  expect(response.data).toEqual({
    serverNow: now,
    items: [
      {
        id: 2,
        meetingTypeId: 1,
        meetingTypeCode: 'short',
        meetingTypeName: 'short',
        durationMinutes: 30,
        meetingTypeDeleted: false,
        startsAt: now,
        endsAt: '2026-12-28T07:30:00.000Z',
        guestName: 'Вымышленный гость',
        guestEmail: 'guest@example.test',
        note: null,
        status: 'confirmed',
      },
      {
        id: 1,
        meetingTypeId: 2,
        meetingTypeCode: 'long',
        meetingTypeName: 'long',
        durationMinutes: 60,
        meetingTypeDeleted: true,
        startsAt: '2027-03-01T07:00:00.000Z',
        endsAt: '2027-03-01T08:00:00.000Z',
        guestName: 'Вымышленный гость',
        guestEmail: 'guest@example.test',
        note: 'Вымышленная заметка',
        status: 'confirmed',
      },
    ],
  });
  const { address: later } = await start('2026-12-28T07:00:00.001Z');
  const current = await listBookings({ baseUrl: later, throwOnError: true });
  expect(current.data.items.map((item) => item.id)).toEqual([2, 1]);
  const { address: ending } = await start('2026-12-28T07:30:00.000Z');
  const ended = await listBookings({ baseUrl: ending, throwOnError: true });
  expect(ended.data.items.map((item) => item.id)).toEqual([1]);
});

test('booking confirmation commits normalized data and replays the same permanent object', async () => {
  const { start } = await fixture();
  const { address: baseUrl } = await start('2026-12-28T05:00:00.000Z');
  const { data: type } = await createMeetingType({
    baseUrl,
    body: { code: 'booking', name: 'Разговор', description: 'Вопросы', durationMinutes: 30 },
    throwOnError: true,
  });
  const body = {
    meetingTypeId: type.id,
    startsAt: '2026-12-28T06:00:00.000Z',
    guestName: ' Гость ',
    guestEmail: ' Guest@example.test ',
    note: '   ',
    requestId: randomUUID(),
  };
  const post = (value: unknown) =>
    fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(value),
    });
  const created = await post({ ...body, endsAt: '2027-01-01T10:00:00.000Z', durationMinutes: 480 });
  expect(created.status).toBe(201);
  const result = await created.json();
  expect(result).toEqual({
    serverNow: '2026-12-28T05:00:00.000Z',
    booking: {
      id: 1,
      meetingTypeId: type.id,
      meetingTypeCode: 'booking',
      meetingTypeName: 'Разговор',
      durationMinutes: 30,
      meetingTypeDeleted: false,
      startsAt: body.startsAt,
      endsAt: '2026-12-28T06:30:00.000Z',
      guestName: 'Гость',
      guestEmail: 'Guest@example.test',
      note: null,
      status: 'confirmed',
    },
  });
  const replay = await post({ ...body, guestName: 'Гость', note: null });
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(result);
  const read = await fetch(`${baseUrl}/api/bookings/1`);
  expect(read.status).toBe(200);
  expect(await read.json()).toEqual(result);
});

async function bookingFixture(heldCancellation = false, writerOperation?: 'booking' | 'delete') {
  const fixtureData = await fixture();
  const gate = heldCancellation ? `${fixtureData.databasePath}.cancel-gate` : undefined;
  const writerGate = writerOperation
    ? { path: `${fixtureData.databasePath}.writer-gate`, operation: writerOperation }
    : undefined;
  const first = await fixtureData.start('2026-12-28T05:00:00.000Z', undefined, gate, writerGate);
  const second = await fixtureData.start('2026-12-28T05:00:00.000Z');
  for (const [code, durationMinutes] of [
    ['short', 30],
    ['long', 60],
  ] as const) {
    await createMeetingType({
      baseUrl: first.address,
      body: { code, durationMinutes, name: 'Разговор', description: 'Вопросы' },
      throwOnError: true,
    });
  }
  const body = {
    meetingTypeId: 1,
    startsAt: '2026-12-28T07:00:00.000Z',
    guestName: 'Гость',
    guestEmail: 'Guest@example.test',
    requestId: randomUUID(),
  };
  return { ...fixtureData, first, second, body, gate, writerGate };
}

test('cancellation commits a persistent logical state and confirmation replay never restores it', async () => {
  const { first, second, body, start } = await bookingFixture();
  const created = await createBooking({ baseUrl: first.address, body, throwOnError: true });
  const cancelled = await fetch(`${first.address}/api/bookings/1/cancel`, { method: 'POST' });
  expect(cancelled.status).toBe(200);
  const expected = {
    ...created.data,
    booking: { ...created.data.booking, status: 'cancelled' },
  };
  expect(await cancelled.json()).toEqual(expected);
  expect((await listBookings({ baseUrl: second.address, throwOnError: true })).data.items).toEqual(
    [],
  );
  const availability = await getAvailability({
    baseUrl: second.address,
    path: { id: 2 },
    throwOnError: true,
  });
  expect(availability.data.slots).toContainEqual({
    startsAt: body.startsAt,
    endsAt: '2026-12-28T08:00:00.000Z',
  });
  await first.stop();
  await second.stop();
  const { address: baseUrl } = await start('2027-06-01T10:00:00.000Z');
  const afterRestart = { ...expected, serverNow: '2027-06-01T10:00:00.000Z' };
  expect((await getBooking({ baseUrl, path: { id: 1 }, throwOnError: true })).data).toEqual(
    afterRestart,
  );
  const repeated = await fetch(`${baseUrl}/api/bookings/1/cancel`, { method: 'POST' });
  expect(repeated.status).toBe(200);
  expect(await repeated.json()).toEqual(afterRestart);
  const replay = await createBooking({ baseUrl, body, throwOnError: true });
  expect(replay.response.status).toBe(200);
  expect(replay.data).toEqual(afterRestart);
});

test('cancellation uses the exact server deadline, accepts ongoing/deleted meetings and validates ids', async () => {
  const { first, body, start } = await bookingFixture();
  for (const id of ['0', '-1', '1.1', 'abc', '01', '9007199254740992']) {
    const response = await fetch(`${first.address}/api/bookings/${id}/cancel`, { method: 'POST' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  }
  const missing = await cancelBooking({ baseUrl: first.address, path: { id: 999 } });
  expect(missing.response?.status).toBe(404);
  expect(missing.error?.code).toBe('BOOKING_NOT_FOUND');
  await createBooking({ baseUrl: first.address, body, throwOnError: true });
  await createBooking({
    baseUrl: first.address,
    body: { ...body, startsAt: '2026-12-28T08:00:00.000Z', requestId: randomUUID() },
    throwOnError: true,
  });
  await deleteMeetingType({ baseUrl: first.address, path: { id: 1 }, throwOnError: true });
  const { address: baseUrl } = await start('2026-12-28T07:29:59.999Z');
  const current = await cancelBooking({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(current.response.status).toBe(200);
  expect(current.data).toMatchObject({
    serverNow: '2026-12-28T07:29:59.999Z',
    booking: { status: 'cancelled', meetingTypeDeleted: true },
  });
  for (const now of ['2026-12-28T08:30:00.000Z', '2026-12-28T08:30:00.001Z']) {
    const later = await start(now);
    const ended = await cancelBooking({ baseUrl: later.address, path: { id: 2 } });
    expect(ended.response?.status).toBe(409);
    expect(ended.error).toEqual({ code: 'BOOKING_ALREADY_ENDED', message: 'Время встречи прошло' });
    const read = await getBooking({
      baseUrl: later.address,
      path: { id: 2 },
      throwOnError: true,
    });
    expect(read.data.booking.status).toBe('confirmed');
    const repeat = await cancelBooking({
      baseUrl: later.address,
      path: { id: 1 },
      throwOnError: true,
    });
    expect(repeat.data).toEqual({ ...current.data, serverNow: now });
  }
});

test('cancelling an ongoing long meeting frees only admissible future starts around other bookings', async () => {
  const { first, body, start } = await bookingFixture();
  const long = await createBooking({
    baseUrl: first.address,
    body: { ...body, meetingTypeId: 2 },
    throwOnError: true,
  });
  await createBooking({
    baseUrl: first.address,
    body: { ...body, startsAt: '2026-12-28T08:00:00.000Z', requestId: randomUUID() },
    throwOnError: true,
  });
  const { address: baseUrl } = await start('2026-12-28T07:15:00.000Z');
  const before = await getAvailability({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(before.data.slots[0]?.startsAt).toBe('2026-12-28T08:30:00.000Z');
  await cancelBooking({ baseUrl, path: { id: long.data.booking.id }, throwOnError: true });
  const after = await getAvailability({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(after.data.slots.slice(0, 2)).toEqual([
    { startsAt: '2026-12-28T07:30:00.000Z', endsAt: '2026-12-28T08:00:00.000Z' },
    { startsAt: '2026-12-28T08:30:00.000Z', endsAt: '2026-12-28T09:00:00.000Z' },
  ]);
  for (const [startsAt, code] of [
    ['2026-12-28T07:15:00.000Z', 'SLOT_IN_PAST'],
    ['2026-12-28T07:21:00.000Z', 'SLOT_OFF_GRID'],
    ['2026-12-28T08:00:00.000Z', 'SLOT_CONFLICT'],
    ['2026-12-28T14:35:00.000Z', 'SLOT_OUTSIDE_WORKING_HOURS'],
    ['2027-01-11T07:20:00.000Z', 'SLOT_OUTSIDE_WINDOW'],
  ] as const) {
    const invalid = await createBooking({
      baseUrl,
      body: { ...body, startsAt, requestId: randomUUID() },
    });
    expect(invalid.error?.code).toBe(code);
  }
  const replacement = await createBooking({
    baseUrl,
    body: { ...body, startsAt: '2026-12-28T07:30:00.000Z', requestId: randomUUID() },
    throwOnError: true,
  });
  expect(replacement.response.status).toBe(201);
  const original = await getBooking({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(original.data.booking).toEqual({ ...long.data.booking, status: 'cancelled' });
});

test('cancellation failures never release occupancy before commit and the same connection recovers', async () => {
  const { first, second, body, databasePath } = await bookingFixture();
  const original = await createBooking({ baseUrl: first.address, body, throwOnError: true });
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    for (const lock of ['writer', 'reader']) {
      db.exec(lock === 'writer' ? 'BEGIN IMMEDIATE' : 'BEGIN');
      db.prepare('SELECT * FROM bookings').all();
      const failed = await cancelBooking({ baseUrl: first.address, path: { id: 1 } });
      expect(failed.response?.status).toBe(503);
      expect(failed.error).toEqual({
        code: 'STORAGE_BUSY',
        message: 'Хранилище занято. Повторите запрос',
      });
      db.exec('ROLLBACK');
      expect(
        (await getBooking({ baseUrl: second.address, path: { id: 1 }, throwOnError: true })).data,
      ).toEqual(original.data);
      const conflict = await createBooking({
        baseUrl: second.address,
        body: { ...body, requestId: randomUUID() },
      });
      expect(conflict.error?.code).toBe('SLOT_CONFLICT');
    }
    db.exec(
      "CREATE TRIGGER test_cancel_failure BEFORE UPDATE OF status ON bookings BEGIN SELECT RAISE(ABORT, 'private cancellation diagnostic'); END",
    );
    const failure = await cancelBooking({ baseUrl: first.address, path: { id: 1 } });
    expect(failure.response?.status).toBe(500);
    expect(failure.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Не удалось выполнить запрос',
    });
    db.exec('DROP TRIGGER test_cancel_failure');
    const retry = await cancelBooking({
      baseUrl: first.address,
      path: { id: 1 },
      throwOnError: true,
    });
    expect(retry.data.booking.status).toBe('cancelled');
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
  }
});

test('cancellation retries a held-writer timeout using the advanced clock without changing the ended booking', async () => {
  const { first, body, start, databasePath } = await bookingFixture();
  await createBooking({ baseUrl: first.address, body, throwOnError: true });
  const clockPath = path.join(path.dirname(databasePath), 'cancel-clock.txt');
  await writeFile(clockPath, '2026-12-28T07:29:59.999Z');
  const server = await start(`@${clockPath}`);
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec('BEGIN IMMEDIATE');
    const pending = cancelBooking({ baseUrl: server.address, path: { id: 1 } });
    const response = await pending;
    expect(response.response?.status).toBe(503);
    expect(response.error).toEqual(storageBusy);
    await writeFile(clockPath, '2026-12-28T07:30:00.000Z');
    db.exec('ROLLBACK');
    // No parent continuation deadline: retry once only after the actual lock release.
    // backend-operations.test.ts separately proves clock sampling owns the writer.
    const settled = await cancelBooking({ baseUrl: server.address, path: { id: 1 } });
    expect(settled.response?.status).toBe(409);
    expect(settled.error).toEqual({
      code: 'BOOKING_ALREADY_ENDED',
      message: 'Время встречи прошло',
    });
    expect(
      (await getBooking({ baseUrl: server.address, path: { id: 1 }, throwOnError: true })).data
        .booking.status,
    ).toBe('confirmed');
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
  }
});

for (const heldCancellation of [false, true]) {
  test(`two processes serialize concurrent cancellation and replacement without restoring the original (cancellation gate: ${heldCancellation})`, async () => {
    const { first, second, body, databasePath, gate } = await bookingFixture(heldCancellation);
    for (let round = 0; round < 4; round++) {
      const startsAt = `2026-12-29T${String(6 + round * 2).padStart(2, '0')}:00:00.000Z`;
      const input = { ...body, meetingTypeId: 2, startsAt, requestId: randomUUID() };
      const original = await createBooking({
        baseUrl: first.address,
        body: input,
        throwOnError: true,
      });
      const path = { id: original.data.booking.id };
      const replacementBody = { ...body, startsAt, requestId: randomUUID() };
      const pending = cancelBooking({ baseUrl: first.address, path });
      let results: [
        Awaited<ReturnType<typeof cancelBooking<false>>>,
        Awaited<ReturnType<typeof cancelBooking<false>>>,
        Awaited<ReturnType<typeof createBooking<false>>>,
      ];
      if (gate && round === 0) {
        try {
          const deadline = Date.now() + 5_000;
          for (;;) {
            try {
              await readFile(`${gate}.entered`);
              break;
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
              if (Date.now() > deadline) throw new Error('Writer did not reach cancellation gate');
              await new Promise((resolve) => setTimeout(resolve, 5));
            }
          }
          const competitors = await Promise.all([
            cancelBooking({ baseUrl: second.address, path }),
            createBooking({ baseUrl: second.address, body: replacementBody }),
          ]);
          await writeFile(`${gate}.release`, '');
          results = [await pending, ...competitors];
        } finally {
          await writeFile(`${gate}.release`, '');
          await pending;
        }
      } else {
        results = await Promise.all([
          pending,
          cancelBooking({ baseUrl: second.address, path }),
          createBooking({ baseUrl: second.address, body: replacementBody }),
        ]);
      }
      expect(gate && round === 0 ? results.map((result) => result.response?.status) : []).toEqual(
        gate && round === 0 ? [200, 503, 503] : [],
      );
      // The specified writer wait is bounded, even for an idempotent cancellation.
      // Only the exact technical lock-timeout envelope permits one manual retry,
      // after every competing call has completed and the writer gate is released.
      for (const result of results.filter((result) => result.response?.status === 503)) {
        expect(result.error).toEqual({
          code: 'STORAGE_BUSY',
          message: 'Хранилище занято. Повторите запрос',
        });
      }
      if (results[0].response?.status === 503) {
        results[0] = await cancelBooking({ baseUrl: first.address, path });
      }
      if (results[1].response?.status === 503) {
        results[1] = await cancelBooking({ baseUrl: second.address, path });
      }
      const replacementWasBusy = results[2].response?.status === 503;
      if (replacementWasBusy) {
        results[2] = await createBooking({ baseUrl: second.address, body: replacementBody });
      }
      const [cancelled, repeated, replacement] = results;
      expect(cancelled.response?.status).toBe(200);
      expect(repeated.response?.status).toBe(200);
      expect(cancelled.data).toEqual(repeated.data);
      expect(replacementWasBusy ? [201] : [201, 409]).toContain(replacement.response?.status);
      expect(replacement.error?.code).toBe(
        replacement.response?.status === 409 ? 'SLOT_CONFLICT' : undefined,
      );
      const retry = await createBooking({
        baseUrl: first.address,
        body: replacementBody,
        throwOnError: true,
      });
      expect([200, 201]).toContain(retry.response.status);
      const replay = await createBooking({
        baseUrl: second.address,
        body: input,
        throwOnError: true,
      });
      expect(replay.data.booking).toEqual({ ...original.data.booking, status: 'cancelled' });
    }
    const db = new DatabaseSync(databasePath, { timeout: 250 });
    try {
      expect(db.prepare('SELECT count(*) AS count FROM bookings').get()?.count).toBe(8);
      expect(
        db.prepare("SELECT count(*) AS count FROM bookings WHERE status = 'cancelled'").get()
          ?.count,
      ).toBe(4);
      expect(
        db
          .prepare(`SELECT count(*) AS count FROM bookings a JOIN bookings b
        ON a.id < b.id AND a.status = 'confirmed' AND b.status = 'confirmed'
        AND a.startsAt < b.endsAt AND a.endsAt > b.startsAt`)
          .get()?.count,
      ).toBe(0);
    } finally {
      db.close();
    }
  });
}

test('deleting a type preserves its booking, occupancy and reserved code across restart', async () => {
  const { first, second, body, start } = await bookingFixture();
  const original = await createBooking({ baseUrl: first.address, body, throwOnError: true });
  for (const server of [second, first]) {
    const { response } = await deleteMeetingType({
      baseUrl: server.address,
      path: { id: 1 },
      throwOnError: true,
    });
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  }
  await first.stop();
  await second.stop();
  const { address: baseUrl } = await start('2026-12-28T05:00:00.000Z');
  const expected = { ...original.data.booking, meetingTypeDeleted: true };
  expect((await getBooking({ baseUrl, path: { id: 1 }, throwOnError: true })).data.booking).toEqual(
    expected,
  );
  expect((await createBooking({ baseUrl, body, throwOnError: true })).data.booking).toEqual(
    expected,
  );
  expect((await listBookings({ baseUrl, throwOnError: true })).data.items).toEqual([expected]);
  expect(
    (await listMeetingTypes({ baseUrl, throwOnError: true })).data.items.map((item) => item.id),
  ).toEqual([2]);
  for (const response of [
    await getMeetingTypeByCode({ baseUrl, path: { code: 'short' } }),
    await getAvailability({ baseUrl, path: { id: 1 } }),
  ]) {
    expect(response.response?.status).toBe(404);
    expect(response.error?.code).toBe('MEETING_TYPE_UNAVAILABLE');
  }
  const unavailable = await createBooking({ baseUrl, body: { ...body, requestId: randomUUID() } });
  expect(unavailable.response?.status).toBe(409);
  expect(unavailable.error?.code).toBe('MEETING_TYPE_UNAVAILABLE');
  const conflict = await createBooking({
    baseUrl,
    body: { ...body, meetingTypeId: 2, requestId: randomUUID() },
  });
  expect(conflict.response?.status).toBe(409);
  expect(conflict.error?.code).toBe('SLOT_CONFLICT');
  const availability = await getAvailability({ baseUrl, path: { id: 2 }, throwOnError: true });
  expect(availability.data.slots.some((slot) => slot.startsAt === body.startsAt)).toBe(false);
  const duplicate = await createMeetingType({
    baseUrl,
    body: { code: 'short', name: 'Другой', description: 'Вопросы', durationMinutes: 5 },
  });
  expect(duplicate.response?.status).toBe(409);
  expect(duplicate.error?.code).toBe('MEETING_TYPE_CODE_TAKEN');
  const next = await createMeetingType({
    baseUrl,
    body: { code: 'next', name: 'Другой', description: 'Вопросы', durationMinutes: 5 },
    throwOnError: true,
  });
  expect(next.data.id).toBe(3);
});

test('delete validates internal ids and rolls back writer/commit failures before a safe retry', async () => {
  const { first, second, databasePath } = await bookingFixture();
  for (const id of ['0', '-1', '1.1', 'abc', '01', '9007199254740992']) {
    const response = await fetch(`${first.address}/api/meeting-types/${id}`, { method: 'DELETE' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  }
  const missing = await deleteMeetingType({ baseUrl: first.address, path: { id: 999 } });
  expect(missing.response?.status).toBe(404);
  expect(missing.error).toEqual({
    code: 'MEETING_TYPE_NOT_FOUND',
    message: 'Тип встречи не найден',
  });
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    for (const lock of ['writer', 'reader']) {
      db.exec(lock === 'writer' ? 'BEGIN IMMEDIATE' : 'BEGIN');
      db.prepare('SELECT * FROM meeting_types').all();
      const blocked = await deleteMeetingType({ baseUrl: first.address, path: { id: 1 } });
      expect(blocked.response?.status).toBe(503);
      expect(blocked.error).toEqual({
        code: 'STORAGE_BUSY',
        message: 'Хранилище занято. Повторите запрос',
      });
      db.exec('ROLLBACK');
      expect(
        (
          await getMeetingTypeByCode({
            baseUrl: second.address,
            path: { code: 'short' },
            throwOnError: true,
          })
        ).data.id,
      ).toBe(1);
    }
    db.exec(
      "CREATE TRIGGER test_delete_failure BEFORE UPDATE OF deleted ON meeting_types BEGIN SELECT RAISE(ABORT, 'private deletion diagnostic'); END",
    );
    const failed = await deleteMeetingType({ baseUrl: first.address, path: { id: 1 } });
    expect(failed.response?.status).toBe(500);
    expect(failed.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Не удалось выполнить запрос',
    });
    db.exec('DROP TRIGGER test_delete_failure');
    const retry = await deleteMeetingType({
      baseUrl: first.address,
      path: { id: 1 },
      throwOnError: true,
    });
    expect(retry.response.status).toBe(204);
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
  }
});

for (const writerOperation of [undefined, 'booking', 'delete'] as const) {
  test(`two processes serialize creation against deletion in both committed orders and concurrent races (writer gate: ${writerOperation ?? 'none'})`, async () => {
    const { first, second, body, databasePath, writerGate } = await bookingFixture(
      false,
      writerOperation,
    );
    const create = (meetingTypeId: number, startsAt: string) =>
      createBooking({
        baseUrl: first.address,
        body: { ...body, meetingTypeId, startsAt, requestId: randomUUID() },
      });
    // Both committed orders are deterministic; the race below must allow only these outcomes.
    const before = await create(1, body.startsAt);
    expect(before.response?.status).toBe(201);
    await deleteMeetingType({ baseUrl: second.address, path: { id: 1 }, throwOnError: true });
    await deleteMeetingType({ baseUrl: second.address, path: { id: 2 }, throwOnError: true });
    const after = await create(2, '2026-12-28T09:00:00.000Z');
    expect(after.response?.status).toBe(409);
    expect(after.error?.code).toBe('MEETING_TYPE_UNAVAILABLE');
    for (let round = 0; round < 4; round++) {
      const type = await createMeetingType({
        baseUrl: first.address,
        body: {
          code: `race-${round}`,
          name: 'Гонка',
          description: 'Вопросы',
          durationMinutes: 30,
        },
        throwOnError: true,
      });
      const raceBody = {
        ...body,
        meetingTypeId: type.data.id,
        startsAt: `2026-12-29T${String(6 + round).padStart(2, '0')}:00:00.000Z`,
        requestId: randomUUID(),
      };
      const createCall = () =>
        createBooking({
          baseUrl: writerOperation === 'delete' ? second.address : first.address,
          body: raceBody,
        });
      const deleteCall = () =>
        deleteMeetingType({
          baseUrl: writerOperation === 'delete' ? first.address : second.address,
          path: { id: type.data.id },
        });
      let [created, removed] = writerGate
        ? writerOperation === 'delete'
          ? await holdWriter(writerGate.path, deleteCall, createCall).then(
              ([deleted, booked]) => [booked, deleted] as const,
            )
          : await holdWriter(writerGate.path, createCall, deleteCall)
        : await Promise.all([createCall(), deleteCall()]);
      expect(writerGate ? [created.response?.status, removed.response?.status] : []).toEqual(
        writerGate ? (writerOperation === 'delete' ? [503, 204] : [201, 503]) : [],
      );
      for (const result of [created, removed].filter((result) => result.response?.status === 503)) {
        expect(result.error).toEqual(storageBusy);
      }
      // Both initial writers have settled. Each affected operation gets one explicit retry.
      if (created.response?.status === 503) created = await createCall();
      if (removed.response?.status === 503) removed = await deleteCall();
      expect(removed.response?.status).toBe(204);
      expect(writerGate ? [writerOperation === 'delete' ? 409 : 201] : [201, 409]).toContain(
        created.response?.status,
      );
      const saved = created.data
        ? await getBooking({
            baseUrl: second.address,
            path: { id: created.data.booking.id },
            throwOnError: true,
          })
        : undefined;
      expect({ booking: saved?.data.booking, error: created.error?.code }).toEqual(
        created.data
          ? { booking: { ...created.data.booking, meetingTypeDeleted: true }, error: undefined }
          : { booking: undefined, error: 'MEETING_TYPE_UNAVAILABLE' },
      );
      expect((await create(type.data.id, '2026-12-30T06:00:00.000Z')).error?.code).toBe(
        'MEETING_TYPE_UNAVAILABLE',
      );
      const reserved = await createMeetingType({
        baseUrl: second.address,
        body: {
          code: `race-${round}`,
          name: 'Другой',
          description: 'Вопросы',
          durationMinutes: 30,
        },
      });
      expect(reserved.response?.status).toBe(409);
      expect(reserved.error?.code).toBe('MEETING_TYPE_CODE_TAKEN');
      const db = new DatabaseSync(databasePath, { timeout: 250 });
      try {
        expect(
          db
            .prepare('SELECT count(*) AS count FROM bookings WHERE meetingTypeId = ?')
            .get(type.data.id)?.count,
        ).toBe(created.data ? 1 : 0);
      } finally {
        db.close();
      }
    }
    const db = new DatabaseSync(databasePath, { timeout: 250 });
    try {
      expect(
        db.prepare('SELECT count(*) AS count FROM meeting_types WHERE deleted = 0').get()?.count,
      ).toBe(0);
      expect(
        db.prepare("SELECT count(*) AS count FROM bookings WHERE status != 'confirmed'").get()
          ?.count,
      ).toBe(0);
      expect(
        db.prepare('SELECT count(*) AS count FROM bookings WHERE meetingTypeId = 2').get()?.count,
      ).toBe(0);
      expect(
        db.prepare('SELECT count(*) AS count FROM bookings WHERE meetingTypeId = 1').get()?.count,
      ).toBe(1);
    } finally {
      db.close();
    }
  });
}

test('booking input validation and authoritative time rules use actual HTTP error envelopes', async () => {
  const { first, body } = await bookingFixture();
  const baseUrl = first.address;
  for (const [patch, field] of [
    [{ meetingTypeId: 0 }, 'meetingTypeId'],
    [{ meetingTypeId: 1.5 }, 'meetingTypeId'],
    [{ meetingTypeId: '1' }, 'meetingTypeId'],
    [{ requestId: 'not-uuid' }, 'requestId'],
    [{ requestId: '11111111-1111-1111-8111-111111111111' }, 'requestId'],
    [{ startsAt: '2026-02-30T06:00:00.000Z' }, 'startsAt'],
    [{ startsAt: '2026-12-28T07:00:00+00:00' }, 'startsAt'],
    [{ guestName: null }, 'guestName'],
    [{ guestName: ' ' }, 'guestName'],
    [{ guestName: 'a'.repeat(101) }, 'guestName'],
    [{ guestEmail: 'a@' }, 'guestEmail'],
    [{ guestEmail: 'a b@example.test' }, 'guestEmail'],
    [{ guestEmail: `${'a'.repeat(242)}@example.test` }, 'guestEmail'],
    [{ note: 42 }, 'note'],
    [{ note: 'a'.repeat(2001) }, 'note'],
  ] as const) {
    const response = await fetch(`${baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, ...patch }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      fieldErrors: [{ field }],
    });
  }
  for (const [startsAt, code] of [
    ['2026-12-28T05:00:00.000Z', 'SLOT_IN_PAST'],
    ['2027-01-11T06:00:00.000Z', 'SLOT_OUTSIDE_WINDOW'],
    ['2027-01-02T06:00:00.000Z', 'SLOT_OUTSIDE_WORKING_HOURS'],
    ['2026-12-28T05:55:00.000Z', 'SLOT_OUTSIDE_WORKING_HOURS'],
    ['2026-12-28T14:35:00.000Z', 'SLOT_OUTSIDE_WORKING_HOURS'],
    ['2026-12-28T07:01:00.000Z', 'SLOT_OFF_GRID'],
    ['2026-12-28T07:00:00.001Z', 'SLOT_OFF_GRID'],
  ] as const) {
    const response = await createBooking({ baseUrl, body: { ...body, startsAt } });
    expect(response.response?.status).toBe(400);
    expect(response.error?.code).toBe(code);
  }
  const nonexistent = await createBooking({ baseUrl, body: { ...body, meetingTypeId: 999 } });
  expect(nonexistent.response?.status).toBe(404);
  expect(nonexistent.error?.code).toBe('MEETING_TYPE_NOT_FOUND');
  for (const id of ['0', '-1', '1.1', 'abc', '9007199254740992']) {
    const response = await fetch(`${baseUrl}/api/bookings/${id}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  }
  const missing = await getBooking({ baseUrl, path: { id: 999 } });
  expect(missing.response?.status).toBe(404);
  expect(missing.error?.code).toBe('BOOKING_NOT_FOUND');
  const created = await createBooking({
    baseUrl,
    body: {
      ...body,
      guestName: ` ${'Я'.repeat(100)} `,
      guestEmail: ' Guest@example.test ',
      note: ` ${'Д'.repeat(2000)} `,
    },
    throwOnError: true,
  });
  expect(created.data.booking.guestName).toHaveLength(100);
  expect(created.data.booking.note).toHaveLength(2000);
  expect(created.data.booking.guestEmail).toBe('Guest@example.test');
});

test('requestId equality uses normalized values and replays cancelled/deleted/ended objects across restarts', async () => {
  const { first, body, start, databasePath } = await bookingFixture();
  const baseUrl = first.address;
  const original = await createBooking({ baseUrl, body, throwOnError: true });
  for (const note of [undefined, '', null, '  ']) {
    const replay = await createBooking({ baseUrl, body: { ...body, guestName: ' Гость ', note } });
    expect(replay.response?.status).toBe(200);
    expect(replay.data).toEqual(original.data);
  }
  for (const patch of [
    { meetingTypeId: 2 },
    { startsAt: '2026-12-28T08:00:00.000Z' },
    { guestName: 'Другой' },
    { guestEmail: 'guest@example.test' },
    { note: 'Иная заметка' },
  ]) {
    const reused = await createBooking({ baseUrl, body: { ...body, ...patch } });
    expect(reused.response?.status).toBe(409);
    expect(reused.error?.code).toBe('REQUEST_ID_REUSED');
  }
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec(
      "UPDATE meeting_types SET deleted = 1 WHERE id = 1; UPDATE bookings SET status = 'cancelled' WHERE id = 1",
    );
  } finally {
    db.close();
  }
  await first.stop();
  const restarted = await start('2027-06-01T10:00:00.000Z');
  const replay = await createBooking({ baseUrl: restarted.address, body, throwOnError: true });
  expect(replay.response.status).toBe(200);
  expect(replay.data).toMatchObject({
    serverNow: '2027-06-01T10:00:00.000Z',
    booking: { ...original.data.booking, status: 'cancelled', meetingTypeDeleted: true },
  });
  expect(
    (await getBooking({ baseUrl: restarted.address, path: { id: 1 }, throwOnError: true })).data,
  ).toEqual(replay.data);
  const deletedNew = await createBooking({
    baseUrl: restarted.address,
    body: { ...body, requestId: randomUUID() },
  });
  expect(deletedNew.response?.status).toBe(409);
  expect(deletedNew.error?.code).toBe('MEETING_TYPE_UNAVAILABLE');
});

test('all cross-type overlaps conflict while half-open adjacency and a closing-time end are allowed', async () => {
  const { first, body } = await bookingFixture();
  const baseUrl = first.address;
  await createBooking({ baseUrl, body: { ...body, meetingTypeId: 2 }, throwOnError: true });
  const crossing = await createMeetingType({
    baseUrl,
    body: { code: 'crossing', name: 'Пересечение', description: 'Вопросы', durationMinutes: 45 },
    throwOnError: true,
  });
  for (const [meetingTypeId, startsAt] of [
    [crossing.data.id, '2026-12-28T06:45:00.000Z'],
    [1, body.startsAt],
    [1, '2026-12-28T07:30:00.000Z'],
    [crossing.data.id, '2026-12-28T07:30:00.000Z'],
  ] as const) {
    const response = await createBooking({
      baseUrl,
      body: { ...body, meetingTypeId, startsAt, requestId: randomUUID() },
    });
    expect(response.response?.status).toBe(409);
    expect(response.error).toEqual({
      code: 'SLOT_CONFLICT',
      message: 'Это время уже занято. Выберите другой слот',
    });
  }
  for (const startsAt of [
    '2026-12-28T06:30:00.000Z',
    '2026-12-28T08:00:00.000Z',
    '2026-12-28T14:30:00.000Z',
  ]) {
    const response = await createBooking({
      baseUrl,
      body: { ...body, startsAt, requestId: randomUUID() },
      throwOnError: true,
    });
    expect(response.response.status).toBe(201);
  }
});

for (const heldWriter of [false, true]) {
  test(`two independent HTTP processes serialize crossing attempts and identical requestIds without duplicates (writer gate: ${heldWriter})`, async () => {
    const { first, second, body, databasePath, writerGate } = await bookingFixture(
      false,
      heldWriter ? 'booking' : undefined,
    );
    for (let round = 0; round < 4; round++) {
      const startsAt = `2026-12-28T${String(6 + round * 2).padStart(2, '0')}:00:00.000Z`;
      const inputs = [
        { ...body, meetingTypeId: 2, startsAt, requestId: randomUUID() },
        { ...body, startsAt, requestId: randomUUID() },
      ] as const;
      const calls = [
        () =>
          createBooking({
            baseUrl: first.address,
            body: inputs[0],
          }),
        () =>
          createBooking({
            baseUrl: second.address,
            body: inputs[1],
          }),
      ] as const;
      const responses = writerGate
        ? await holdWriter(writerGate.path, calls[0], calls[1])
        : await Promise.all(calls.map((call) => call()));
      expect(writerGate ? responses.map((response) => response.response?.status) : []).toEqual(
        writerGate ? [201, 503] : [],
      );
      expect(responses.filter((response) => response.response?.status === 201)).toHaveLength(1);
      for (const response of responses.filter((response) => response.response?.status === 503)) {
        expect(response.error).toEqual(storageBusy);
      }
      // Both initial calls have finished; retry only the exact technical outcome once.
      if (responses[0]?.response?.status === 503) responses[0] = await calls[0]();
      if (responses[1]?.response?.status === 503) responses[1] = await calls[1]();
      expect(responses.map((response) => response.response?.status).sort()).toEqual([201, 409]);
      expect(responses.find((response) => response.error)?.error).toEqual({
        code: 'SLOT_CONFLICT',
        message: 'Это время уже занято. Выберите другой слот',
      });
    }
    const same = { ...body, startsAt: '2026-12-29T06:00:00.000Z' };
    const calls = [
      () => createBooking({ baseUrl: first.address, body: same }),
      () => createBooking({ baseUrl: second.address, body: same }),
    ] as const;
    const responses = writerGate
      ? await holdWriter(writerGate.path, calls[0], calls[1])
      : await Promise.all(calls.map((call) => call()));
    expect(writerGate ? responses.map((response) => response.response?.status) : []).toEqual(
      writerGate ? [201, 503] : [],
    );
    expect(responses.filter((response) => response.response?.status === 201)).toHaveLength(1);
    for (const response of responses.filter((response) => response.response?.status === 503)) {
      expect(response.error).toEqual(storageBusy);
    }
    if (responses[0]?.response?.status === 503) responses[0] = await calls[0]();
    if (responses[1]?.response?.status === 503) responses[1] = await calls[1]();
    expect(responses.map((response) => response.response?.status).sort()).toEqual([200, 201]);
    expect(responses[0]?.data).toEqual(responses[1]?.data);
    expect(responses[0]?.data?.booking).toMatchObject({
      id: expect.any(Number),
      meetingTypeId: same.meetingTypeId,
      startsAt: same.startsAt,
      status: 'confirmed',
    });
    const db = new DatabaseSync(databasePath, { timeout: 250 });
    try {
      expect(db.prepare('SELECT count(*) AS count FROM bookings').get()?.count).toBe(5);
      expect(
        db.prepare("SELECT count(*) AS count FROM bookings WHERE status = 'confirmed'").get()
          ?.count,
      ).toBe(5);
      expect(
        db
          .prepare(`SELECT count(*) AS count FROM bookings a JOIN bookings b
      ON a.id < b.id AND a.status = 'confirmed' AND b.status = 'confirmed'
      AND a.startsAt < b.endsAt AND a.endsAt > b.startsAt`)
          .get()?.count,
      ).toBe(0);
    } finally {
      db.close();
    }
  });
}

test('long writer locks and a blocked commit are technical outcomes, roll back, and recover on the same connection', async () => {
  const { first, second, body, databasePath } = await bookingFixture();
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec('BEGIN IMMEDIATE');
    const responses = await Promise.all(
      [first, second].map((server) => createBooking({ baseUrl: server.address, body })),
    );
    for (const response of responses) {
      expect(response.response?.status).toBe(503);
      expect(response.error).toEqual({
        code: 'STORAGE_BUSY',
        message: 'Хранилище занято. Повторите запрос',
      });
    }
    db.exec('ROLLBACK');
    // A real independent reader permits BEGIN/INSERT but blocks COMMIT.
    db.exec('BEGIN');
    db.prepare('SELECT * FROM bookings').all();
    const failedCommit = await createBooking({ baseUrl: first.address, body });
    expect(failedCommit.response?.status).toBe(503);
    expect(failedCommit.error?.code).toBe('STORAGE_BUSY');
    db.exec('ROLLBACK');
    expect(db.prepare('SELECT count(*) AS count FROM bookings').get()?.count).toBe(0);
    const success = await createBooking({ baseUrl: first.address, body, throwOnError: true });
    expect(success.response.status).toBe(201);
    const replay = await createBooking({ baseUrl: second.address, body, throwOnError: true });
    expect(replay.response.status).toBe(200);
    expect(replay.data).toEqual(success.data);
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
  }
});

test('unexpected storage failure is sanitized, not a slot conflict, and leaves no open transaction', async () => {
  const { first, body, databasePath } = await bookingFixture();
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec(
      `CREATE TRIGGER test_failure BEFORE INSERT ON bookings BEGIN SELECT RAISE(ABORT, 'private internal diagnostic'); END`,
    );
    const response = await createBooking({ baseUrl: first.address, body });
    expect(response.response?.status).toBe(500);
    expect(response.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Не удалось выполнить запрос',
    });
    db.exec('DROP TRIGGER test_failure');
    const retry = await createBooking({ baseUrl: first.address, body, throwOnError: true });
    expect(retry.response.status).toBe(201);
    expect(db.prepare('SELECT count(*) AS count FROM bookings').get()?.count).toBe(1);
  } finally {
    db.close();
  }
});

test('confirmation retries a held-writer timeout using the advanced clock instead of an earlier calendar', async () => {
  const { first, body, start, databasePath } = await bookingFixture();
  const clockPath = path.join(path.dirname(databasePath), 'clock.txt');
  await writeFile(clockPath, '2026-12-28T06:59:59.000Z');
  const server = await start(`@${clockPath}`);
  const calendar = await getAvailability({
    baseUrl: server.address,
    path: { id: 1 },
    throwOnError: true,
  });
  expect(calendar.data.slots).toContainEqual({
    startsAt: body.startsAt,
    endsAt: '2026-12-28T07:30:00.000Z',
  });
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec('BEGIN IMMEDIATE');
    const pending = createBooking({ baseUrl: server.address, body });
    const response = await pending;
    expect(response.response?.status).toBe(503);
    expect(response.error).toEqual(storageBusy);
    await writeFile(clockPath, body.startsAt);
    db.exec('ROLLBACK');
    // Clock-under-writer ownership is independently checked in backend-operations.test.ts.
    const settled = await createBooking({ baseUrl: server.address, body });
    expect(settled.response?.status).toBe(400);
    expect(settled.error?.code).toBe('SLOT_IN_PAST');
    expect(db.prepare('SELECT count(*) AS count FROM bookings').get()?.count).toBe(0);
    // A prior refusal must not poison the connection or reserve requestId.
    const retry = await createBooking({ baseUrl: first.address, body, throwOnError: true });
    expect(retry.response.status).toBe(201);
  } finally {
    if (db.isTransaction) db.exec('ROLLBACK');
    db.close();
  }
});

test('persistent database triggers protect inserts and occupancy-changing updates through independent connections', async () => {
  const { first, body, databasePath } = await bookingFixture();
  await createBooking({
    baseUrl: first.address,
    body: { ...body, meetingTypeId: 2 },
    throwOnError: true,
  });
  const db = new DatabaseSync(databasePath, { timeout: 250 });
  try {
    db.exec('PRAGMA foreign_keys = ON');
    for (const [start, end] of [
      ['06:30', '07:30'],
      ['07:00', '08:00'],
      ['07:15', '07:45'],
      ['06:30', '08:30'],
      ['07:30', '08:30'],
    ]) {
      expect(() =>
        insertBooking(databasePath, 1, `2026-12-28T${start}:00.000Z`, `2026-12-28T${end}:00.000Z`),
      ).toThrow('BOOKING_OVERLAP');
    }
    // A self-update, even of occupancy, must not see itself.
    db.exec("UPDATE bookings SET startsAt = startsAt, status = 'confirmed' WHERE id = 1");
    const adjacent = insertBooking(
      databasePath,
      1,
      '2026-12-28T08:00:00.000Z',
      '2026-12-28T08:30:00.000Z',
    );
    expect(() =>
      db
        .prepare('UPDATE bookings SET startsAt = ? WHERE id = ?')
        .run(Date.parse('2026-12-28T07:55:00.000Z'), adjacent.lastInsertRowid),
    ).toThrow('BOOKING_OVERLAP');
    const cancelled = insertBooking(
      databasePath,
      1,
      body.startsAt,
      '2026-12-28T07:30:00.000Z',
      'cancelled',
    );
    expect(() =>
      db
        .prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?")
        .run(cancelled.lastInsertRowid),
    ).toThrow('BOOKING_OVERLAP');
    db.exec('UPDATE meeting_types SET deleted = 1 WHERE id = 2');
    expect(() => insertBooking(databasePath, 1, body.startsAt, '2026-12-28T07:30:00.000Z')).toThrow(
      'BOOKING_OVERLAP',
    );
    db.exec("UPDATE bookings SET status = 'cancelled' WHERE id = 1");
    db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(
      cancelled.lastInsertRowid,
    );
    expect(
      db.prepare("SELECT count(*) AS count FROM bookings WHERE status = 'confirmed'").get()?.count,
    ).toBe(2);
  } finally {
    db.close();
  }
});

test('production monolith starts and serves the API and frontend', async () => {
  const { start } = await fixture();
  const { address } = await start();
  const health = await getHealth({ baseUrl: address, throwOnError: true });
  expect(health.response.status).toBe(200);
  expect(health.data).toEqual({ status: 'ok' });

  const page = await fetch(address);
  expect(page.status).toBe(200);
  expect(page.headers.get('content-type')).toContain('text/html');
  const html = await page.text();
  expect(html).toContain('<div id="root"></div>');
  expect(html).toContain('<title>Запись на звонок</title>');
  const assets = [html.match(/src="([^"]+\.js)"/)?.[1], html.match(/href="([^"]+\.css)"/)?.[1]];
  for (const asset of assets) {
    if (!asset) throw new Error('Production HTML is missing a JavaScript or CSS asset');
    const response = await fetch(new URL(asset, address));
    expect(response.status).toBe(200);
    expect((await response.text()).length).toBeGreaterThan(0);
  }
  for (const url of [
    '/book',
    '/owner',
    '/owner/types',
    '/owner/meetings',
    '/book/intro-call',
    '/bookings/1',
  ]) {
    const response = await fetch(new URL(url, address));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(await response.text()).toBe(html);
  }
});

test('HTTP offers duration starts without shifting around other types, rejects old-grid attempts, and preserves old off-grid bookings', async () => {
  const { start, databasePath } = await fixture();
  const { address: baseUrl } = await start('2026-12-28T05:00:00.000Z');
  for (const [code, durationMinutes] of [
    ['twenty', 20],
    ['other', 10],
  ] as const) {
    await createMeetingType({
      baseUrl,
      body: { code, durationMinutes, name: code, description: 'Вопросы' },
      throwOnError: true,
    });
  }
  // Persisted under the former five-minute start grid; no migration/revalidation.
  insertBooking(databasePath, 1, '2026-12-29T06:05:00.000Z', '2026-12-29T06:25:00.000Z');
  insertBooking(databasePath, 2, '2026-12-28T06:25:00.000Z', '2026-12-28T06:35:00.000Z');
  const db = new DatabaseSync(databasePath);
  const old = db.prepare('SELECT requestId FROM bookings WHERE id = 1').get() as {
    requestId: string;
  };
  db.close();
  const available = await getAvailability({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(available.response.status).toBe(200);
  expect(available.data.slots.slice(0, 3).map((slot) => slot.startsAt)).toEqual([
    '2026-12-28T06:00:00.000Z',
    '2026-12-28T06:40:00.000Z',
    '2026-12-28T07:00:00.000Z',
  ]);
  const body = {
    meetingTypeId: 1,
    startsAt: '2026-12-28T06:05:00.000Z',
    guestName: 'Вымышленный гость',
    guestEmail: 'guest@example.test',
    note: 'Вымышленная заметка',
    requestId: randomUUID(),
  };
  const refused = await createBooking({ baseUrl, body });
  expect(refused.response?.status).toBe(400);
  expect(refused.error?.code).toBe('SLOT_OFF_GRID');
  const created = await createBooking({
    baseUrl,
    body: { ...body, startsAt: '2026-12-28T06:40:00.000Z' },
    throwOnError: true,
  });
  expect(created.response.status).toBe(201);
  const attempt = { ...body, startsAt: '2026-12-29T06:05:00.000Z', requestId: old.requestId };
  const read = await getBooking({ baseUrl, path: { id: 1 }, throwOnError: true });
  const replay = await createBooking({ baseUrl, body: attempt, throwOnError: true });
  expect(replay.response.status).toBe(200);
  expect(replay.data).toEqual(read.data);
  const page = await fetch(`${baseUrl}/bookings/1`);
  expect(page.status).toBe(200);
  expect(page.headers.get('content-type')).toContain('text/html');
  const cancelled = await cancelBooking({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(cancelled.data.booking.status).toBe('cancelled');
  const cancelledReplay = await createBooking({ baseUrl, body: attempt, throwOnError: true });
  expect(cancelledReplay.response.status).toBe(200);
  expect(cancelledReplay.data).toEqual(cancelled.data);
});

test('availability uses one server instant, a duration-defined grid and the owner calendar window', async () => {
  const { start } = await fixture();
  const { address: baseUrl } = await start('2026-12-31T06:00:00.000Z');
  const { data: type } = await createMeetingType({
    baseUrl,
    body: { code: 'calendar', name: 'Разговор', description: 'Вопросы', durationMinutes: 30 },
    throwOnError: true,
  });
  const response = await fetch(`${baseUrl}/api/meeting-types/${type.id}/availability`);
  expect(response.status).toBe(200);
  const availability = await response.json();
  expect(availability).toMatchObject({
    serverNow: '2026-12-31T06:00:00.000Z',
    ownerTimeZone: 'Europe/Moscow',
    windowStartDate: '2026-12-31',
    windowEndDate: '2027-01-13',
  });
  expect(availability.slots[0]).toEqual({
    startsAt: '2026-12-31T06:30:00.000Z',
    endsAt: '2026-12-31T07:00:00.000Z',
  });
  expect(availability.slots.at(-1)).toEqual({
    startsAt: '2027-01-13T14:30:00.000Z',
    endsAt: '2027-01-13T15:00:00.000Z',
  });
  expect(availability.slots).toHaveLength(179);
});

test('real persisted bookings block all types, cancelled bookings do not, and deletion does not free time', async () => {
  const { start, databasePath } = await fixture();
  const server = await start('2026-12-28T05:00:00.000Z');
  const baseUrl = server.address;
  for (const [code, durationMinutes] of [
    ['short', 5],
    ['long', 60],
  ] as const) {
    await createMeetingType({
      baseUrl,
      body: { code, durationMinutes, name: 'Разговор', description: 'Вопросы' },
      throwOnError: true,
    });
  }
  insertBooking(databasePath, 2, '2026-12-28T07:00:00.000Z', '2026-12-28T08:00:00.000Z');
  insertBooking(
    databasePath,
    2,
    '2026-12-28T08:00:00.000Z',
    '2026-12-28T09:00:00.000Z',
    'cancelled',
  );
  const db = new DatabaseSync(databasePath);
  db.prepare('UPDATE meeting_types SET deleted = 1 WHERE id = 2').run();
  db.close();
  await server.stop();
  const restarted = await start('2026-12-28T05:00:00.000Z');
  const { data } = await getAvailability({
    baseUrl: restarted.address,
    path: { id: 1 },
    throwOnError: true,
  });
  expect(data.slots).toContainEqual({
    startsAt: '2026-12-28T06:55:00.000Z',
    endsAt: '2026-12-28T07:00:00.000Z',
  });
  expect(data.slots).toContainEqual({
    startsAt: '2026-12-28T08:00:00.000Z',
    endsAt: '2026-12-28T08:05:00.000Z',
  });
  expect(
    data.slots.filter(
      (slot) =>
        slot.startsAt >= '2026-12-28T07:00:00.000Z' && slot.startsAt < '2026-12-28T08:00:00.000Z',
    ),
  ).toEqual([]);
  const deleted = await getAvailability({ baseUrl: restarted.address, path: { id: 2 } });
  expect(deleted.response?.status).toBe(404);
  expect(deleted.error?.code).toBe('MEETING_TYPE_UNAVAILABLE');
  const deletedByCode = await getMeetingTypeByCode({
    baseUrl: restarted.address,
    path: { code: 'long' },
  });
  expect(deletedByCode.response?.status).toBe(404);
  expect(deletedByCode.error?.code).toBe('MEETING_TYPE_UNAVAILABLE');
  expect(
    (await listMeetingTypes({ baseUrl: restarted.address, throwOnError: true })).data.items,
  ).toHaveLength(1);
});

test('availability boundaries keep fourteen calendar dates, weekends and every duration on the same confirmable grid', async () => {
  const { start } = await fixture();
  for (const [now, durationMinutes, firstDate, lastDate, firstStart, firstEnd] of [
    [
      '2026-12-24T14:54:59.999Z',
      5,
      '2026-12-24',
      '2027-01-06',
      '2026-12-24T14:55:00.000Z',
      '2026-12-24T15:00:00.000Z',
    ],
    [
      '2026-12-24T14:55:00.000Z',
      5,
      '2026-12-24',
      '2027-01-06',
      '2026-12-25T06:00:00.000Z',
      '2026-12-25T06:05:00.000Z',
    ],
    [
      '2026-12-25T14:59:59.999Z',
      5,
      '2026-12-25',
      '2027-01-07',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T06:05:00.000Z',
    ],
    [
      '2026-12-25T15:00:00.000Z',
      480,
      '2026-12-26',
      '2027-01-08',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T14:00:00.000Z',
    ],
    [
      '2026-12-26T14:59:59.999Z',
      30,
      '2026-12-26',
      '2027-01-08',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T06:30:00.000Z',
    ],
    [
      '2026-12-26T15:00:00.000Z',
      30,
      '2026-12-27',
      '2027-01-09',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T06:30:00.000Z',
    ],
    [
      '2026-12-28T05:59:59.999Z',
      5,
      '2026-12-28',
      '2027-01-10',
      '2026-12-28T06:00:00.000Z',
      '2026-12-28T06:05:00.000Z',
    ],
    [
      '2026-12-28T06:00:00.000Z',
      480,
      '2026-12-28',
      '2027-01-10',
      '2026-12-29T06:00:00.000Z',
      '2026-12-29T14:00:00.000Z',
    ],
    [
      '2027-01-31T15:00:00.000Z',
      30,
      '2027-02-01',
      '2027-02-14',
      '2027-02-01T06:00:00.000Z',
      '2027-02-01T06:30:00.000Z',
    ],
  ] as const) {
    const server = await start(now);
    const baseUrl = server.address;
    const { data: type } = await createMeetingType({
      baseUrl,
      body: {
        code: `type-${Date.parse(now)}-${durationMinutes}`,
        durationMinutes,
        name: 'Разговор',
        description: 'Вопросы',
      },
      throwOnError: true,
    });
    const { data } = await getAvailability({ baseUrl, path: { id: type.id }, throwOnError: true });
    expect([data.windowStartDate, data.windowEndDate]).toEqual([firstDate, lastDate]);
    expect(data.serverNow).toBe(now);
    expect(data.slots[0]).toEqual({ startsAt: firstStart, endsAt: firstEnd });
    expect(data.slots.at(-1)?.endsAt.slice(11)).toBe(
      durationMinutes === 480 ? '14:00:00.000Z' : '15:00:00.000Z',
    );
    expect(data.slots.map((slot) => slot.startsAt)).toEqual(
      data.slots.map((slot) => slot.startsAt).sort(),
    );
    // Both ends of the offered calendar must pass confirmation's independent
    // HTTP boundary, including the 18:00 rollover and the last working date.
    for (const slot of [data.slots[0], data.slots.at(-1)]) {
      if (!slot) throw new Error('Expected available boundary slots');
      const confirmed = await createBooking({
        baseUrl,
        body: {
          meetingTypeId: type.id,
          startsAt: slot.startsAt,
          guestName: 'Гость',
          guestEmail: 'guest@example.test',
          requestId: randomUUID(),
        },
        throwOnError: true,
      });
      expect(confirmed.response.status).toBe(201);
      expect(confirmed.data.booking).toMatchObject(slot);
      await cancelBooking({
        baseUrl,
        path: { id: confirmed.data.booking.id },
        throwOnError: true,
      });
    }
    await server.stop();
  }
});

test('upgrading a version-one database preserves public types and enables persisted availability', async () => {
  const { start, databasePath } = await fixture();
  const old = new DatabaseSync(databasePath);
  try {
    old.exec(
      await readFile(
        new URL('../apps/backend/migrations/001-meeting-types.sql', import.meta.url),
        'utf8',
      ),
    );
    old.exec(
      'CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY) STRICT; INSERT INTO schema_migrations VALUES (1)',
    );
    old
      .prepare(
        'INSERT INTO meeting_types (id, code, name, description, durationMinutes) VALUES (?, ?, ?, ?, ?)',
      )
      .run(7, 'existing', 'Разговор', 'Сохранённое описание', 30);
  } finally {
    old.close();
  }
  const { address: baseUrl } = await start('2026-12-28T05:00:00.000Z');
  const existing = await getMeetingTypeByCode({
    baseUrl,
    path: { code: 'existing' },
    throwOnError: true,
  });
  expect(existing.data).toEqual({
    id: 7,
    code: 'existing',
    name: 'Разговор',
    description: 'Сохранённое описание',
    durationMinutes: 30,
  });
  insertBooking(databasePath, 7, '2026-12-28T06:00:00.000Z', '2026-12-28T06:30:00.000Z');
  const available = await getAvailability({ baseUrl, path: { id: 7 }, throwOnError: true });
  expect(available.data.slots[0]).toEqual({
    startsAt: '2026-12-28T06:30:00.000Z',
    endsAt: '2026-12-28T07:00:00.000Z',
  });
});

test('partial overlaps and containment are excluded, adjacency is allowed; a fully occupied window stays empty', async () => {
  const { start, databasePath } = await fixture();
  const { address: baseUrl } = await start('2026-12-28T05:00:00.000Z');
  await createMeetingType({
    baseUrl,
    body: { code: 'overlap', durationMinutes: 30, name: 'Разговор', description: 'Вопросы' },
    throwOnError: true,
  });
  for (const [code, durationMinutes] of [
    ['hour', 60],
    ['seven-hours', 420],
    ['eight-hours', 480],
  ] as const) {
    await createMeetingType({
      baseUrl,
      body: { code, durationMinutes, name: 'Занятость', description: 'Вымышленные встречи' },
      throwOnError: true,
    });
  }
  insertBooking(databasePath, 2, '2026-12-28T07:00:00.000Z', '2026-12-28T08:00:00.000Z');
  let result = await getAvailability({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(
    result.data.slots
      .filter((slot) => slot.startsAt < '2026-12-28T08:05:00.000Z')
      .map((slot) => slot.startsAt),
  ).toEqual(['2026-12-28T06:00:00.000Z', '2026-12-28T06:30:00.000Z', '2026-12-28T08:00:00.000Z']);
  const { data: longType } = await createMeetingType({
    baseUrl,
    body: {
      code: 'long-candidate',
      durationMinutes: 480,
      name: 'Разговор',
      description: 'Вопросы',
    },
    throwOnError: true,
  });
  const longAvailability = await getAvailability({
    baseUrl,
    path: { id: longType.id },
    throwOnError: true,
  });
  // Every eight-hour candidate on Monday contains at least part of the one-hour meeting.
  expect(longAvailability.data.slots[0]).toEqual({
    startsAt: '2026-12-29T06:00:00.000Z',
    endsAt: '2026-12-29T14:00:00.000Z',
  });
  // Fill the working days independently, using valid adjacent meetings, not a future booking API.
  insertBooking(databasePath, 2, '2026-12-28T06:00:00.000Z', '2026-12-28T07:00:00.000Z');
  insertBooking(databasePath, 3, '2026-12-28T08:00:00.000Z', '2026-12-28T15:00:00.000Z');
  for (const day of [
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-04',
    '2027-01-05',
    '2027-01-06',
    '2027-01-07',
    '2027-01-08',
  ]) {
    insertBooking(databasePath, 4, `${day}T06:00:00.000Z`, `${day}T14:00:00.000Z`);
    insertBooking(databasePath, 2, `${day}T14:00:00.000Z`, `${day}T15:00:00.000Z`);
  }
  result = await getAvailability({ baseUrl, path: { id: 1 }, throwOnError: true });
  expect(result.data).toMatchObject({
    windowStartDate: '2026-12-28',
    windowEndDate: '2027-01-10',
    slots: [],
  });
});

test('availability validates ids and reports missing types using the HTTP error contract', async () => {
  const { start } = await fixture();
  const { address: baseUrl } = await start();
  for (const id of ['0', '-1', '1.5', 'abc', '9007199254740992']) {
    const response = await fetch(`${baseUrl}/api/meeting-types/${id}/availability`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      code: 'VALIDATION_ERROR',
      message: 'Некорректный id типа встречи',
    });
  }
  const missing = await getAvailability({ baseUrl, path: { id: 100 } });
  expect(missing.response?.status).toBe(404);
  expect(missing.error).toEqual({
    code: 'MEETING_TYPE_NOT_FOUND',
    message: 'Тип встречи не найден',
  });
});

test('owner creates a type, guests read it, and restart preserves the same id and order', async () => {
  const { start } = await fixture();
  const server = await start();
  const url = `${server.address}/api/meeting-types`;
  expect(await (await fetch(url)).json()).toEqual({ items: [] });
  const input = {
    code: ' intro-call ',
    name: ' Знакомство ',
    description: ' Первый звонок ',
    durationMinutes: 30,
  };
  const created = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  expect(created.status).toBe(201);
  const type = await created.json();
  expect(type).toEqual({
    id: 1,
    code: 'intro-call',
    name: 'Знакомство',
    description: 'Первый звонок',
    durationMinutes: 30,
  });
  expect(await (await fetch(`${url}/by-code/intro-call`)).json()).toEqual(type);
  const second = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...input, code: 'second', durationMinutes: 5 }),
  });
  expect(second.status).toBe(201);
  const other = await second.json();
  expect(other.id).toBe(2);
  await server.stop();
  const restarted = await start();
  expect(await (await fetch(`${restarted.address}/api/meeting-types`)).json()).toEqual({
    items: [type, other],
  });
  expect(
    await (await fetch(`${restarted.address}/api/meeting-types/by-code/intro-call`)).json(),
  ).toEqual(type);
});

test('HTTP/SDK rejects invalid fields and duplicate codes without losing types or leaking SQL', async () => {
  const { start } = await fixture();
  const { address: baseUrl } = await start();
  const body = { code: 'review', name: 'Разговор', description: 'Вопросы', durationMinutes: 30 };
  expect((await createMeetingType({ baseUrl, body, throwOnError: true })).response.status).toBe(
    201,
  );
  const duplicate = await createMeetingType({ baseUrl, body });
  expect(duplicate.response?.status).toBe(409);
  expect(duplicate.error).toEqual({
    code: 'MEETING_TYPE_CODE_TAKEN',
    message: 'Этот код уже занят',
    fieldErrors: [{ field: 'code', message: 'Этот код уже занят' }],
  });
  for (const [field, values] of [
    ['code', ['', 'A', '-a', 'a-', 'a--b', 'а', 'a'.repeat(65)]],
    ['name', ['', '  ', 'a'.repeat(101), 5, null]],
    ['description', ['', ' ', 'a'.repeat(2001), false]],
    ['durationMinutes', [0, 4, 6, 481, 15.5, '30', null]],
  ] as const) {
    for (const value of values) {
      const response = await fetch(`${baseUrl}/api/meeting-types`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, [field]: value }),
      });
      expect(response.status, `${field}=${value}`).toBe(400);
      expect(await response.json()).toMatchObject({
        code: 'VALIDATION_ERROR',
        fieldErrors: [{ field, message: expect.any(String) }],
      });
    }
  }
  const missing = await getMeetingTypeByCode({ baseUrl, path: { code: 'unknown' } });
  expect(missing.response?.status).toBe(404);
  expect(missing.error).toEqual({
    code: 'MEETING_TYPE_NOT_FOUND',
    message: 'Тип встречи не найден',
  });
  const invalidCode = await getMeetingTypeByCode({ baseUrl, path: { code: 'A--b' } });
  expect(invalidCode.response?.status).toBe(400);
  const listed = await listMeetingTypes({ baseUrl, throwOnError: true });
  expect(listed.data.items).toHaveLength(1);
});

for (const heldWriter of [false, true]) {
  test(`two production processes share code uniqueness; a held database lock is technical, then retry succeeds (insert gate: ${heldWriter})`, async () => {
    const { start, databasePath } = await fixture();
    const gate = heldWriter ? `${databasePath}.gate` : undefined;
    const first = await start(undefined, gate);
    const second = await start();
    const body = { code: 'shared', name: 'Разговор', description: 'Вопросы', durationMinutes: 480 };
    const pending = createMeetingType({ baseUrl: first.address, body });
    let results;
    if (gate) {
      try {
        const deadline = Date.now() + 5_000;
        for (;;) {
          try {
            await readFile(`${gate}.entered`);
            break;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            if (Date.now() > deadline) throw new Error('Writer did not reach insert gate');
            await new Promise((resolve) => setTimeout(resolve, 5));
          }
        }
        // Do not release until the second real production process has responded.
        // It must exhaust its own 250ms wait, not observe a fabricated SQL error.
        const blocked = await createMeetingType({ baseUrl: second.address, body });
        await writeFile(`${gate}.release`, '');
        results = [await pending, blocked];
      } finally {
        await writeFile(`${gate}.release`, '');
        await pending;
      }
    } else {
      results = await Promise.all([pending, createMeetingType({ baseUrl: second.address, body })]);
    }
    expect(results.filter((result) => result.response?.status === 201)).toHaveLength(1);
    const busy = {
      status: 503,
      error: { code: 'STORAGE_BUSY', message: 'Хранилище занято. Повторите запрос' },
    };
    const conflict = {
      status: 409,
      error: {
        code: 'MEETING_TYPE_CODE_TAKEN',
        message: 'Этот код уже занят',
        fieldErrors: [{ field: 'code', message: 'Этот код уже занят' }],
      },
    };
    const competitor = results.find((result) => result.response?.status !== 201);
    expect(heldWriter ? [busy] : [conflict, busy]).toContainEqual({
      status: competitor?.response?.status,
      error: competitor?.error,
    });
    // Scheduling can hold the competing writer longer than the specified 250ms.
    // A real timeout is technical, not evidence that the code is already taken.
    // Once both calls finish, one bounded manual retry must establish the conflict.
    for (const [index, result] of results.entries()) {
      if (result.response?.status === 503) {
        results[index] = await createMeetingType({
          baseUrl: [first, second][index]!.address,
          body,
        });
      }
    }
    expect(results.map((result) => result.response?.status).sort()).toEqual([201, 409]);
    expect(results.find((result) => result.response?.status === 409)?.error).toEqual({
      code: 'MEETING_TYPE_CODE_TAKEN',
      message: 'Этот код уже занят',
      fieldErrors: [{ field: 'code', message: 'Этот код уже занят' }],
    });
    const created = results.find((result) => result.response?.status === 201)?.data;
    expect(
      (await listMeetingTypes({ baseUrl: first.address, throwOnError: true })).data.items,
    ).toEqual([created]);
    const db = new DatabaseSync(databasePath, { timeout: 250 });
    try {
      db.exec('BEGIN IMMEDIATE');
      const locked = await createMeetingType({
        baseUrl: first.address,
        body: { ...body, code: 'retry' },
      });
      expect(locked.response?.status).toBe(503);
      expect(locked.error).toEqual({
        code: 'STORAGE_BUSY',
        message: 'Хранилище занято. Повторите запрос',
      });
      db.exec('ROLLBACK');
      expect(
        (
          await createMeetingType({
            baseUrl: second.address,
            body: { ...body, code: 'retry' },
            throwOnError: true,
          })
        ).response.status,
      ).toBe(201);
      expect(
        (await listMeetingTypes({ baseUrl: first.address, throwOnError: true })).data.items,
      ).toHaveLength(2);
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK');
      db.close();
    }
  });
}

test('malformed bodies return safe contract errors; migration failure never announces readiness', async () => {
  const { start, databasePath } = await fixture();
  const { address: baseUrl } = await start();
  for (const body of ['{', 'null', '[]', '{}']) {
    const result = await fetch(`${baseUrl}/api/meeting-types`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    expect(result.status).toBe(400);
    expect(await result.json()).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: expect.any(String),
    });
  }
  const db = new DatabaseSync(databasePath);
  db.exec('DROP TABLE schema_migrations');
  db.close();
  await expect(start()).rejects.toThrow('Server exited before readiness');
});
