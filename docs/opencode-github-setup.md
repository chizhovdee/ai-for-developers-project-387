# Настройка OpenCode в GitHub Actions

Инструкция для репозитория `chizhovdee/ai-for-developers-project-387`.
Содержит порядок первоначальной настройки и замены секретов.
Значения ключей и токенов не сохраняйте в Git, документации и переписке.

Задача настройки: [#2](https://github.com/chizhovdee/ai-for-developers-project-387/issues/2).

## Состояние настройки

На 14 декабря 2026 года, после диагностического запуска и проверки записи:

- [x] Владелец сообщил о выпуске GitHub PAT и добавлении `AGENT_GITHUB_TOKEN`.
      Наличие секрета подтверждено через список имён GitHub Secrets.
      Checkout, push ветки и создание PR на раннере успешны.
- [x] Владелец сообщил о добавлении `OPENCODE_API_KEY`.
      Наличие секрета подтверждено через список имён GitHub Secrets.
      Реальный вызов модели подтверждён первым диагностическим запуском.
- [x] Проверен доступ к выбранной модели на раннере.
- [x] Подготовлен workflow в рабочей ветке.
- [x] Согласованы исключения линтера и пройдены локальные проверки.
- [x] Workflow слит в основную ветку: PR #3, коммит
      `229b995eadcbc4cca41c4ca6629b46cbeef37ec9`.
- [x] Проверен ответ на команду в issue и запуск в Actions: первый
      диагностический запуск завершился успешно за 2 минуты 25 секунд.
- [x] Проверены доступ к скиллам, настройки трекера и команды проверок.
- [x] Проверены push ветки и создание PR через `AGENT_GITHUB_TOKEN`:
      агент создал PR #5, CI на нём запустился автоматически.

## Выбранная схема

- OpenCode V2 запускается обычной CLI-командой в GitHub Actions.
  GitHub App не требуется.
- Модель: `opencode-go/deepseek-v4.1-flash`, reasoning-вариант `max`.
  Полный селектор для запуска: `opencode-go/deepseek-v4.1-flash#max`.
  Модель и вариант подтверждены текущим каталогом OpenCode.
- Команды вызова: `/oc` и `/opencode` в новых комментариях issue или PR.
- `GITHUB_TOKEN` выдаётся автоматически на запуск. Через него агент публикует
  комментарии и issues; вручную создавать этот секрет не нужно.
- `AGENT_GITHUB_TOKEN` используется для push веток и создания PR, чтобы на них
  запускались проверки.
- `OPENCODE_API_KEY` предоставляет доступ к модели через OpenCode Console.
- Согласовано с владельцем: вызывать агента может только `chizhovdee`,
  job ограничен 30 минутами. CLI получает 25 минут, если комментарий
  начинается с `/oc /implement-spec` или `/opencode /implement-spec`, и
  10 минут в остальных случаях. Запуски одного issue/PR последовательные.
  MCP Render и Playwright на раннере отключены.

## 1. Выпустить GitHub PAT

Откройте [создание fine-grained PAT](https://github.com/settings/personal-access-tokens/new).

| Поле                                  | Значение                                                 |
| ------------------------------------- | -------------------------------------------------------- |
| Token name                            | `opencode-project-387`                                   |
| Expiration                            | Короткий срок под длительность проекта, например 30 дней |
| Resource owner                        | `chizhovdee`                                             |
| Repository access                     | Only select repositories                                 |
| Repository                            | `ai-for-developers-project-387`                          |
| Repository permissions: Contents      | Read and write                                           |
| Repository permissions: Pull requests | Read and write                                           |

Другие права не добавляйте, особенно Actions и Workflows.
Автоматический доступ Metadata оставьте без изменений.
Срок окончания сохраните в личном календаре; фактический срок текущего токена
в этой инструкции не зафиксирован.

После выпуска GitHub показывает значение токена один раз.
Сразу откройте [секреты Actions репозитория](https://github.com/chizhovdee/ai-for-developers-project-387/settings/secrets/actions):

1. Нажмите **New repository secret**.
2. В поле **Name** укажите `AGENT_GITHUB_TOKEN`.
3. В поле **Secret** вставьте токен.
4. Сохраните секрет.

## 2. Добавить ключ модели

1. Откройте [OpenCode Console](https://opencode.ai/console).
2. Выберите workspace с доступом к OpenCode Go.
3. Выпустите API-ключ в этом workspace:
   - **Key name:** `github-actions-project-387`.
   - **Expiration:** 30 дней, если срок подходит для проекта
     (при необходимости используйте Custom).
   - **Permissions:** Models only. Этого достаточно для списка и вызова
     моделей; Read only не разрешает вызовы, Full access не требуется.
   - **Workspace:** тот, где у владельца есть доступ к Go. Не выбирайте
     Personal или Hexlet Students только по названию: проверьте доступ.

   Наличие локального входа в OpenCode
   само по себе не передаёт авторизацию раннеру GitHub Actions.

4. В секретах Actions создайте `OPENCODE_API_KEY` со значением этого ключа.
5. Проверьте доступ к DeepSeek V4.1 Flash. По текущей документации OpenCode
   модель требует разрешения **Global** в **Settings → Privacy → Regions**
   соответствующего workspace. Если его нет, изменение этой настройки
   требует отдельного решения владельца: запросы могут обрабатываться вне
   Европы и США.

Ключ должен относиться к workspace с подходящим доступом к Go.
Ключ из учебного workspace не следует считать подходящим без проверки.
Первый реальный вызов выбранной модели подтверждён диагностическим
запуском после слияния PR #3 (см. раздел 4).

## 3. Подготовить файлы и проверки

Файлы подготовлены в PR #3 и слиты в `main` коммитом
`229b995eadcbc4cca41c4ca6629b46cbeef37ec9`. Контрольный список:

1. Добавьте `.github/workflows/opencode.yml` с установкой Node 24
   и закреплённой версии OpenCode CLI. В материалах шага используется
   `@opencode/cli@2.5.1`; совместимость модели и варианта проверьте именно
   с выбранной версией. Context7 предоставил текущие документы, а не
   отдельную документацию для 2.5.1.
2. Закрепите actions полными проверенными SHA с версиями в комментариях.
3. Разрешите новые комментарии (`types: [created]`) с командами `/oc`
   и `/opencode` только доверенным пользователям; исключите ботов.
4. Не передавайте секреты недоверенному коду PR из fork.
5. Выдайте job права `contents: read`, `issues: write`, `pull-requests: write`.
   Для checkout и push используйте PAT, для комментариев — автоматический
   токен через `GH_TOKEN`, для создания PR — PAT.
6. Установите тайм-аут задания и запуска CLI, ограничьте параллельность
   по номеру issue или PR.
7. Передавайте содержимое комментария через переменную окружения,
   а не подставляйте выражение GitHub напрямую в shell-код.
8. Обеспечьте скиллы из `skills-lock.json`, включая `to-spec`, `to-tickets`
   и `implement-spec`. Текущая задача `skills:install` пропускает установку
   при `CI=true`, поэтому одного `mise run setup` недостаточно.
9. Запретите интерактивные вопросы и файловый доступ за пределы репозитория,
   сохранив доступ к установленным скиллам. Это не изоляция shell-команд.
10. Настройте конфигурацию CI без локального Render-секрета:
    текущий `opencode.json` ссылается на `~/.secrets/render-api-key`.
    Render-доступ для этой интеграции не требуется.
11. Добавьте новый workflow к проверке `jactionlint`, уже закреплённого
    в `mise.toml`. Исключения безопасности согласуйте до применения.
    Не меняйте `.github/workflows/hexlet-check.yml` и
    `.github/workflows/README.md`.
12. Обновите README и при необходимости инструкции проекта.
    Запустите `mise run check` и доставьте изменения через PR в `main`.

### Разрешение для Release Please

Для создания релизного PR автоматическим `GITHUB_TOKEN` в
[Settings → Actions → General](https://github.com/chizhovdee/ai-for-developers-project-387/settings/actions)
в разделе **Workflow permissions** включите **Allow GitHub Actions to create
and approve pull requests** и сохраните. Права по умолчанию оставьте
read-only: необходимые дополнительные права задаются конкретной release job.
Это отдельная настройка Release Please, не расширение PAT GitHub-агента.

14 декабря 2026 года Release Please упал с сообщением
`GitHub Actions is not permitted to create or approve pull requests`.
API подтвердил `can_approve_pull_request_reviews: false`.
Владелец включил настройку; повторная проверка API показала `true`,
а `default_workflow_permissions` остался `read`.
После перезапуска упавших заданий
[run 49306814917](https://github.com/chizhovdee/ai-for-developers-project-387/actions/runs/49306814917)
успешен: создан [релизный PR #4](https://github.com/chizhovdee/ai-for-developers-project-387/pull/4)
и отправлен dispatch его проверок. Этот перезапуск не сливал релизный PR.

### Согласованные исключения линтера

Локальная проверка jactionlint `2.7.1` выявила две ошибки:

- `dangerous-triggers` на `issue_comment` в
  `.github/workflows/opencode.yml`: событие доступно комментаторам, а job
  использует write-токен и секреты. Защита в файле — точный логин
  `chizhovdee`, исключение ботов, проверка команды и отказ от PR из fork
  до checkout и установки инструментов. Остаточный риск: допущенный агент
  исполняет shell-команды с секретами, а не работает в защитной песочнице.
- `adhoc-packages` на установке `@opencode/cli@2.5.1` в том же файле:
  версия CLI закреплена, но его транзитивные зависимости разрешаются
  заново без lockfile. CLI устанавливается отдельно как инструмент
  раннера по образцу учебного шага, не как зависимость приложения.

Владелец согласовал 14 декабря 2026 года точечные inline-исключения
только для триггера и команды установки CLI. Они применены в workflow
с причинами и датой пересмотра 1 июня 2027 года.
На временной копии проверено: исходный файл даёт код 0,
неверное свойство `github.nonexistent_context` — код 1 с правилом
`undefined-property`, восстановленный файл — снова код 0.

### Локальные результаты

- `mise run check`: успешно; 88 тестов Vitest и 9 browser-тестов.
- SHA actions сверены с тегами `checkout` v7.0.1, `setup-node` v7.2.0
  и `mise-action` v5.5.0.
- CLI `2.5.1`: справка подтверждает синтаксис `provider/model#variant`
  и флаги `--standalone`, `--auto`, `--archived`.
- На чистом временном каталоге с `CI=true` восстановлены все 27 скиллов
  из существующего lockfile без его изменения, включая три обязательных.
- Shell-фильтр проверен с подменённым `gh`: команды и PR из своего
  репозитория проходят, обычный текст, URL, `/occasional`, fork
  и удалённый источник PR не проходят. Ошибка GitHub API останавливает шаг.
  Подстановка shell-команды в тексте комментария не исполняется.
- JSON конфигурации CI корректен, оба MCP отключены, вопросы запрещены
  в том числе у агента build. Локальные MCP-настройки сохраняются.

Проверка раннера проведена отдельно после слияния PR #3:
первый запуск подтвердил авторизацию модели и ответ в issue,
второй — push ветки и создание PR. Ссылки приведены в разделе 4.

## 4. Проверить работу

После слияния workflow:

1. Создайте тестовый issue в текущем репозитории.
2. Опубликуйте новый комментарий `/oc explain this issue`.
3. Найдите запуск на [вкладке Actions](https://github.com/chizhovdee/ai-for-developers-project-387/actions)
   и ответ в issue.
4. Попросите агента прочитать `AGENTS.md` и `docs/agents/`, назвать текущий
   трекер, доступные скиллы и команду общей проверки (`mise run check`).
5. Отдельно проверьте работу с веткой и PR: ответ в issue ещё не доказывает
   работоспособность PAT для push и создания PR.
6. Запишите ссылки на успешный запуск и ответ в этот документ.

### Первый диагностический запуск

Вызов опубликован [новым комментарием в issue #2](https://github.com/chizhovdee/ai-for-developers-project-387/issues/2#issuecomment-7701941475).

Первый запуск после слияния PR #3 завершился успешно 14 декабря 2026 года
за 2 минуты 25 секунд:
[запуск 49306884651](https://github.com/chizhovdee/ai-for-developers-project-387/actions/runs/49306884651).

[Ответ в issue #2](https://github.com/chizhovdee/ai-for-developers-project-387/issues/2#issuecomment-7702025824)
подтвердил вызов модели, правильный трекер, команду `mise run check`
и наличие 27 скиллов, включая `to-spec`, `to-tickets` и `implement-spec`.
Workflow задаёт селектор `opencode-go/deepseek-v4.1-flash#max`, но сам агент
не смог независимо подтвердить reasoning-вариант из контекста сессии:
`#max` подтверждается только конфигурацией workflow, а не самопроверкой.

Push ветки и создание PR через `AGENT_GITHUB_TOKEN` этим диагностическим
запуском не проверялись: он был только читающим.

### Проверка push и создания PR

[Запуск 49308145725](https://github.com/chizhovdee/ai-for-developers-project-387/actions/runs/49308145725)
успешно завершился за 4 минуты 45 секунд. Агент изменил только эту инструкцию,
отправил ветку `docs/opencode-first-run` через checkout credentials
и создал [PR #5](https://github.com/chizhovdee/ai-for-developers-project-387/pull/5)
через `GH_TOKEN="$AGENT_GITHUB_TOKEN" gh pr create`.
На PR автоматически стартовали Quality и hexlet-check.

Фактический результат и проверки агент опубликовал в
[ответе к issue #2](https://github.com/chizhovdee/ai-for-developers-project-387/issues/2#issuecomment-7702332714).
Его коммит `c49d39f0ad6c4c2cd526d2807bc6b34fef9e55b6` подписан
`opencode-agent`; авторизация push и PR выполнена от имени владельца PAT.
В том запуске агент сам не сливал PR и не закрывал issue.

## Перевыпуск GitHub PAT

При плановой замене:

1. Выпустите новый PAT по шагу 1 с теми же минимальными правами.
2. В секретах Actions обновите значение существующего `AGENT_GITHUB_TOKEN`.
3. Проверьте новый запуск с push ветки и созданием PR.
4. После успешной проверки отзовите старый PAT в настройках GitHub.
5. Обновите личное напоминание об окончании срока.

При подозрении на утечку сначала отзовите старый токен и остановите
подозрительные запуски, затем настройте новый. Не ждите проверки замены.

## Перевыпуск ключа модели

1. Выпустите новый ключ в нужном workspace OpenCode Console.
2. Обновите существующий секрет `OPENCODE_API_KEY`.
3. Проверьте новый запуск с ответом модели.
4. При плановой замене после проверки отзовите старый ключ.
   При утечке отзовите его немедленно.

Сообщение `Reconnect OpenCode Console to continue` в материалах шага
указано как повод перевыпустить ключ; также проверьте workspace
и доступ выбранного ключа.

## Остановка

- **Cancel workflow** останавливает текущий прогон.
- **Disable workflow** запрещает будущие запуски этого workflow.
- При компрометации отзовите соответствующий PAT или ключ у его издателя.
- Отмена задания не гарантирует отмену уже отправленного запроса к модели.

## Источники

- [Шаг проекта](https://ru.hexlet.io/projects/387/members/55312?step=2).
- [Урок настройки](https://ru.hexlet.io/courses/ai-assisted-development-github-workflow/lessons/setup/theory_unit).
- [Пример workflow Хекслета](https://github.com/hexlet-components/opencode-github-workflows).
- [OpenCode CLI в CI](https://opencode.ai/docs/cli/commands/#ci).
- [Модели и варианты OpenCode](https://opencode.ai/docs/models/).
- [OpenCode Go: ключи, доступ и privacy](https://opencode.ai/docs/console/go/).
- [API-ключи Console и их права](https://opencode.ai/docs/console/api/).

Интерфейсы и доступность моделей меняются. При повторной настройке сверяйте
эти ссылки, текущий каталог моделей и фактические версии в workflow.
