import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startProduction } from '../helpers/production';

test('шапка: компактное меню на 320px, клавиатура, текущий раздел и все маршруты', async ({
  page,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-header-browser-'));
  const server = await startProduction(path.join(directory, 'calendar.sqlite'));
  try {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`${server.address}/`);
    const menu = page.getByRole('navigation', { name: 'Основная навигация' });
    const guestLink = menu.getByRole('link', { name: 'Записаться' });
    const adminLink = menu.getByRole('link', { name: 'Админка' });
    await expect(guestLink).toBeVisible();
    await expect(adminLink).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Запись на звонок' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(guestLink).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(adminLink).toBeFocused();
    const focusOutline = await adminLink.evaluate((element) => getComputedStyle(element).outline);
    expect(focusOutline).toContain('3px');

    await guestLink.click();
    await expect(page).toHaveURL(/\/book$/);
    await expect(guestLink).toHaveAttribute('aria-current', 'page');
    await expect(adminLink).not.toHaveAttribute('aria-current');

    await adminLink.click();
    await expect(page).toHaveURL(/\/owner\/types$/);
    await expect(adminLink).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('navigation', { name: 'Разделы владельца' })).toBeVisible();

    for (const location of ['/book/intro', '/bookings/1']) {
      await page.goto(`${server.address}${location}`);
      await expect(guestLink).toBeVisible();
      await expect(adminLink).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
