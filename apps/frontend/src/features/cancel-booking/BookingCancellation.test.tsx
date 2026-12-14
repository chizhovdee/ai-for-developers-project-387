// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { renderRoute } from '../../test/render';
import type { BookingResult } from '@calendar/api-client';

const original: BookingResult = {
  serverNow: '2026-12-28T07:15:00.000Z',
  booking: {
    id: 8,
    meetingTypeId: 2,
    meetingTypeCode: 'intro',
    meetingTypeName: 'Знакомство',
    durationMinutes: 30,
    meetingTypeDeleted: true,
    startsAt: '2026-12-28T07:00:00.000Z',
    endsAt: '2026-12-28T07:30:00.000Z',
    guestName: 'Вымышленный гость',
    guestEmail: 'Guest@example.test',
    note: 'Вопросы',
    status: 'confirmed',
  },
};
const cancelled: BookingResult = {
  ...original,
  booking: { ...original.booking, status: 'cancelled' },
};

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn<() => void>(),
      removeEventListener: vi.fn<() => void>(),
    })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(location = '/bookings/8') {
  return renderRoute(location);
}

test('a late pre-cancellation read cannot resurrect an authoritatively cancelled booking', async () => {
  let reads = 0;
  let staleRead!: (response: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn<(request: Request) => Promise<Response>>(async (request) => {
      if (request.method === 'POST') return Response.json(cancelled);
      if (!request.url.endsWith('/bookings/8')) return Response.json({ items: [] });
      if (++reads === 1) return Response.json(original);
      return new Promise((resolve) => {
        staleRead = resolve;
      });
    }),
  );
  const history = open();
  await screen.findByRole('heading', { name: 'Запись подтверждена' });
  fireEvent.click(screen.getByRole('link', { name: 'Все типы встреч' }));
  await screen.findByRole('heading', { name: 'Типы встреч' });
  history.back();
  fireEvent.click(await screen.findByRole('button', { name: 'Отменить встречу' }));
  await waitFor(() => expect(staleRead).toBeDefined());
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Отменить встречу' }));
  await screen.findByRole('heading', { name: 'Встреча отменена' });
  staleRead(Response.json(original));
  // Wait for that stale response to finish parsing, not just for a cached heading.
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(screen.queryByRole('heading', { name: 'Запись подтверждена' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Встреча отменена' })).toBeDefined();
});

test('guest confirms cancellation of an ongoing deleted-type booking only after the actual response', async () => {
  let respond!: (response: Response) => void;
  const posts: Request[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      if (request.method !== 'POST') return Response.json(original);
      posts.push(request);
      return new Promise<Response>((resolve) => {
        respond = resolve;
      });
    }),
  );
  open();
  const trigger = await screen.findByRole('button', { name: 'Отменить встречу' });
  fireEvent.click(trigger);
  let dialog = await screen.findByRole('dialog', { name: 'Отменить встречу?' });
  expect(within(dialog).getByText('Знакомство')).toBeDefined();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Не отменять' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(posts).toHaveLength(0);
  fireEvent.click(trigger);
  dialog = await screen.findByRole('dialog', { name: 'Отменить встречу?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отменить встречу' }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0]?.url).toBe('http://localhost:3000/api/bookings/8/cancel');
  expect(await posts[0]!.text()).toBe('');
  expect(within(dialog).getByRole('button', { name: 'Отменяем…' }).hasAttribute('disabled')).toBe(
    true,
  );
  expect(within(dialog).getByRole('button', { name: 'Не отменять' }).hasAttribute('disabled')).toBe(
    true,
  );
  expect(screen.queryByRole('heading', { name: 'Встреча отменена' })).toBeNull();
  respond(Response.json(cancelled));
  await screen.findByRole('heading', { name: 'Встреча отменена' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Отменить встречу' })).toBeNull();
  expect(screen.queryByText(/Ваше бронирование остаётся в силе/)).toBeNull();
  expect(screen.getByText('Guest@example.test')).toBeDefined();
});

test('owner cancels from the list then reloads it, retaining other meetings', async () => {
  let saved = false;
  const methods: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      methods.push(request.method);
      if (request.method === 'POST') {
        saved = true;
        return Response.json(cancelled);
      }
      return Response.json({
        serverNow: original.serverNow,
        items: [
          ...(!saved ? [original.booking] : []),
          { ...original.booking, id: 9, meetingTypeName: 'Другая встреча' },
        ],
      });
    }),
  );
  open('/owner/meetings');
  fireEvent.click(await screen.findByRole('button', { name: /Отменить встречу Знакомство/ }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отменить встречу' }));
  await waitFor(() => expect(screen.queryByRole('heading', { name: 'Знакомство' })).toBeNull());
  expect(screen.getByRole('heading', { name: 'Другая встреча' })).toBeDefined();
  expect(methods).toEqual(['GET', 'POST', 'GET']);
  await screen.findByRole('status');
  expect(screen.getByText('Встреча отменена')).toBeDefined();
});

for (const recovery of ['retry', 'read'] as const) {
  test(`unknown cancellation outcome is not success; ${recovery} recovers the current cancelled state`, async () => {
    let committed = false;
    const posts: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        if (request.method === 'POST') {
          posts.push(request.url);
          if (!committed) {
            committed = true;
            throw new TypeError('private network diagnostic');
          }
          return Response.json(cancelled);
        }
        return Response.json(committed ? cancelled : original);
      }),
    );
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Отменить встречу' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отменить встречу' }));
    await within(dialog).findByText(/Не удалось подтвердить результат отмены/);
    expect(screen.queryByRole('heading', { name: 'Встреча отменена' })).toBeNull();
    expect(screen.queryByText(/private network diagnostic/)).toBeNull();
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: recovery === 'retry' ? 'Отменить встречу' : 'Проверить состояние',
      }),
    );
    await screen.findByRole('heading', { name: 'Встреча отменена' });
    expect(posts).toEqual(
      Array.from(
        { length: recovery === 'retry' ? 2 : 1 },
        () => 'http://localhost:3000/api/bookings/8/cancel',
      ),
    );
  });
}

test('a stale permanent page gets deadline refusal, reads current state and removes cancellation', async () => {
  let posts = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      if (request.method === 'POST') {
        posts++;
        return Response.json(
          { code: 'BOOKING_ALREADY_ENDED', message: 'Время встречи прошло' },
          { status: 409 },
        );
      }
      return Response.json(
        posts ? { ...original, serverNow: '2026-12-28T07:30:00.000Z' } : original,
      );
    }),
  );
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Отменить встречу' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отменить встречу' }));
  await within(dialog).findByText('Время встречи прошло');
  expect(screen.queryByRole('heading', { name: 'Встреча отменена' })).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Проверить состояние' }));
  await screen.findByRole('heading', { name: 'Время встречи прошло' });
  expect(screen.queryByRole('button', { name: 'Отменить встречу' })).toBeNull();
  expect(screen.queryByText(/Ваше бронирование остаётся в силе/)).toBeNull();
});

for (const recovery of ['retry', 'read'] as const) {
  test(`a technical refusal preserves the owner list; ${recovery} recovery survives a failed refresh`, async () => {
    let posts = 0;
    let recoveryReads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        if (request.method === 'POST') {
          posts++;
          return posts === 1
            ? Response.json({ code: 'STORAGE_BUSY', message: 'Хранилище занято' }, { status: 503 })
            : Response.json(cancelled);
        }
        if (request.url.endsWith('/bookings/8')) {
          recoveryReads++;
          return Response.json(cancelled);
        }
        return posts > 1 || recoveryReads > 0
          ? Response.json({ code: 'STORAGE_BUSY', message: 'Хранилище занято' }, { status: 503 })
          : Response.json({ serverNow: original.serverNow, items: [original.booking] });
      }),
    );
    open('/owner/meetings');
    fireEvent.click(await screen.findByRole('button', { name: /Отменить встречу Знакомство/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Отменить встречу' }));
    await within(dialog).findByText(/Не удалось подтвердить результат отмены/);
    expect(screen.getByRole('heading', { name: 'Знакомство', hidden: true })).toBeDefined();
    expect(screen.queryByText('Встреча отменена')).toBeNull();
    fireEvent.click(
      within(dialog).getByRole('button', {
        name: recovery === 'retry' ? 'Отменить встречу' : 'Проверить состояние',
      }),
    );
    await screen.findByText('Встреча отменена');
    await screen.findByText('Не удалось обновить встречи. Показан прежний список.');
    expect(screen.queryByRole('heading', { name: 'Знакомство' })).toBeNull();
    expect(screen.getByText('Предстоящих встреч пока нет')).toBeDefined();
    expect(posts).toBe(recovery === 'retry' ? 2 : 1);
    expect(recoveryReads).toBe(recovery === 'read' ? 1 : 0);
  });
}
