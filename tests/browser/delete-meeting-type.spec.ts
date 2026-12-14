import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startProduction } from '../helpers/production';
import { createBooking, createMeetingType } from '../../packages/api-client/src/generated';

test('owner deletes a type, stale form is refused, preserved booking is then cancelled by the owner', async ({
  page,
  context,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-delete-browser-'));
  const server = await startProduction(
    path.join(directory, 'calendar.sqlite'),
    '2026-12-28T05:00:00.000Z',
  );
  const stale = await context.newPage();
  try {
    const name = 'Я'.repeat(100);
    const { data: type } = await createMeetingType({
      baseUrl: server.address,
      body: {
        code: 'delete-type',
        name,
        description: 'Существующие встречи сохраняются',
        durationMinutes: 30,
      },
      throwOnError: true,
    });
    const { data: original } = await createBooking({
      baseUrl: server.address,
      body: {
        meetingTypeId: type.id,
        startsAt: '2026-12-28T07:00:00.000Z',
        guestName: 'Вымышленный гость',
        guestEmail: 'guest@example.test',
        note: 'Договорённость',
        requestId: '72222222-2222-4222-8222-222222222222',
      },
      throwOnError: true,
    });
    await stale.goto(`${server.address}/book/delete-type`);
    await stale.locator('.slot-list button').first().click();
    await stale.getByLabel('Имя').fill('Новый гость');
    await stale.getByLabel('Email').fill('new@example.test');
    await page.goto(`${server.address}/owner/types`);
    await page.setViewportSize({ width: 320, height: 720 });
    const remove = page.getByRole('button', { name: `Удалить тип ${name}`, exact: true });
    await remove.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Удалить тип встречи?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Не удалять' })).toBeFocused();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    for (let step = 0; step < 5; step++) {
      await page.locator(':focus').press('Tab');
      expect(
        await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
      ).toBe(true);
    }
    await page.locator(':focus').press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(remove).toBeFocused();
    await remove.press('Enter');
    await dialog.getByRole('button', { name: 'Удалить', exact: true }).press('Enter');
    await expect(dialog).not.toBeVisible();
    await expect(page.getByText('Типов встреч пока нет')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Типов встреч пока нет')).toBeVisible();
    await stale.getByRole('button', { name: 'Подтвердить запись', exact: true }).click();
    await expect(
      stale.getByText('Тип встречи недоступен для новой записи', { exact: true }),
    ).toBeVisible();
    await expect(
      stale.getByRole('button', { name: 'Подтвердить запись', exact: true }),
    ).not.toBeVisible();
    await expect(stale).toHaveURL(/\/book\/delete-type$/);
    await page.goto(`${server.address}/book`);
    await expect(page.getByText('Типов встреч пока нет')).toBeVisible();
    await page.goto(`${server.address}/book/delete-type`);
    await expect(page.getByRole('heading', { name: 'Тип встречи недоступен' })).toBeVisible();
    await page.goto(`${server.address}/bookings/${original.booking.id}`);
    await expect(page.getByRole('heading', { name: 'Запись подтверждена' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText(
      'Тип встречи удалён, новая запись недоступна. Ваше бронирование остаётся в силе',
    );
    await expect(page.getByText('guest@example.test', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('Договорённость', { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.goto(`${server.address}/owner/meetings`);
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.getByText('guest@example.test', { exact: true })).toBeVisible();
    const cancel = page.getByRole('button', { name: /Отменить встречу/ });
    await cancel.press('Enter');
    const cancellation = page.getByRole('dialog', { name: 'Отменить встречу?' });
    await expect(cancellation.getByRole('button', { name: 'Не отменять' })).toBeFocused();
    await cancellation.getByRole('button', { name: 'Не отменять' }).press('Escape');
    await expect(cancellation).not.toBeVisible();
    await expect(cancel).toBeFocused();
    await cancel.press('Enter');
    await cancellation
      .getByRole('button', { name: 'Отменить встречу', exact: true })
      .press('Enter');
    await expect(page.getByText('Встреча отменена', { exact: true })).toBeVisible();
    await expect(page.getByText('Предстоящих встреч пока нет')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Предстоящие и текущие встречи' }),
    ).toBeFocused();
    await page.reload();
    await expect(page.getByText('Предстоящих встреч пока нет')).toBeVisible();
    await page.goto(`${server.address}/bookings/${original.booking.id}`);
    await expect(page.getByRole('heading', { name: 'Встреча отменена' })).toBeVisible();
    await expect(page.getByText(/Ваше бронирование остаётся в силе/)).not.toBeVisible();
    await expect(page.getByRole('button', { name: /Отменить встречу/ })).not.toBeVisible();
    await expect(page.getByText('guest@example.test', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Встреча отменена' })).toBeVisible();
  } finally {
    await stale.close();
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
