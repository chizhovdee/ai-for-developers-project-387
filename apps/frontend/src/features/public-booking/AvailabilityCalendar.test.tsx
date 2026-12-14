// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { AvailabilityCalendar } from './AvailabilityCalendar';
import { renderWithProviders as render } from '../../test/render';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('guest range can contain fifteen local dates and midnight intervals display both dates', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        serverNow: '2026-12-31T05:00:00.000Z',
        ownerTimeZone: 'Europe/Moscow',
        windowStartDate: '2026-12-31',
        windowEndDate: '2027-01-13',
        slots: [{ startsAt: '2026-12-31T14:30:00.000Z', endsAt: '2026-12-31T15:00:00.000Z' }],
      }),
    ),
  );
  render(<AvailabilityCalendar meetingTypeId={1} timeZone="Asia/Tokyo" />);
  await screen.findByText('Часовой пояс: Asia/Tokyo');
  expect(screen.getByText('Диапазон местных дат: 2026-12-31 — 2027-01-14')).toBeDefined();
  expect(
    screen.getByRole('button', { name: /31 декабря 2026.*23:30.*1 января 2027.*00:00/ }),
  ).toBeDefined();
  expect(
    screen.getByRole('button', { name: /31 декабря 2026.*23:30.*1 января 2027.*00:00/ })
      .textContent,
  ).toBe('23:30');
  expect(screen.getByRole('button', { name: '2026-12-31' }).getAttribute('aria-pressed')).toBe(
    'true',
  );
});

test('a negative guest offset groups a Moscow Monday slot into local Sunday, without a new window', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        serverNow: '2026-12-28T05:00:00.000Z',
        ownerTimeZone: 'Europe/Moscow',
        windowStartDate: '2026-12-28',
        windowEndDate: '2027-01-10',
        slots: [{ startsAt: '2026-12-28T06:00:00.000Z', endsAt: '2026-12-28T06:30:00.000Z' }],
      }),
    ),
  );
  render(<AvailabilityCalendar meetingTypeId={1} timeZone="America/Los_Angeles" />);
  await screen.findByText('Часовой пояс: America/Los_Angeles');
  expect(screen.getByText('Диапазон местных дат: 2026-12-27 — 2027-01-10')).toBeDefined();
  expect(screen.getByRole('button', { name: '2026-12-27' }).getAttribute('aria-pressed')).toBe(
    'true',
  );
  expect(screen.getByRole('button', { name: /27 декабря 2026.*22:00.*22:30/ })).toBeDefined();
  expect(screen.getByRole('button', { name: /27 декабря 2026.*22:00.*22:30/ }).textContent).toBe(
    '22:00',
  );
});

test('unknown device zone falls back to Moscow with a warning; empty availability does not expand the window', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        serverNow: '2026-12-31T05:00:00.000Z',
        ownerTimeZone: 'Europe/Moscow',
        windowStartDate: '2026-12-31',
        windowEndDate: '2027-01-13',
        slots: [],
      }),
    ),
  );
  render(<AvailabilityCalendar meetingTypeId={1} timeZone="unknown-zone" />);
  await screen.findByText('Часовой пояс: Europe/Moscow');
  expect(screen.getByRole('alert').textContent).toContain('Не удалось определить часовой пояс');
  expect(screen.getByText('Свободных слотов в этом окне нет')).toBeDefined();
  expect(screen.getByText('Диапазон местных дат: 2026-12-31 — 2027-01-13')).toBeDefined();
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
});

test('loading and a technical error are not an empty calendar, retry and unavailable type are explicit', async () => {
  let respond!: (response: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          respond = resolve;
        }),
    ),
  );
  render(<AvailabilityCalendar meetingTypeId={1} timeZone="Europe/Moscow" />);
  expect(screen.getByText('Загружаем свободное время…')).toBeDefined();
  expect(screen.queryByText('Свободных слотов в этом окне нет')).toBeNull();
  await waitFor(() => expect(respond).toBeDefined());
  respond(Response.json({ code: 'STORAGE_BUSY', message: 'Хранилище занято' }, { status: 503 }));
  await screen.findByText('Не удалось загрузить свободное время');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        {
          code: 'MEETING_TYPE_UNAVAILABLE',
          message: 'Тип встречи недоступен',
        },
        { status: 404 },
      ),
    ),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await screen.findByText('Тип встречи недоступен');
  expect(screen.queryByRole('table')).toBeNull();
});

test('calendar selects the first available local day and crosses months without offering unavailable dates', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        serverNow: '2026-12-31T05:00:00.000Z',
        ownerTimeZone: 'Europe/Moscow',
        windowStartDate: '2026-12-31',
        windowEndDate: '2027-01-13',
        slots: [
          { startsAt: '2026-12-31T06:00:00.000Z', endsAt: '2026-12-31T06:30:00.000Z' },
          { startsAt: '2027-01-01T06:00:00.000Z', endsAt: '2027-01-01T06:30:00.000Z' },
        ],
      }),
    ),
  );
  render(<AvailabilityCalendar meetingTypeId={1} timeZone="Europe/Moscow" />);
  await screen.findByText('Часовой пояс: Europe/Moscow');
  expect(screen.getByRole('button', { name: '2026-12-31' }).getAttribute('aria-pressed')).toBe(
    'true',
  );
  expect(screen.getByRole('button', { name: '2026-12-30' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('button', { name: 'Предыдущий месяц' }).hasAttribute('disabled')).toBe(
    true,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Следующий месяц' }));
  expect(screen.getByRole('button', { name: '2027-01-02' }).hasAttribute('disabled')).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: '2027-01-01' }));
  fireEvent.click(screen.getByRole('button', { name: /1 января 2027.*09:00.*09:30/ }));
  expect(screen.getByRole('status').textContent).toContain('Выбрано:');
  expect(screen.getByText(/Время не удерживается/)).toBeDefined();
  expect(screen.queryByRole('textbox')).toBeNull();
});
