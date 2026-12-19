import { test, expect } from '@playwright/test';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startProduction } from '../helpers/production';
import { createMeetingType } from '../../packages/api-client/src/generated';

test.use({ timezoneId: 'Europe/Moscow' });

for (const width of [1440, 320]) {
  test(`${width}px: styled navigation, calendar beside slots or stacked, and highlighted meeting time`, async ({
    page,
  }) => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-visual-'));
    const server = await startProduction(
      path.join(directory, 'calendar.sqlite'),
      '2026-12-28T05:00:00.000Z',
    );
    const evidence = process.env['CALENDAR_VISUAL_EVIDENCE'];
    const measurements: Record<string, unknown> = {};
    async function capture(name: string) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      measurements[`${name}Links`] = await page.locator('a').evaluateAll((anchors) =>
        anchors.map((element) => {
          const style = getComputedStyle(element);
          return {
            text: element.textContent,
            href: element.getAttribute('href'),
            color: style.color,
            background: style.backgroundColor,
            decoration: style.textDecorationLine,
          };
        }),
      );
      if (evidence) {
        await mkdir(evidence, { recursive: true });
        await page.screenshot({
          path: path.join(evidence, `${width}-${name}.png`),
          fullPage: true,
        });
      }
    }
    async function checkMetadata() {
      const metadata = page.getByText('Длительность · 20 мин');
      await expect(metadata).toBeVisible();
      const presentation = await metadata.evaluate((element) => {
        const style = getComputedStyle(element);
        const description = element.nextElementSibling;
        return {
          background: style.backgroundColor,
          border: style.borderWidth,
          cursor: style.cursor,
          tag: element.tagName,
          beforeDescription: description?.classList.contains('type-description'),
        };
      });
      expect(presentation).toMatchObject({
        background: 'rgba(0, 0, 0, 0)',
        border: '0px',
        cursor: 'auto',
        tag: 'P',
        beforeDescription: true,
      });
      measurements['durationMetadata'] = presentation;
    }
    try {
      await createMeetingType({
        baseUrl: server.address,
        body: {
          code: 'intro',
          name: 'Первая встреча',
          description: 'Определим цели и обсудим проект',
          durationMinutes: 20,
        },
        throwOnError: true,
      });
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(`${server.address}/owner/types`);
      const nav = page.getByRole('navigation', { name: 'Разделы владельца' });
      await expect(nav.getByRole('link', { name: 'Типы встреч' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await checkMetadata();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(nav.getByRole('link', { name: 'Типы встреч' })).toBeFocused();
      measurements['navFocus'] = await page.locator(':focus').evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          outline: style.outline,
          color: style.color,
          background: style.backgroundColor,
          decoration: style.textDecorationLine,
        };
      });
      expect(String((measurements['navFocus'] as { outline: string }).outline)).toContain('3px');
      await capture('owner-types');
      const bookingLink = page.getByRole('link', { name: 'Открыть страницу записи' });
      await expect(bookingLink).toHaveAttribute('href', '/book/intro');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(bookingLink).toBeFocused();
      await bookingLink.press('Enter');
      await expect(page.getByRole('table', { name: 'Календарь свободных дат' })).toBeVisible();
      const calendar = await page.locator('.calendar-panel').boundingBox();
      const slots = await page.getByRole('region', { name: 'Слоты выбранного дня' }).boundingBox();
      expect(calendar).not.toBeNull();
      expect(slots).not.toBeNull();
      if (!calendar || !slots) throw new Error('Calendar panels are missing');
      measurements['calendar'] = calendar;
      measurements['slots'] = slots;
      if (width > 760) {
        expect(calendar.width).toBeLessThanOrEqual(400);
        expect(slots.x).toBeGreaterThanOrEqual(calendar.x + calendar.width);
        expect(Math.abs(slots.y - calendar.y)).toBeLessThan(2);
      } else {
        expect(slots.y).toBeGreaterThanOrEqual(calendar.y + calendar.height);
      }
      const buttons = page.locator('.slot-list button');
      await expect(buttons.first()).toHaveText('09:00');
      expect((await buttons.allTextContents()).slice(0, 3)).toEqual(['09:00', '09:20', '09:40']);
      await expect(buttons).toHaveCount(27);
      for (const label of await buttons.allTextContents()) expect(label).toMatch(/^\d{2}:\d{2}$/);
      await expect(buttons.first()).toHaveAttribute(
        'aria-label',
        /28 декабря 2026.*09:00.*09:20.*Europe\/Moscow/,
      );
      const slotBox = await buttons.first().boundingBox();
      expect(slotBox?.height).toBeGreaterThanOrEqual(44);
      measurements['slot'] = slotBox;
      measurements['slotScroll'] = await page.locator('.slot-list').evaluate((element) => ({
        height: element.clientHeight,
        scrollHeight: element.scrollHeight,
        overflow: getComputedStyle(element).overflowY,
      }));
      const selectedDay = page.getByRole('button', { name: '2026-12-28', exact: true });
      await expect(selectedDay).toHaveAttribute('aria-pressed', 'true');
      measurements['selectedDay'] = await selectedDay.evaluate((element) => ({
        color: getComputedStyle(element).color,
        background: getComputedStyle(element).backgroundColor,
      }));
      await buttons.first().press('Tab');
      await expect(buttons.nth(1)).toBeFocused();
      measurements['slotFocus'] = await page
        .locator(':focus')
        .evaluate((element) => getComputedStyle(element).outline);
      expect(measurements['slotFocus']).toContain('3px');
      await capture('calendar');
      await buttons.first().press('Enter');
      await expect(page.getByRole('heading', { name: 'Подтверждение записи' })).toBeFocused();
      await expect(page.locator('.meeting-time time')).toHaveAttribute(
        'datetime',
        '2026-12-28T06:00:00.000Z',
      );
      await capture('confirmation');
      await page.getByLabel('Имя', { exact: true }).fill('Вымышленный гость');
      await page.getByLabel('Email', { exact: true }).fill('guest@example.test');
      await page.getByRole('button', { name: 'Подтвердить запись', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Запись подтверждена' })).toBeVisible();
      await expect(page.locator('.meeting-time time')).toBeVisible();
      await capture('permanent');
      const permanentUrl = page.url();
      await page.getByRole('link', { name: 'Все типы встреч' }).click();
      await expect(page.getByText('Загружаем типы встреч…')).not.toBeVisible();
      const details = page.getByRole('link', { name: 'Подробнее' });
      await expect(details).toHaveAttribute('href', '/book/intro');
      await checkMetadata();
      measurements['cardAction'] = await details.evaluate((element) => ({
        color: getComputedStyle(element).color,
        background: getComputedStyle(element).backgroundColor,
        decoration: getComputedStyle(element).textDecorationLine,
      }));
      await capture('public-types');
      await page.goto(`${server.address}/owner/meetings`);
      await expect(
        page.getByRole('navigation').getByRole('link', { name: 'Предстоящие и текущие встречи' }),
      ).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('.meeting-time time')).toBeVisible();
      await capture('owner-meetings');
      await page.goto(permanentUrl);
      await page.getByRole('button', { name: 'Отменить встречу', exact: true }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Отменить встречу', exact: true })
        .click();
      await expect(page.getByRole('heading', { name: 'Встреча отменена' })).toBeVisible();
      await capture('cancelled');
      if (evidence)
        await writeFile(
          path.join(evidence, `${width}-measurements.json`),
          JSON.stringify(measurements, null, 2),
        );
    } finally {
      await server.stop();
      await rm(directory, { recursive: true, force: true });
    }
  });
}
