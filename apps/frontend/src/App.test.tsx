// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { renderRoute } from './test/render';

beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn<() => void>(),
      removeEventListener: vi.fn<() => void>(),
    })),
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ items: [] })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderApp(initialLocation = '/') {
  return renderRoute(initialLocation);
}

for (const location of ['/book', '/owner/types']) {
  test(`${location}: карточка показывает длительность перед описанием и настоящую ссылку действия`, async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          items: [
            {
              id: 1,
              code: 'intro',
              name: 'Знакомство',
              description: 'Первый звонок',
              durationMinutes: 15,
            },
          ],
        }),
      ),
    );
    renderApp(location);
    const duration = await screen.findByText('Длительность · 15 мин');
    expect(
      duration.compareDocumentPosition(screen.getByText('Первый звонок')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: location === '/book' ? 'Подробнее' : 'Открыть страницу записи' })
        .getAttribute('href'),
    ).toBe('/book/intro');
    expect(screen.queryByText(/http.*\/book\/intro/)).toBeNull();
  });
}

test('навигация владельца отмечает текущую страницу и обновляет её при клиентском переходе', async () => {
  renderApp('/owner/types');
  const nav = within(await screen.findByRole('navigation', { name: 'Разделы владельца' }));
  expect(nav.getByRole('link', { name: 'Типы встреч' }).getAttribute('aria-current')).toBe('page');
  const meetings = nav.getByRole('link', { name: 'Предстоящие и текущие встречи' });
  expect(meetings.getAttribute('aria-current')).toBeNull();
  fireEvent.click(meetings);
  await screen.findByRole('heading', { name: 'Предстоящие и текущие встречи' });
  const updatedNav = within(screen.getByRole('navigation', { name: 'Разделы владельца' }));
  expect(
    updatedNav
      .getByRole('link', { name: 'Предстоящие и текущие встречи' })
      .getAttribute('aria-current'),
  ).toBe('page');
});

test('меню в шапке ведёт в разделы гостя и владельца и выделяет текущий', async () => {
  const history = renderApp('/book');
  await screen.findByRole('navigation', { name: 'Основная навигация' });
  const headerMenu = () => within(screen.getByRole('navigation', { name: 'Основная навигация' }));
  const guestLink = headerMenu().getByRole('link', { name: 'Записаться' });
  const adminLink = headerMenu().getByRole('link', { name: 'Админка' });
  expect(guestLink.getAttribute('href')).toBe('/book');
  expect(guestLink.getAttribute('aria-current')).toBe('page');
  expect(adminLink.getAttribute('href')).toBe('/owner');
  expect(adminLink.getAttribute('aria-current')).toBeNull();

  fireEvent.click(adminLink);
  await waitFor(() => expect(history.location.pathname).toBe('/owner/types'));
  await screen.findByRole('navigation', { name: 'Разделы владельца' });
  expect(headerMenu().getByRole('link', { name: 'Админка' }).getAttribute('aria-current')).toBe(
    'page',
  );
  expect(
    headerMenu().getByRole('link', { name: 'Записаться' }).getAttribute('aria-current'),
  ).toBeNull();

  fireEvent.click(
    within(screen.getByRole('navigation', { name: 'Разделы владельца' })).getByRole('link', {
      name: 'Предстоящие и текущие встречи',
    }),
  );
  await waitFor(() => expect(history.location.pathname).toBe('/owner/meetings'));
  expect(headerMenu().getByRole('link', { name: 'Админка' }).getAttribute('aria-current')).toBe(
    'page',
  );

  fireEvent.click(headerMenu().getByRole('link', { name: 'Записаться' }));
  await waitFor(() => expect(history.location.pathname).toBe('/book'));
  expect(screen.queryByRole('navigation', { name: 'Разделы владельца' })).toBeNull();
  expect(headerMenu().getByRole('link', { name: 'Записаться' }).getAttribute('aria-current')).toBe(
    'page',
  );
  expect(
    headerMenu().getByRole('link', { name: 'Админка' }).getAttribute('aria-current'),
  ).toBeNull();
});

for (const location of ['/book/intro', '/bookings/1']) {
  test(`${location}: меню в шапке остаётся доступным, логотип ведёт на главную`, async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) =>
        request.url.endsWith('/bookings/1')
          ? Response.json({
              serverNow: '2026-12-28T05:00:00.000Z',
              booking: {
                id: 1,
                meetingTypeId: 1,
                meetingTypeCode: 'intro',
                meetingTypeName: 'Знакомство',
                durationMinutes: 30,
                meetingTypeDeleted: false,
                startsAt: '2026-12-28T06:00:00.000Z',
                endsAt: '2026-12-28T06:30:00.000Z',
                guestName: 'Гость',
                guestEmail: 'guest@example.test',
                note: null,
                status: 'confirmed',
              },
            })
          : Response.json({
              id: 1,
              code: 'intro',
              name: 'Знакомство',
              description: 'Первый звонок',
              durationMinutes: 30,
            }),
      ),
    );
    renderApp(location);
    const headerMenu = within(
      await screen.findByRole('navigation', { name: 'Основная навигация' }),
    );
    expect(headerMenu.getByRole('link', { name: 'Записаться' }).getAttribute('href')).toBe('/book');
    expect(headerMenu.getByRole('link', { name: 'Админка' }).getAttribute('href')).toBe('/owner');
    expect(headerMenu.getByRole('link', { name: 'Записаться' }).getAttribute('aria-current')).toBe(
      location.startsWith('/book/') ? 'page' : null,
    );
    expect(screen.getByRole('link', { name: 'Запись на звонок' }).getAttribute('href')).toBe('/');
  });
}

test('гость видит объяснение записи и переход к ней', async () => {
  renderApp();

  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Запись на звонок');
  expect(screen.getByRole('link', { name: 'Посмотреть типы встреч' }).getAttribute('href')).toBe(
    '/book',
  );
  expect(screen.getByText('Выберите время и подтвердите запись без регистрации')).toBeDefined();
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'Выберите тип встречи',
    'Выберите свободное время',
    'Запишитесь на звонок',
  ]);
});

test('по адресу записи гость видит пустой список без формы и может вернуться на главную', async () => {
  renderApp('/book');

  expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('Типы встреч');
  expect(screen.getByRole('link', { name: 'На главную' }).getAttribute('href')).toBe('/');
  expect(document.querySelector('form')).toBeNull();
  expect(await screen.findByText('Типов встреч пока нет')).toBeDefined();
});

test('ссылки переключают страницы на клиенте, сохраняя общий layout', async () => {
  const history = renderApp();
  const bookingLink = await screen.findByRole('link', { name: 'Посмотреть типы встреч' });
  const header = screen.getByRole('banner');

  fireEvent.click(bookingLink);

  await screen.findByRole('heading', { name: 'Типы встреч' });
  expect(history.location.pathname).toBe('/book');
  expect(screen.getByRole('banner')).toBe(header);

  fireEvent.click(screen.getByRole('link', { name: 'На главную' }));

  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  expect(history.location.pathname).toBe('/');
  expect(screen.getByRole('banner')).toBe(header);
});

test('кнопки назад и вперёд восстанавливают страницу из истории', async () => {
  const history = renderApp();
  fireEvent.click(await screen.findByRole('link', { name: 'Посмотреть типы встреч' }));
  await screen.findByRole('heading', { name: 'Типы встреч' });

  history.back();
  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  await waitFor(() => expect(history.location.pathname).toBe('/'));

  history.forward();
  await screen.findByRole('heading', { name: 'Типы встреч' });
  await waitFor(() => expect(history.location.pathname).toBe('/book'));
});

test('ссылка бренда возвращает на главную на стороне клиента', async () => {
  const history = renderApp('/book');
  await screen.findByRole('heading', { name: 'Типы встреч' });
  fireEvent.click(screen.getByRole('link', { name: 'Запись на звонок' }));

  await screen.findByRole('heading', { level: 1, name: 'Запись на звонок' });
  expect(history.location.pathname).toBe('/');
});

for (const location of ['/book', '/owner/types']) {
  test(`${location}: загрузка, ошибка и пустой ответ различимы; повтор доступен`, async () => {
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
    renderApp(location);
    await screen.findByText('Загружаем типы встреч…');
    expect(screen.queryByText('Типов встреч пока нет')).toBeNull();
    await waitFor(() => expect(respond).toBeDefined());
    respond(
      Response.json(
        { code: 'STORAGE_BUSY', message: 'Хранилище занято. Повторите запрос' },
        { status: 503 },
      ),
    );
    await screen.findByText('Не удалось загрузить типы встреч');
    expect(screen.queryByText('Типов встреч пока нет')).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ items: [] })),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByText('Типов встреч пока нет');
    expect(Boolean(screen.queryByRole('button', { name: 'Создать тип встречи' }))).toBe(
      location === '/owner/types',
    );
  });
}

test('форма нового типа: поля идут от названия к длительности, автофокус на названии', async () => {
  renderApp('/owner/types');
  fireEvent.click(await screen.findByRole('button', { name: 'Создать тип встречи' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Новый тип встречи' }));
  const labels = ['Название', 'Публичный код', 'Описание', 'Длительность, минуты'];
  const controls = labels.map((label) => dialog.getByLabelText(label));
  for (let index = 0; index < controls.length - 1; index++) {
    expect(
      controls[index]!.compareDocumentPosition(controls[index + 1]!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
  expect(controls[0]!.getAttribute('id')).toBe('name');
  expect(controls[0]!.getAttribute('name')).toBe('name');
  expect(controls[0]!.hasAttribute('data-autofocus')).toBe(true);
  for (const control of controls.slice(1)) {
    expect(control.hasAttribute('data-autofocus')).toBe(false);
  }
});

test('форма нового типа: пояснение о коде под полем кода, ограничения остаются в форме', async () => {
  renderApp('/owner/types');
  fireEvent.click(await screen.findByRole('button', { name: 'Создать тип встречи' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Новый тип встречи' }));
  const name = dialog.getByLabelText('Название');
  const code = dialog.getByLabelText('Публичный код');
  const description = dialog.getByLabelText('Описание');
  const codeHint = dialog.getByText(/1–64 строчных латинских/);
  expect(codeHint.textContent).toContain('одиночные дефисы внутри');
  expect(code.compareDocumentPosition(codeHint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(
    codeHint.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(name.compareDocumentPosition(codeHint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const constraints = dialog.getByText(/Название до 100/);
  expect(constraints.textContent).toContain('описание до 2000 символов');
  expect(constraints.textContent).toContain('Длительность 5–480 минут, шаг 5');
  expect(name.compareDocumentPosition(constraints) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('ошибка занятого кода сохраняет черновик; отмена сбрасывает, успех закрывает и обновляет список', async () => {
  renderApp('/owner/types');
  fireEvent.click(await screen.findByRole('button', { name: 'Создать тип встречи' }));
  const dialog = within(await screen.findByRole('dialog'));
  for (const [label, value] of [
    ['Название', 'Разговор'],
    ['Публичный код', 'review'],
    ['Описание', 'Вопросы'],
    ['Длительность, минуты', '30'],
  ])
    fireEvent.change(dialog.getByLabelText(label!), { target: { value } });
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
  fireEvent.click(dialog.getByRole('button', { name: /^Создать$/ }));
  expect(dialog.getByRole('button', { name: 'Создаём…' }).hasAttribute('disabled')).toBe(true);
  await waitFor(() => expect(respond).toBeDefined());
  respond(
    Response.json(
      {
        code: 'MEETING_TYPE_CODE_TAKEN',
        message: 'Этот код уже занят',
        fieldErrors: [{ field: 'code', message: 'Этот код уже занят' }],
      },
      { status: 409 },
    ),
  );
  await dialog.findByRole('alert');
  expect((dialog.getByLabelText('Публичный код') as HTMLInputElement).value).toBe('review');
  expect((dialog.getByLabelText('Название') as HTMLInputElement).value).toBe('Разговор');
  expect(dialog.getByLabelText('Публичный код').getAttribute('aria-invalid')).toBe('true');
  fireEvent.click(dialog.getByRole('button', { name: 'Отмена' }));
  fireEvent.click(screen.getByRole('button', { name: 'Создать тип встречи' }));
  const fresh = within(await screen.findByRole('dialog'));
  expect((fresh.getByLabelText('Название') as HTMLInputElement).value).toBe('');
  expect((fresh.getByLabelText('Публичный код') as HTMLInputElement).value).toBe('');
  expect((fresh.getByLabelText('Описание') as HTMLTextAreaElement).value).toBe('');
  expect((fresh.getByLabelText('Длительность, минуты') as HTMLInputElement).value).toBe('');
  expect(fresh.getByLabelText('Название').hasAttribute('data-autofocus')).toBe(true);
  const item = {
    id: 1,
    code: 'intro-call',
    name: 'Знакомство',
    description: 'Первый звонок',
    durationMinutes: 30,
  };
  for (const [label, value] of [
    ['Название', 'Знакомство'],
    ['Публичный код', 'intro-call'],
    ['Описание', 'Первый звонок'],
    ['Длительность, минуты', '30'],
  ]) {
    fireEvent.change(fresh.getByLabelText(label!), { target: { value } });
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) =>
      Response.json(request.method === 'POST' ? item : { items: [item] }, {
        status: request.method === 'POST' ? 201 : 200,
      }),
    ),
  );
  fireEvent.click(fresh.getByRole('button', { name: /^Создать$/ }));
  await screen.findByRole('heading', { name: 'Знакомство' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('link', { name: 'Открыть страницу записи' }).getAttribute('href')).toBe(
    '/book/intro-call',
  );
});

test('неизвестный код не подменяется типом и даёт переход к списку', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        {
          code: 'MEETING_TYPE_NOT_FOUND',
          message: 'Тип встречи не найден',
        },
        { status: 404 },
      ),
    ),
  );
  renderApp('/book/unknown');
  await screen.findByRole('heading', { name: 'Тип встречи не найден' });
  expect(screen.getByRole('link', { name: 'Все типы встреч' }).getAttribute('href')).toBe('/book');
  expect(screen.queryByText('Выбор времени и бронирование пока недоступны')).toBeNull();
});

test('a late create response refreshes the list without closing a newly opened draft', async () => {
  let respond!: (response: Response) => void;
  const item = { id: 1, code: 'late', name: 'Поздний ответ', description: '', durationMinutes: 30 };
  let created = false;
  vi.stubGlobal(
    'fetch',
    vi.fn<(request: Request) => Promise<Response>>(async (request) => {
      if (request.method === 'POST')
        return new Promise((resolve) => {
          respond = resolve;
        });
      return Response.json({ items: created ? [item] : [] });
    }),
  );
  renderApp('/owner/types');
  fireEvent.click(await screen.findByRole('button', { name: 'Создать тип встречи' }));
  let dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: /^Создать$/ }));
  await waitFor(() => expect(respond).toBeDefined());
  fireEvent.click(dialog.getByRole('button', { name: 'Отмена' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'Создать тип встречи' }));
  dialog = within(await screen.findByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Название'), { target: { value: 'Новый черновик' } });
  fireEvent.change(dialog.getByLabelText('Публичный код'), { target: { value: 'new-draft' } });
  created = true;
  respond(Response.json(item, { status: 201 }));
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Поздний ответ', hidden: true })).toBeDefined(),
  );
  expect((screen.getByLabelText('Название') as HTMLInputElement).value).toBe('Новый черновик');
  expect((screen.getByLabelText('Публичный код') as HTMLInputElement).value).toBe('new-draft');
  expect(screen.getByRole('dialog')).toBeDefined();
});

test('deleted public type explains unavailability without opening a booking form', async () => {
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
  renderApp('/book/intro');
  await screen.findByRole('heading', { name: 'Тип встречи недоступен' });
  expect(screen.queryByRole('button', { name: 'Подтвердить запись' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Все типы встреч' })).toBeDefined();
});

const bookingType = {
  id: 1,
  code: 'intro',
  name: 'Знакомство',
  description: 'Вопросы',
  durationMinutes: 30,
};
const bookingAvailability = {
  serverNow: '2026-12-28T05:00:00.000Z',
  ownerTimeZone: 'Europe/Moscow',
  windowStartDate: '2026-12-28',
  windowEndDate: '2027-01-10',
  slots: [{ startsAt: '2026-12-28T06:00:00.000Z', endsAt: '2026-12-28T06:30:00.000Z' }],
};

test('owner confirms deletion, retains the type during pending/error and removes it only after 204', async () => {
  const requests: Request[] = [];
  let respond!: (response: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      requests.push(request);
      if (request.method === 'DELETE')
        return new Promise<Response>((resolve) => {
          respond = resolve;
        });
      return Response.json({ items: [bookingType] });
    }),
  );
  renderApp('/owner/types');
  fireEvent.click(await screen.findByRole('button', { name: 'Удалить тип Знакомство' }));
  let dialog = within(await screen.findByRole('dialog', { name: 'Удалить тип встречи?' }));
  expect(dialog.getByText(/Существующие бронирования останутся в силе/)).toBeDefined();
  expect(requests.filter((request) => request.method === 'DELETE')).toHaveLength(0);
  fireEvent.click(dialog.getByRole('button', { name: 'Не удалять' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('heading', { name: 'Знакомство' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Удалить тип Знакомство' }));
  dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Удалить' }));
  fireEvent.click(await dialog.findByRole('button', { name: 'Удаляем…' }));
  await waitFor(() => expect(respond).toBeDefined());
  expect(requests.filter((request) => request.method === 'DELETE')).toHaveLength(1);
  expect(requests.at(-1)?.url).toBe('http://localhost:3000/api/meeting-types/1');
  expect(dialog.getByRole('button', { name: 'Удаляем…' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('heading', { name: 'Знакомство' })).toBeDefined();
  respond(
    Response.json(
      { code: 'STORAGE_BUSY', message: 'Хранилище занято. Повторите запрос' },
      { status: 503 },
    ),
  );
  await dialog.findByRole('alert');
  expect(screen.getByRole('heading', { name: 'Знакомство' })).toBeDefined();
  fireEvent.click(dialog.getByRole('button', { name: 'Удалить' }));
  await waitFor(() =>
    expect(requests.filter((request) => request.method === 'DELETE')).toHaveLength(2),
  );
  respond(new Response(null, { status: 204 }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByRole('heading', { name: 'Знакомство' })).toBeNull();
  await screen.findByText('Типов встреч пока нет');
});

test('lost deletion response keeps the type visible and retry uses the same internal id', async () => {
  const deletedUrls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      if (request.method !== 'DELETE') return Response.json({ items: [bookingType] });
      deletedUrls.push(request.url);
      if (deletedUrls.length === 1) throw new TypeError('Connection reset');
      return new Response(null, { status: 204 });
    }),
  );
  renderApp('/owner/types');
  fireEvent.click(await screen.findByRole('button', { name: 'Удалить тип Знакомство' }));
  const dialog = within(await screen.findByRole('dialog'));
  fireEvent.click(dialog.getByRole('button', { name: 'Удалить' }));
  await dialog.findByText(
    'Не удалось подтвердить удаление. Проверьте соединение и повторите запрос',
  );
  expect(screen.getByRole('heading', { name: 'Знакомство' })).toBeDefined();
  fireEvent.click(dialog.getByRole('button', { name: 'Удалить' }));
  await screen.findByText('Типов встреч пока нет');
  expect(deletedUrls).toEqual([
    'http://localhost:3000/api/meeting-types/1',
    'http://localhost:3000/api/meeting-types/1',
  ]);
});

test('booking step preserves the draft across calendar navigation, shows field errors and blocks duplicate sends', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) =>
      Response.json(request.url.endsWith('/availability') ? bookingAvailability : bookingType),
    ),
  );
  renderApp('/book/intro');
  fireEvent.click(await screen.findByRole('button', { name: /2026.*2026/ }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getAllByRole('textbox')).toHaveLength(3);
  fireEvent.change(screen.getByLabelText('Имя'), { target: { value: ' Гость ' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'wrong' } });
  fireEvent.change(screen.getByLabelText('Заметка'), { target: { value: ' Заметка ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Назад к календарю' }));
  fireEvent.click(await screen.findByRole('button', { name: /2026.*2026/ }));
  expect((screen.getByLabelText('Имя') as HTMLInputElement).value).toBe(' Гость ');
  let respond!: (response: Response) => void;
  const posts: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      posts.push(await request.json());
      return new Promise<Response>((resolve) => {
        respond = resolve;
      });
    }),
  );
  const form = screen.getByRole('button', { name: 'Подтвердить запись' }).closest('form')!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(screen.getByRole('button', { name: 'Подтверждаем…' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('button', { name: 'Назад к календарю' }).hasAttribute('disabled')).toBe(
    true,
  );
  expect(posts[0]).toMatchObject({
    meetingTypeId: 1,
    startsAt: '2026-12-28T06:00:00.000Z',
    guestName: ' Гость ',
    requestId: expect.stringMatching(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    ),
  });
  respond(
    Response.json(
      {
        code: 'VALIDATION_ERROR',
        message: 'Проверьте поля формы',
        fieldErrors: [{ field: 'guestEmail', message: 'Введите корректный email' }],
      },
      { status: 400 },
    ),
  );
  await screen.findByText('Введите корректный email');
  expect(screen.getByLabelText('Email').getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByLabelText('Email').getAttribute('aria-describedby')).toBe('guestEmail-error');
  expect((screen.getByLabelText('Заметка') as HTMLTextAreaElement).value).toBe(' Заметка ');
});

test('previously opened form cannot confirm a deleted type or silently choose another type', async () => {
  let deleted = false;
  const posts: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      if (request.method === 'POST') {
        posts.push(await request.json());
        deleted = true;
        return Response.json(
          { code: 'MEETING_TYPE_UNAVAILABLE', message: 'Тип встречи недоступен для новой записи' },
          { status: 409 },
        );
      }
      if (request.url.endsWith('/availability'))
        return deleted
          ? Response.json(
              { code: 'MEETING_TYPE_UNAVAILABLE', message: 'Тип встречи недоступен' },
              { status: 404 },
            )
          : Response.json(bookingAvailability);
      return Response.json(bookingType);
    }),
  );
  const history = renderApp('/book/intro');
  fireEvent.click(await screen.findByRole('button', { name: /2026.*2026/ }));
  fireEvent.change(screen.getByLabelText('Имя'), { target: { value: 'Гость' } });
  fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }));
  await screen.findByText('Тип встречи недоступен для новой записи');
  await screen.findByText('Тип встречи недоступен');
  expect(screen.queryByRole('button', { name: 'Подтвердить запись' })).toBeNull();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ meetingTypeId: 1 });
  expect(history.location.pathname).toBe('/book/intro');
});

for (const [code, message] of [
  ['SLOT_IN_PAST', 'Начало встречи уже прошло. Выберите другое время'],
  ['SLOT_OUTSIDE_WINDOW', 'Время вне актуального окна записи. Выберите другой слот'],
]) {
  test(`${code}: fresh calendar does not automatically enter a replacement slot`, async () => {
    let loads = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        if (request.method === 'POST') return Response.json({ code, message }, { status: 400 });
        if (request.url.endsWith('/availability')) {
          loads++;
          return Response.json(bookingAvailability);
        }
        return Response.json(bookingType);
      }),
    );
    renderApp('/book/intro');
    fireEvent.click(await screen.findByRole('button', { name: /2026.*2026/ }));
    fireEvent.change(screen.getByLabelText('Имя'), { target: { value: 'Гость' } });
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }));
    await screen.findByText(message!);
    await screen.findByRole('heading', { name: 'Свободное время' });
    expect(loads).toBe(2);
    expect(screen.queryByLabelText('Имя')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Подтверждение записи' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /2026.*2026/ }));
    expect((screen.getByLabelText('Имя') as HTMLInputElement).value).toBe('Гость');
  });
}

test('permanent booking page handles loading, retry and cancelled records without fictional actions', async () => {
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
  renderApp('/bookings/1');
  await screen.findByText('Загружаем бронирование…');
  await waitFor(() => expect(respond).toBeDefined());
  respond(Response.json({ code: 'STORAGE_BUSY', message: 'Хранилище занято' }, { status: 503 }));
  await screen.findByText('Не удалось загрузить бронирование');
  const booking = {
    id: 1,
    meetingTypeId: 1,
    meetingTypeCode: 'intro',
    meetingTypeName: 'Знакомство',
    durationMinutes: 30,
    meetingTypeDeleted: true,
    startsAt: '2026-12-28T06:00:00.000Z',
    endsAt: '2026-12-28T06:30:00.000Z',
    guestName: 'Гость',
    guestEmail: 'Guest@example.test',
    note: null,
    status: 'cancelled',
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ serverNow: '2027-01-01T10:00:00.000Z', booking })),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await screen.findByRole('heading', { name: 'Встреча отменена' });
  expect(screen.getByRole('link', { name: /\/bookings\/1/ }).getAttribute('href')).toBe(
    '/bookings/1',
  );
  expect(screen.queryByRole('button', { name: /Отмен/ })).toBeNull();
  expect(screen.queryByText(/остаётся в силе/)).toBeNull();
});

for (const [serverNow, title, warning] of [
  ['2026-12-28T06:00:00.000Z', 'Запись подтверждена', true],
  ['2026-12-28T06:30:00.000Z', 'Время встречи прошло', false],
] as const) {
  test(`permanent page: ${title}, including a deleted type`, async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          serverNow,
          booking: {
            id: 1,
            meetingTypeId: 1,
            meetingTypeCode: 'intro',
            meetingTypeName: 'Знакомство',
            durationMinutes: 30,
            meetingTypeDeleted: true,
            startsAt: '2026-12-28T06:00:00.000Z',
            endsAt: '2026-12-28T06:30:00.000Z',
            guestName: 'Гость',
            guestEmail: 'Guest@example.test',
            note: '<b>Обычный текст</b>',
            status: 'confirmed',
          },
        }),
      ),
    );
    renderApp('/bookings/1');
    await screen.findByRole('heading', { name: title });
    expect(Boolean(screen.queryByText(/остаётся в силе/))).toBe(warning);
    expect(screen.getByText('<b>Обычный текст</b>').querySelector('b')).toBeNull();
    expect(Boolean(screen.queryByRole('button', { name: /Отмен/ }))).toBe(warning);
  });
}
