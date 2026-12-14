import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startProduction } from '../helpers/production';
import { insertBooking } from '../helpers/bookings';
import { createMeetingType } from '../../packages/api-client/src/generated';

test.use({ timezoneId: 'Asia/Tokyo' });

test('real availability: device zone, occupied intervals, midnight, month navigation and keyboard at 320px', async ({
  page,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-browser-'));
  const databasePath = path.join(directory, 'calendar.sqlite');
  const server = await startProduction(databasePath, '2026-12-31T14:00:00.000Z');
  try {
    for (const code of ['calendar', 'other']) {
      await createMeetingType({
        baseUrl: server.address,
        body: { code, name: 'Разговор', description: 'Вопросы', durationMinutes: 30 },
        throwOnError: true,
      });
    }
    insertBooking(databasePath, 2, '2026-12-31T14:00:00.000Z', '2026-12-31T14:30:00.000Z');
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`${server.address}/book/calendar`);
    await expect(page.getByText('Часовой пояс: Asia/Tokyo')).toBeVisible();
    await expect(page.getByText('Диапазон местных дат: 2026-12-31 — 2027-01-14')).toBeVisible();
    const slot = page.getByRole('button', { name: /31 декабря 2026.*23:30.*1 января 2027.*00:00/ });
    await expect(slot).toBeVisible();
    await slot.press('Enter');
    await expect(page.getByRole('heading', { name: 'Подтверждение записи' })).toBeVisible();
    await expect(page.getByText('Время не удерживается до подтверждения записи.')).toBeVisible();
    await page.getByRole('button', { name: 'Назад к календарю' }).click();
    await page.getByRole('button', { name: 'Следующий месяц' }).click();
    await page.getByRole('button', { name: '2027-01-01' }).click();
    await expect(page.getByRole('heading', { name: 'Слоты на 2027-01-01' })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.reload();
    await expect(slot).toBeVisible();
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
