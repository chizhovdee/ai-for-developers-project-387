// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, cleanup } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import { afterEach, expect, test, vi } from 'vitest';
import { renderRoute } from '../test/render';

afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
});

test('owner snapshot does not poll, refetch on focus or reconnect, or retry a failed manual refresh', async () => {
  const fetcher = vi.fn<() => Promise<Response>>(async () =>
    Response.json({ serverNow: '2026-12-28T07:00:00.000Z', items: [] }),
  );
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('fetch', fetcher);
  renderRoute('/owner/meetings');
  await screen.findByText('Предстоящих встреч пока нет');
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher.mockImplementation(async () =>
    Response.json({ code: 'STORAGE_BUSY', message: 'Хранилище занято' }, { status: 503 }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }));
  await screen.findByText('Не удалось обновить встречи. Показан прежний список.');
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  // The default first retry delay is 1s; checking only the error's first render
  // would miss an accidental retry policy regression.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 1100));
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Предстоящих встреч пока нет')).toBeDefined();
});
