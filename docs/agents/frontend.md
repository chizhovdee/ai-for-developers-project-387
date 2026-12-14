# Frontend: архитектурный референс

Обязательные правила для изменений frontend и его тестов. Общие команды, контракт,
генерация и порядок проверок — в [AGENTS.md](../../AGENTS.md); термины — в
[GLOSSARY.md](../../GLOSSARY.md), поведение сценариев — в спецификации GitHub Issue.
Этот документ фиксирует ответственность и инженерные инварианты, не дублирует spec.

## Роли файлов и зависимости

Пути ниже относительно [`apps/frontend/src/`](../../apps/frontend/src/).

| Место                                                                                        | Ответственность                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`App.tsx`](../../apps/frontend/src/App.tsx), [`main.tsx`](../../apps/frontend/src/main.tsx) | Shell, route tree и композиция providers/router. Production QueryClient создаётся стабильно вне render.                                                                                                                                                                                                                 |
| [`pages/`](../../apps/frontend/src/pages/)                                                   | Композиция экрана: layout, навигация, подключение сценариев и повторно используемых частей, локальное состояние такой композиции (например, видимость modal/focus). Допустим общий read hook и обычные loading/error/empty/list состояния; интерпретация предметных HTTP-кодов и протокол операции принадлежат feature. |
| [`features/`](../../apps/frontend/src/features/)                                             | Пользовательские сценарии со своими UI, private hooks/model и жизненным циклом чтений/мутаций: public-booking, owner-types, owner-meetings, view-booking, cancel-booking.                                                                                                                                               |
| [`components/`](../../apps/frontend/src/components/)                                         | Действительно повторно используемые presentation/navigation: `MeetingTypeCard`, `OwnerNavigation` и общие стили, а не все JSX-файлы подряд.                                                                                                                                                                             |
| [`hooks/`](../../apps/frontend/src/hooks/)                                                   | Общая React-логика с независимыми потребителями: сейчас `useMeetingTypes` для двух страниц. Сценарные hooks остаются у feature.                                                                                                                                                                                         |
| [`api/`](../../apps/frontend/src/api/)                                                       | SDK adapter, HTTP evidence/error interpretation, Query options/keys, общие политики cache/reconciliation. Без React UI и импортов страниц/features; hooks, подключающие эти политики к сценарию, живут выше.                                                                                                            |
| [`helpers/`](../../apps/frontend/src/helpers/)                                               | Небольшие расчёты и форматирование времени без React/network. Передавайте timezone явно; `deviceTimeZone` — локальное чтение окружения, а не строго чистая функция.                                                                                                                                                     |
| `shared/` (сейчас отсутствует)                                                               | Только реально общие самостоятельные types/constants, если появятся. Типы контракта уже принадлежат SDK. Пустую папку заранее не создавайте.                                                                                                                                                                            |

Направление: app → pages → features и повторно используемые нижние модули;
features → api/helpers/components/shared hooks по необходимости.
Нижние модули не импортируют pages/features, feature не импортирует page.
Полезный явно повторно используемый сценарный interface допустим:
`CancelBooking` используется и просмотром записи, и снимком владельца; его private
recovery hooks остаются внутри cancel-booking. Это не повод запрещать все
cross-feature зависимости или прятать сценарий в generic components.

Разделяйте по ответственности, а не «один export — один файл». Сохраняйте cohesive
календарь и протокол попытки вместе с их private состоянием; отдельный service/hook,
barrel, generic async wrapper или обёртка над каждым control нужны только при
собственной полезной ответственности. Новые крупные seams согласовываются по AGENTS.md.

## SDK и серверное состояние

- Контрактное API вызывается **только через сгенерированный `@calendar/api-client`**,
  без второго ручного fetch/HTTP-клиента. Экспорты заданы в
  [`packages/api-client/package.json`](../../packages/api-client/package.json):
  корень — SDK/types, `/query` — Hey API generated Query options/keys/mutation
  factories, `/client` — generated client для настройки/interceptors.
  Генератор настраивается в
  [`openapi-ts.config.mjs`](../../packages/api-client/openapi-ts.config.mjs);
  generated-файлы вручную не меняются.
- [`api/queries.ts`](../../apps/frontend/src/api/queries.ts) адаптирует generated
  options к same-origin для обычных чтений и явного recovery. Используйте
  сгенерированные keys с origin и параметрами: публичный code, внутренний type id
  и booking id — разные identities. Не дублируйте operation ids/keys вручную.
- [`api/client.ts`](../../apps/frontend/src/api/client.ts) сохраняет HTTP status
  вместе с телом ошибки (`HttpFailure`): domain-looking body при 5xx не доказывает
  предметный отказ. Feature решает, что отказ означает для сценария; page
  не разбирает статусы/доменные коды. Сырые transport/parse diagnostics не являются
  пользовательским сообщением.
- [`api/query-client.ts`](../../apps/frontend/src/api/query-client.ts) задаёт
  действующую политику: без automatic retries, focus/reconnect refetch и polling;
  чтение при повторном входе, `networkMode: 'always'` без неявного offline replay.
  Мутации также явно без retry; persistence/offline queue не введены.
  Изменение этой политики — изменение поведения, а не косметическая настройка.
- Server data/loading/error принадлежат Query cache; локально храните draft,
  выбранный слот, modal/focus и состояние попытки, а не вторую копию ответа в effect.
  Список владельца — **снимок**: обновление вручную, прежние строки остаются при
  refresh и его ошибке; initial loading/error/empty различаются.
- Авторитетный результат записи/отмены сначала согласуется в
  [`api/booking-cache.ts`](../../apps/frontend/src/api/booking-cache.ts).
  Сначала отменяются устаревшие in-flight reads, затем обновляется постоянная
  запись и удаляется отменённая/закончившаяся строка владельца по **serverNow**.
  Это происходит до fallible refresh: ошибка последующего GET не возвращает строку.
  Recovery-read проходит ту же политику, не пишет cache из modal.
- Занятость общая для всех типов: подтверждение/отмена помечают availability всех
  типов stale без неожиданного фонового обновления снимка владельца.
  [`meeting-type-cache.ts`](../../apps/frontend/src/api/meeting-type-cache.ts)
  обновляет список после создания; удаление применяет только подтверждённое
  удаление, отменяет старое чтение списка и помечает связанные данные stale.
  Не выдавайте stale слоты как доступные controls во время загрузки/ошибки нового
  чтения; после конфликта не выбирайте замену автоматически.

## Протоколы записи и отмены

- [`features/public-booking/confirmation-attempt.ts`](../../apps/frontend/src/features/public-booking/confirmation-attempt.ts)
  владеет frozen payload + UUID и синхронной защитой от двойной отправки.
  Mutation status — не протокол исхода операции.
  При неизвестном результате (network/abort/5xx, в том числе нечитаемое/сломанное
  тело **2xx**) попытка сохраняет **те же данные и requestId**. Поля и возврат
  к календарю заморожены; явный «Повторить прежнюю попытку» отправляет её же.
- Только определённый 4xx-отказ освобождает попытку. Slot/type refusal возвращает
  к свежему календарю с сохранённым draft гостя, без автоматического выбора слота.
  Успех и переход к постоянной записи требуют фактического результата сервера:
  нет optimistic/fake booking success.
- Отмена имеет такой же запрет на вымышленный успех: при неопределённости доступны
  явный повтор отмены либо проверка состояния. Авторитетный cancelled/ended ответ
  сначала обновляет cache, затем закрывает сценарий/разрешает refresh.
  Abort чтения предотвращает stale overwrite, но не означает rollback записи.
- Не добавляйте автоматическую отправку, write AbortSignal, durable queue или обещание
  восстановления попытки после reload. Поздний create-type response не должен
  закрывать уже другую, заново открытую форму: сохраняйте mounted-instance guard.
  При смене route code/id сохраняйте keyed remount соответствующего сценария,
  чтобы чужой draft/attempt не пережил смену объекта.

## UI, маршруты и время

- Используйте существующие Mantine controls, единый provider/theme и styles import
  в `main.tsx`, а не параллельный набор форм/модалок. Сценарные CSS остаются рядом
  с feature; `App.css` — shell/landing, `components/meeting-presentation.css` —
  действительно общая презентация. Не превращайте глобальные стили в свалку.
- Routes задаются TanStack Router в `App.tsx`; внутренние переходы — его
  `Link`/навигация без reload документа. При новом URL обеспечьте direct open/reload
  в production через backend static/deep-link adapter:
  [backend: запуск и production](backend.md#запуск-и-production).
- Календарь показывает серверные слоты и окно, не вычисляет собственную
  доступность. Гостю — локальная timezone с явной подписью и предупреждением
  при fallback на Москву; владельцу — Europe/Moscow. Форматирование — в
  [`helpers/time.ts`](../../apps/frontend/src/helpers/time.ts).
  Статус встречи и окончание определяются serverNow, не часами устройства.
- В карточках типа порядок: название → спокойная неинтерактивная metadata
  длительности → описание → действия. Публичный адрес владельцу представлен
  Router-ссылкой «Открыть страницу записи», а не текстом URL.
- Проверяйте labels, видимый клавиатурный focus, переход focus к результату,
  containment/возврат focus modal, длинные тексты и отсутствие горизонтального
  overflow на desktop и ширине **320 px**.

## Проверки

- `*.test.tsx` лежат рядом с ролью/сценарием, выполняются в jsdom;
  [`App.test.tsx`](../../apps/frontend/src/App.test.tsx) сохраняет cross-route
  acceptance. Общий harness
  [`test/render.tsx`](../../apps/frontend/src/test/render.tsx) создаёт отдельный
  QueryClient для каждого render, но сохраняет cache при навигации внутри router.
  Не разделяйте cache между тестами.
- Проверяйте пользовательский interface через реальные providers/router и SDK
  transport (подмена network response допустима), а не только mocks hooks.
  Содержимое, клиентские переходы и history — здесь; реальные reload/deep links,
  layout и keyboard/modal поведение — в
  [`tests/browser/`](../../tests/browser/) на production-сервере.
- Сохраняйте проверки frozen UUID/payload, duplicate-submit, failed 2xx body,
  cancellation recovery и поздних read/create responses. Задавайте фиксированное
  время и явную timezone для assertions о датах, не полагайтесь на timezone машины:
  полный воспроизводимый запуск — `mise run check` (задачи тестов фиксируют `TZ=UTC`),
  browser-сценарии задают timezone явно, где она существенна.
