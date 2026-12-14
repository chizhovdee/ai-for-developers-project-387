import { test, expect } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { startProduction } from '../helpers/production';
import { createMeetingType } from '../../packages/api-client/src/generated';
import { insertBooking } from '../helpers/bookings';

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
    await dialog.getByLabel('Публичный код').fill('intro-call');
    await dialog.getByLabel('Название').fill('Знакомство');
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

test('узкий экран: длинные данные помещаются, модальное окно удерживает фокус и сбрасывает черновик', async ({
  page,
}) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'calendar-browser-'));
  const server = await startProduction(path.join(directory, 'calendar.sqlite'));
  try {
    const code = 'a'.repeat(64);
    const name = 'Я'.repeat(100);
    await createMeetingType({
      baseUrl: server.address,
      body: { code, name, description: 'Д'.repeat(2000), durationMinutes: 480 },
      throwOnError: true,
    });
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(`${server.address}/owner/types`);
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.getByRole('button', { name: 'Создать тип встречи' }).click();
    const dialog = page.getByRole('dialog', { name: 'Новый тип встречи' });
    await expect(dialog).toBeVisible();
    // Start from a known focused field and follow real keyboard navigation.
    await dialog.getByLabel('Публичный код').fill('draft');
    for (let step = 0; step < 10; step++) {
      await page.locator(':focus').press('Tab');
      expect(
        await page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))),
      ).toBe(true);
    }
    await page.locator(':focus').press('Escape');
    await expect(dialog).not.toBeVisible();
    await page.getByRole('button', { name: 'Создать тип встречи' }).click();
    await expect(dialog).toBeVisible();
    expect(await dialog.getByLabel('Публичный код').inputValue()).toBe('');
    await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    const publicLink = page.getByRole('link', { name: 'Открыть страницу записи' });
    await expect(publicLink).toHaveAttribute('href', `/book/${code}`);
    await publicLink.click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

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
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.getByRole('button', { name: 'Подтвердить запись', exact: true }).click();
    await expect(page).toHaveURL(/\/bookings\/2$/);
    await expect(page.getByRole('heading', { name: 'Запись подтверждена' })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.reload();
    await expect(page.getByText(email, { exact: true })).toBeVisible();
  } finally {
    await server.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
