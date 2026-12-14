# Issue tracker: GitHub

Задачи и спецификации хранятся в GitHub Issues репозитория
`chizhovdee/ai-for-developers-project-387`. Используйте CLI `gh`.

Исторические материалы первого проекта находятся в
[`chizhovdee/ai-for-developers-project-386`](https://github.com/chizhovdee/ai-for-developers-project-386):
[исходная спецификация #11](https://github.com/chizhovdee/ai-for-developers-project-386/issues/11)
и [принятые решения](https://github.com/chizhovdee/ai-for-developers-project-386/blob/main/docs/decisions.md).
Новые задачи создавайте в текущем репозитории.

## Операции

- Создать задачу: `gh issue create --title "..." --body "..."`.
- Прочитать: `gh issue view <number> --json number,title,body,labels,comments`.
- Список открытых задач: `gh issue list --state open`.
- Прокомментировать: `gh issue comment <number> --body "..."`.
- Добавить или снять метку: `gh issue edit <number> --add-label "..."`
  или `--remove-label "..."`.
- Закрыть: сначала опубликовать объяснение комментарием, затем
  `gh issue close <number>`.

Перед первым созданием задачи в сессии проверяйте целевой репозиторий:
`gh repo view --json nameWithOwner`. Публикуйте только в репозитории пользователя.

Если skill просит опубликовать материал в трекере — создайте GitHub issue.
Если просит прочитать ticket — прочитайте соответствующий issue.

## Связи задач

Используйте нативные подзадачи и зависимости GitHub, если они доступны.
Иначе указывайте `Part of #<parent>` и `Blocked by: #<number>` в начале
описания. Задача разблокирована, когда закрыты все блокирующие задачи.

## Pull requests as a triage surface

**PRs as a request surface: no.**

Внешние PR не включаются в очередь triage как запросы на функциональность.
Чтобы изменить это правило, установите флаг выше в `yes`.
