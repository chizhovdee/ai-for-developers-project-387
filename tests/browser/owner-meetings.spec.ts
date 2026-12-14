import { test, expect } from '@playwright/test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startProduction } from '../helpers/production';
import { insertBooking } from '../helpers/bookings';
import { createMeetingType } from '../../packages/api-client/src/generated';

test.use({ timezoneId: 'Asia/Tokyo' });

test('owner snapshot: Moscow in another device zone, long data at 320px, real storage failure and manual refresh', async ({
  page,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-owner-browser-'));
  const databasePath = path.join(directory, 'calendar.sqlite');
  const clockPath = path.join(directory, 'now.txt');
  await writeFile(clockPath, '2026-12-28T07:00:00.000Z');
  const server = await startProduction(databasePath, `@${clockPath}`);
  try {
    const name = 'Я'.repeat(100);
    const email = `${'a'.repeat(240)}@example.test`;
    const note = '<b>Только текст</b>'.padEnd(2000, 'Д');
    await createMeetingType({
      baseUrl: server.address,
      body: { code: 'owner-snapshot', name, durationMinutes: 30, description: 'Вопросы' },
      throwOnError: true,
    });
    insertBooking(databasePath, 1, '2026-12-28T07:00:00.000Z', '2026-12-28T07:30:00.000Z');
    const db = new DatabaseSync(databasePath, { timeout: 250 });
    try {
      db.prepare('UPDATE bookings SET guestName = ?, guestEmail = ?, note = ? WHERE id = 1').run(
        name,
        email,
        note,
      );
      db.exec('UPDATE meeting_types SET deleted = 1 WHERE id = 1');
      await page.goto(`${server.address}/owner/meetings`);
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await expect(page.getByText('Часовой пояс: Москва (Europe/Moscow)')).toBeVisible();
      await expect(
        page.getByText('28 декабря 2026 г. в 10:00 — 28 декабря 2026 г. в 10:30'),
      ).toBeVisible();
      await expect(page.getByText(email, { exact: true })).toBeVisible();
      await expect(page.getByText(note, { exact: true })).toBeVisible();
      expect(await page.locator('article b').count()).toBe(0);
      await page.setViewportSize({ width: 320, height: 720 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);

      // Changing real storage and time must not mutate the already displayed snapshot.
      insertBooking(databasePath, 1, '2027-03-01T07:00:00.000Z', '2027-03-01T07:30:00.000Z');
      db.exec("UPDATE bookings SET note = '' WHERE id = 2");
      await writeFile(clockPath, '2026-12-28T07:30:00.000Z');
      await expect(page.getByText(email, { exact: true })).toBeVisible();
      await expect(page.getByText('Вымышленный гость', { exact: true })).not.toBeVisible();
      db.exec('BEGIN EXCLUSIVE');
      await page.getByRole('button', { name: 'Обновить', exact: true }).press('Enter');
      await expect(page.getByRole('alert')).toHaveText(
        'Не удалось обновить встречи. Показан прежний список.',
      );
      await expect(page.getByText(email, { exact: true })).toBeVisible();
      db.exec('ROLLBACK');
      await page.getByRole('button', { name: 'Обновить', exact: true }).press('Enter');
      await expect(page.getByText('Вымышленный гость', { exact: true })).toBeVisible();
      await expect(page.getByText(email, { exact: true })).not.toBeVisible();
      await expect(
        page.getByText('1 марта 2027 г. в 10:00 — 1 марта 2027 г. в 10:30'),
      ).toBeVisible();
      await expect(page.getByText('Заметка', { exact: true })).not.toBeVisible();
      await expect(page.getByRole('alert')).not.toBeVisible();
      await page.getByRole('link', { name: 'Предстоящие и текущие встречи' }).press('Tab');
      await expect(page.getByRole('button', { name: 'Обновить' })).toBeFocused();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.reload();
      await expect(page.getByText('Вымышленный гость', { exact: true })).toBeVisible();
    } finally {
      if (db.isTransaction) db.exec('ROLLBACK');
      db.close();
    }
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
