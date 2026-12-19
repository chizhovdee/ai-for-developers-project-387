import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startProduction } from '../helpers/production';
import { createMeetingType } from '../../packages/api-client/src/generated';
import { insertBooking } from '../helpers/bookings';

async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

test('владелец создаёт тип; гость бронирует; постоянная страница и список владельца показывают запись', async ({
  page,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-browser-'));
  const server = await startProduction(
    path.join(directory, 'calendar.sqlite'),
    '2026-12-28T05:00:00.000Z',
  );
  try {
    await page.goto(`${server.address}/owner`);
    await page.getByRole('link', { name: 'Типы встреч' }).click();
    await expect(page.getByText('Типов встреч пока нет')).toBeVisible();
    await page.getByRole('button', { name: 'Создать тип встречи' }).click();
    const dialog = page.getByRole('dialog', { name: 'Новый тип встречи' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Название')).toBeFocused();
    await dialog.getByLabel('Название').fill('Знакомство');
    await dialog.getByLabel('Публичный код').fill('intro-call');
    await dialog.getByLabel('Описание').fill('Первый разговор о проекте');
    await dialog.getByLabel('Длительность, минуты').fill('30');
    await dialog.getByRole('button', { name: 'Создать', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await page.getByRole('link', { name: 'Открыть страницу записи' }).click();
    await expect(page.getByRole('heading', { name: 'Знакомство', exact: true })).toBeVisible();
    await expect(page.getByText('Первый разговор о проекте')).toBeVisible();
    await expect(page.getByText('Длительность · 30 мин')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Знакомство', exact: true })).toBeVisible();
    await page.locator('.slot-list button').first().click();
    await page.getByLabel('Имя').fill('Вымышленный гость');
    await page.getByLabel('Email').fill('guest@example.test');
    await page.getByLabel('Заметка').fill('Вопросы о проекте');
    const statuses: number[] = [];
    // The real backend commits. Only delivery of its first response is lost.
    await page.route('**/api/bookings', async (route) => {
      const response = await route.fetch();
      statuses.push(response.status());
      if (statuses.length === 1) await route.abort('connectionreset');
      else await route.fulfill({ response });
    });
    await page.getByRole('button', { name: 'Подтвердить запись', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Не удалось подтвердить результат');
    await expect(page.getByRole('heading', { name: 'Запись подтверждена' })).not.toBeVisible();
    await expect(page.getByLabel('Email')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Назад к календарю' })).toBeDisabled();
    await page.getByRole('button', { name: 'Повторить прежнюю попытку' }).click();
    await expect(page.getByRole('alert')).not.toBeVisible();
    await expect(page).toHaveURL(/\/bookings\/1$/);
    expect(statuses).toEqual([201, 200]);
    await expect(page.getByRole('heading', { name: 'Запись подтверждена' })).toBeVisible();
    await page.reload();
    await expect(page.getByText('guest@example.test', { exact: true })).toBeVisible();
    await expect(page.getByText('Вопросы о проекте', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Все типы встреч' }).click();
    await expect(page.getByRole('link', { name: 'Подробнее' })).toBeVisible();
    await page.goto(`${server.address}/owner/meetings`);
    await expect(
      page.getByRole('heading', { name: 'Предстоящие и текущие встречи' }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Знакомство', exact: true })).toBeVisible();
    await expect(page.getByText('Вымышленный гость', { exact: true })).toBeVisible();
    await expect(page.getByText('guest@example.test', { exact: true })).toBeVisible();
    await expect(page.getByText('Вопросы о проекте', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText('guest@example.test', { exact: true })).toBeVisible();
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

for (const viewport of [
  { width: 320, height: 720 },
  { width: 1280, height: 800 },
]) {
  test(`${viewport.width}px: порядок полей, фокус на названии, подсказка о коде, занятый код и сброс черновика`, async ({
    page,
  }) => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-browser-'));
    const server = await startProduction(path.join(directory, 'calendar.sqlite'));
    try {
      const code = 'a'.repeat(64);
      const name = 'Я'.repeat(100);
      const description = 'Д'.repeat(2000);
      await createMeetingType({
        baseUrl: server.address,
        body: { code, name, description, durationMinutes: 480 },
        throwOnError: true,
      });
      await page.setViewportSize(viewport);
      await page.goto(`${server.address}/owner/types`);
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const createButton = page.getByRole('button', { name: 'Создать тип встречи' });
      await createButton.click();
      const dialog = page.getByRole('dialog', { name: 'Новый тип встречи' });
      await expect(dialog).toBeVisible();
      const nameField = dialog.getByLabel('Название');
      const codeField = dialog.getByLabel('Публичный код');
      const descriptionField = dialog.getByLabel('Описание');
      const durationField = dialog.getByLabel('Длительность, минуты');
      await expect(nameField).toBeFocused();
      expect(await nameField.evaluate((element) => getComputedStyle(element).outline)).toContain(
        '3px',
      );
      const boxes = [];
      for (const field of [nameField, codeField, descriptionField, durationField]) {
        const box = await field.boundingBox();
        expect(box).not.toBeNull();
        boxes.push(box!);
      }
      for (let index = 0; index < boxes.length - 1; index++) {
        expect(boxes[index + 1]!.y).toBeGreaterThan(boxes[index]!.y);
      }
      const codeHint = dialog.getByText(/1–64 строчных латинских/);
      await expect(codeHint).toBeVisible();
      await expect(codeHint).toContainText('одиночные дефисы внутри');
      expect(
        await codeHint.evaluate((element) => {
          const codeInput = document.getElementById('code')!;
          const descriptionInput = document.getElementById('description')!;
          return {
            afterCode: Boolean(
              codeInput.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING,
            ),
            beforeDescription: Boolean(
              element.compareDocumentPosition(descriptionInput) & Node.DOCUMENT_POSITION_FOLLOWING,
            ),
          };
        }),
      ).toEqual({ afterCode: true, beforeDescription: true });
      const codeBox = await codeField.boundingBox();
      const hintBox = await codeHint.boundingBox();
      const descriptionBox = await descriptionField.boundingBox();
      expect(hintBox).not.toBeNull();
      expect(hintBox!.y).toBeGreaterThan(codeBox!.y + codeBox!.height);
      expect(descriptionBox!.y).toBeGreaterThan(hintBox!.y + hintBox!.height);
      const constraints = dialog.getByText(/описание до 2000 символов/);
      await expect(constraints).toBeVisible();
      await expect(constraints).toContainText('Название до 100');
      await expect(constraints).toContainText('Длительность 5–480 минут, шаг 5');

      await page.keyboard.press('Tab');
      await expect(codeField).toBeFocused();
      expect(await codeField.evaluate((element) => getComputedStyle(element).outline)).toContain(
        '3px',
      );
      await page.keyboard.press('Tab');
      await expect(descriptionField).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(durationField).toBeFocused();
      for (let step = 0; step < 10; step++) {
        await page.locator(':focus').press('Tab');
        expect(
          await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
        ).toBe(true);
      }

      const draftName = 'Ч'.repeat(100);
      await nameField.fill(draftName);
      await codeField.fill(code);
      await descriptionField.fill(description);
      await durationField.fill('480');
      await expectNoHorizontalOverflow(page);
      expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      await dialog.getByRole('button', { name: 'Создать', exact: true }).click();
      await expect(dialog.getByRole('alert')).toContainText('Этот код уже занят');
      await expect(codeField).toHaveAttribute('aria-invalid', 'true');
      await expect(nameField).toHaveValue(draftName);
      await expect(codeField).toHaveValue(code);
      await expect(descriptionField).toHaveValue(description);
      await expect(durationField).toHaveValue('480');
      await expectNoHorizontalOverflow(page);
      await page.keyboard.press('Escape');
      await expect(dialog).not.toBeVisible();
      await expect(createButton).toBeFocused();
      await createButton.click();
      await expect(dialog).toBeVisible();
      await expect(nameField).toBeFocused();
      await expect(nameField).toHaveValue('');
      await expect(codeField).toHaveValue('');
      await expect(descriptionField).toHaveValue('');
      await expect(durationField).toHaveValue('');
      await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
      await expect(dialog).not.toBeVisible();
      const publicLink = page.getByRole('link', { name: 'Открыть страницу записи' });
      await expect(publicLink).toHaveAttribute('href', `/book/${code}`);
      await publicLink.click();
      await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
      await expectNoHorizontalOverflow(page);
    } finally {
      await server.stop();
      await rm(directory, { recursive: true, force: true });
    }
  });
}

test('320px: conflict refreshes availability without choosing a replacement and preserves long guest data', async ({
  page,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-browser-'));
  const databasePath = path.join(directory, 'calendar.sqlite');
  const server = await startProduction(databasePath, '2026-12-28T05:00:00.000Z');
  try {
    const name = 'Я'.repeat(100);
    await createMeetingType({
      baseUrl: server.address,
      body: { code: 'conflict', name, description: 'Вопросы', durationMinutes: 30 },
      throwOnError: true,
    });
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`${server.address}/book/conflict`);
    await page.locator('.slot-list button').first().press('Enter');
    await expect(page.getByRole('heading', { name: 'Подтверждение записи' })).toBeFocused();
    await page.getByLabel('Имя').fill(name);
    const email = `${'a'.repeat(240)}@example.test`;
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Заметка').fill('Д'.repeat(2000));
    await page.getByRole('button', { name: 'Назад к календарю' }).click();
    await page.locator('.slot-list button').first().click();
    await expect(page.getByLabel('Имя')).toHaveValue(name);
    await expect(page.getByLabel('Email')).toHaveValue(email);
    insertBooking(databasePath, 1, '2026-12-28T06:00:00.000Z', '2026-12-28T06:30:00.000Z');
    await page.getByRole('button', { name: 'Подтвердить запись', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('Это время уже занято. Выберите другой слот');
    await expect(page.getByRole('heading', { name: 'Свободное время', exact: true })).toBeVisible();
    await expect(page.getByLabel('Имя')).not.toBeVisible();
    await expect(page.getByRole('heading', { name: 'Подтверждение записи' })).not.toBeVisible();
    await page.locator('.slot-list button').first().press('Enter');
    await expect(page.getByLabel('Имя')).toHaveValue(name);
    await expect(page.getByLabel('Заметка')).toHaveValue('Д'.repeat(2000));
    await expectNoHorizontalOverflow(page);
    await page.getByRole('button', { name: 'Подтвердить запись', exact: true }).click();
    await expect(page).toHaveURL(/\/bookings\/2$/);
    await expect(page.getByRole('heading', { name: 'Запись подтверждена' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.reload();
    await expect(page.getByText(email, { exact: true })).toBeVisible();
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
