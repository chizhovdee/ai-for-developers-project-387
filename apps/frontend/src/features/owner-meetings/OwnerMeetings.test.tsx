// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { renderRoute } from '../../test/render';
import type { Booking } from '@calendar/api-client';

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

function renderOwner(location = '/owner/meetings') {
  return renderRoute(location);
}

test('owner meetings distinguishes initial loading, initial failure with retry, and successful empty snapshot', async () => {
  let respond!: (response: Response) => void;
  const fetcher = vi.fn<() => Promise<Response>>(
    () =>
      new Promise<Response>((resolve) => {
        respond = resolve;
      }),
  );
  vi.stubGlobal('fetch', fetcher);
  renderOwner();
  await screen.findByText('Загружаем встречи…');
  expect(screen.queryByText('Предстоящих встреч пока нет')).toBeNull();
  await waitFor(() => expect(respond).toBeDefined());
  respond(Response.json({ code: 'STORAGE_BUSY', message: 'Хранилище занято' }, { status: 503 }));
  await screen.findByText('Не удалось загрузить встречи');
  expect(screen.queryByText('Предстоящих встреч пока нет')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await screen.findByText('Загружаем встречи…');
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  respond(Response.json({ serverNow: '2026-12-28T07:00:00.000Z', items: [] }));
  await screen.findByText('Предстоящих встреч пока нет');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
    'Предстоящие и текущие встречи',
  );
  expect(screen.getByText('Часовой пояс: Москва (Europe/Moscow)')).toBeDefined();
  expect(screen.getByRole('button', { name: 'Обновить' })).toBeDefined();
});

const meeting: Booking = {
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
  note: '<b>Обычный текст</b>',
  status: 'confirmed',
};

for (const failure of ['http', 'network']) {
  test(`owner snapshot keeps guest data during refresh and ${failure} failure; a successful refresh replaces it`, async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          serverNow: '2026-12-28T07:00:00.000Z',
          items: [meeting],
        }),
      ),
    );
    renderOwner();
    await screen.findByRole('heading', { name: 'Знакомство' });
    expect(screen.getByText('Длительность · 30 мин')).toBeDefined();
    expect(
      screen.getByText('28 декабря 2026 г. в 10:00 — 28 декабря 2026 г. в 10:30'),
    ).toBeDefined();
    expect(screen.getByText('Вымышленный гость')).toBeDefined();
    expect(screen.getByText('Guest@example.test')).toBeDefined();
    expect(screen.getByText('<b>Обычный текст</b>').querySelector('b')).toBeNull();
    expect(screen.getByRole('button', { name: /Отменить/ })).toBeDefined();

    let respond!: (response: Response) => void;
    let reject!: (reason: Error) => void;
    const fetcher = vi.fn<() => Promise<Response>>(
      () =>
        new Promise<Response>((resolve, fail) => {
          respond = resolve;
          reject = fail;
        }),
    );
    vi.stubGlobal('fetch', fetcher);
    fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
    await screen.findByText('Обновляем встречи…');
    expect(screen.getByRole('button', { name: 'Обновить' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('Guest@example.test')).toBeDefined();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    if (failure === 'network') reject(new Error('Connection lost'));
    else
      respond(
        Response.json({ code: 'STORAGE_BUSY', message: 'Хранилище занято' }, { status: 503 }),
      );
    await screen.findByText('Не удалось обновить встречи. Показан прежний список.');
    expect(screen.getByText('Guest@example.test')).toBeDefined();
    expect(screen.queryByText('Предстоящих встреч пока нет')).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
    respond(Response.json({ serverNow: '2026-12-28T07:30:00.000Z', items: [] }));
    await screen.findByText('Предстоящих встреч пока нет');
    expect(screen.queryByText('Guest@example.test')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
}

test('owner entry opens types and both sections navigate on the client; guest home keeps only the header menu', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        serverNow: '2026-12-28T07:00:00.000Z',
        items: [],
      }),
    ),
  );
  const history = renderOwner('/owner');
  await screen.findByRole('heading', { name: 'Типы встреч' });
  expect(history.location.pathname).toBe('/owner/types');
  const header = screen.getByRole('banner');
  fireEvent.click(screen.getByRole('link', { name: 'Предстоящие и текущие встречи' }));
  await screen.findByRole('heading', { name: 'Предстоящие и текущие встречи' });
  expect(history.location.pathname).toBe('/owner/meetings');
  expect(screen.getByRole('banner')).toBe(header);
  fireEvent.click(screen.getByRole('link', { name: 'Типы встреч' }));
  await screen.findByRole('heading', { name: 'Типы встреч' });
  expect(history.location.pathname).toBe('/owner/types');
  history.back();
  await screen.findByRole('heading', { name: 'Предстоящие и текущие встречи' });
  fireEvent.click(screen.getByRole('link', { name: 'Запись на звонок' }));
  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  const headerMenu = within(screen.getByRole('navigation', { name: 'Основная навигация' }));
  expect(headerMenu.getByRole('link', { name: 'Админка' }).getAttribute('href')).toBe('/owner');
  expect(screen.queryByRole('navigation', { name: 'Разделы владельца' })).toBeNull();
});
