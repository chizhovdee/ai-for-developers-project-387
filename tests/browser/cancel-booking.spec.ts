import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startProduction } from '../helpers/production';
import { createBooking, createMeetingType } from '../../packages/api-client/src/generated';

// Slot labels below use Moscow time, independently of the runner's device zone.
test.use({ timezoneId: 'Europe/Moscow' });

test('guest opens a saved link, safely retries a lost cancellation response, reloads and frees the time', async ({
  page,
  context,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-cancel-browser-'));
  const server = await startProduction(
    path.join(directory, 'calendar.sqlite'),
    '2026-12-28T05:00:00.000Z',
  );
  const owner = await context.newPage();
  try {
    const name = 'Я'.repeat(100);
    const type = await createMeetingType({
      baseUrl: server.address,
      body: { code: 'guest-cancel', name, description: 'Вопросы', durationMinutes: 30 },
      throwOnError: true,
    });
    const booking = await createBooking({
      baseUrl: server.address,
      body: {
        meetingTypeId: type.data.id,
        startsAt: '2026-12-28T06:00:00.000Z',
        guestName: 'Г'.repeat(100),
        guestEmail: `${'a'.repeat(240)}@example.test`,
        note: 'Д'.repeat(2000),
        requestId: '83333333-3333-4333-8333-333333333333',
      },
      throwOnError: true,
    });
    await owner.goto(`${server.address}/owner/meetings`);
    await expect(owner.getByRole('heading', { name, exact: true })).toBeVisible();
    await page.goto(`${server.address}/book/guest-cancel`);
    await expect(page.getByText('Часовой пояс: Europe/Moscow', { exact: true })).toBeVisible();
    const freedSlot = page.getByRole('button', {
      name: /28 декабря 2026.*09:00.*28 декабря 2026.*09:30/,
    });
    await expect(page.locator('.slot-list button').first()).toBeVisible();
    await expect(freedSlot).not.toBeVisible();
    await page.goto(`${server.address}/bookings/${booking.data.booking.id}`);
    await page.setViewportSize({ width: 320, height: 720 });
    const cancel = page.getByRole('button', { name: 'Отменить встречу', exact: true });
    await cancel.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Отменить встречу?' });
    await expect(dialog.getByRole('button', { name: 'Не отменять' })).toBeFocused();
    for (let step = 0; step < 5; step++) {
      await page.locator(':focus').press('Tab');
      expect(
        await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
      ).toBe(true);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.locator(':focus').press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(cancel).toBeFocused();
    await cancel.press('Enter');
    const statuses: number[] = [];
    await page.route('**/api/bookings/*/cancel', async (route) => {
      const response = await route.fetch();
      statuses.push(response.status());
      if (statuses.length === 1) await route.abort('connectionreset');
      else await route.fulfill({ response });
    });
    await dialog.getByRole('button', { name: 'Отменить встречу', exact: true }).press('Enter');
    await expect(dialog.getByRole('alert')).toContainText(
      'Не удалось подтвердить результат отмены',
    );
    await expect(page.getByRole('heading', { name: 'Встреча отменена' })).not.toBeVisible();
    await dialog.getByRole('button', { name: 'Отменить встречу', exact: true }).press('Enter');
    await expect(page.getByRole('heading', { name: 'Встреча отменена' })).toBeFocused();
    expect(statuses).toEqual([200, 200]);
    await expect(cancel).not.toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Встреча отменена' })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    // Other open pages remain snapshots until their documented refresh.
    await expect(owner.getByRole('heading', { name, exact: true })).toBeVisible();
    await owner.getByRole('button', { name: 'Обновить' }).click();
    await expect(owner.getByText('Предстоящих встреч пока нет')).toBeVisible();
    await page.goto(`${server.address}/book/guest-cancel`);
    await expect(freedSlot).toBeVisible();
    await freedSlot.press('Enter');
    await expect(page.getByRole('heading', { name: 'Подтверждение записи' })).toBeVisible();
  } finally {
    await owner.close();
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
