# Модераторы

Роль, которую администратор выдаёт в `/admin/users`. Модератор получает урезанную админ-панель («Модерация») и разбирает очереди: туры, отзывы и жалобы на них, работы, комментарии и жалобы конкурсов, блокировки обычных пользователей. Всё остальное — только администратору. Права проверяет база: интерфейс лишь прячет то, что база всё равно не пропустит.

| Что          | Где                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| Миграция     | `supabase/migrations/20261102160000_cc_moderators.sql` (защищённая cc-миграция, не менять)               |
| SQL-тесты    | `supabase/tests/cc_moderators_test.sql` (111 проверок)                                                   |
| Кто есть кто | `src/lib/staff.ts` — `isStaff`, `isAdminProfile`, список разделов админки с уровнем доступа              |
| Охрана       | `RequireRole need="moderator"` (`src/components/auth/RequireRole.tsx`), раскладка `src/routes/admin.tsx` |
| Пользователи | `src/routes/admin.users.tsx` — «Сделать модератором», бейдж, фильтр, блокировка с причиной               |
| Очереди      | `moderator_queue_counts()`, `useModeratorQueue` / `useStaffQueue` в `src/lib/admin.ts`                   |
| E2E          | `e2e/moderators.spec.ts`                                                                                 |

![Обзор модератора](images/moderator-overview-1280.png)

## Что может модератор

«Да» — модератор может (администратор может всегда). Всё, чего нет в таблице, остаётся администратору.

| Область      | Функция / данные                                                                                                                                     | Модератор  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Туры         | `admin_list_tours`, карточка тура в `/admin/moderation/<id>` и `/admin/tours/<id>` (таблицы туров, организатора, переводов, `get_tour_page`)         | да, чтение |
|              | `admin_publish_tour`, `admin_reject_tour` (причина обязательна), `admin_mark_tour_reviewed`, `admin_set_tour_hidden` (скрыть и показать)             | да         |
|              | `admin_delete_tour`                                                                                                                                  | нет        |
| Отзывы       | `admin_list_reviews`, `admin_list_review_reports`, `admin_set_review_hidden`, `admin_dismiss_report`                                                 | да         |
| Конкурсы     | `admin_list_contests`, `admin_contest_entries`, `admin_contest_comments` и чтение таблиц конкурсов                                                   | да, чтение |
|              | `admin_moderate_entry`: approve, reject, disqualify, restore                                                                                         | да         |
|              | `admin_moderate_entry`: pin / unpin (кураторство)                                                                                                    | нет        |
|              | `admin_moderate_comment` (все действия), `admin_resolve_report`, `admin_ban_from_contests`, `delete_contest_comment` чужого комментария              | да         |
|              | настройки конкурса, статус, жюри, места, итоги, голоса, экспорт, подозрительные, пересчёт                                                            | нет        |
| Выделение    | `/admin/featured`: `staff_featured`, `staff_set_category_gold`, `staff_set_tour_top_pick`; кнопка «Топ-выбор» на странице тура (docs/top-picks.md)   | да         |
| Направления  | `/admin/world`: подборки на главной, активности, города, свои города и активности операторов (`staff_world` и др., docs/world-tours.md)              | да         |
| Пользователи | `admin_list_users`                                                                                                                                   | да, чтение |
|              | `admin_set_user_status` — только аккаунты, которые не администраторы и не модераторы, не себя, **всегда с причиной** (и блокировка, и разблокировка) | да         |
|              | `admin_set_admin`, `admin_set_moderator`                                                                                                             | нет        |
| Прочее       | заявки, справочники, главная, hero, партнёры, «О нас», видеоуроки, eSIM, Telegram-бот, журнал, фото категорий, медиа сайта                           | нет        |

Заблокированный модератор — не модератор (`is_moderator()` требует активный аккаунт). Снятие роли действует сразу: следующий запрос уже отвечает `moderator_only`.

## Как выдать роль

`/admin/users` → меню строки → «Сделать модератором» → подтверждение с описанием прав. У администраторов этого пункта нет: у них и так всё есть. Снять — «Снять модератора». Оба действия пишутся в журнал (`user.moderator`, поле `is_moderator`).

![Действие в списке пользователей](images/admin-users-moderator-action.png)

После выдачи роли человек видит ссылку «Модерация» в меню аккаунта (в шапке и в мобильном меню) и панель с разделами Обзор, Модерация, Пользователи, Туры, Отзывы, Конкурсы. Админские разделы по прямой ссылке (`/admin/bookings`, `/admin/log`, настройки конкурса…) отправляют его в `/admin/moderation` с подсказкой — без мигания страницы.

## База

**`profiles.is_moderator`** — `boolean not null default false`, частичный индекс `profiles_is_moderator_idx`. Клиент читает поле вместе с профилем, но изменить не может: право `update` у `authenticated` есть только на `name`, `avatar_url`, `phone` и `preferred_language` (как и с `is_admin`). `profiles.role` — наследие, в проверках не участвует.

**Помощники** (гостям недоступны):

- `is_moderator() → boolean` — активный аккаунт с `is_moderator` **или** `is_admin`.
- `assert_moderator() → uuid` — uid вызывающего или `moderator_only: Только для модератора или администратора` (errcode `42501`, hint `forbidden`). Снаружи не вызывается.
- `admin_set_moderator(user_id, value)` — только администратор (`assert_admin()`), как `admin_set_admin`: `admin_value_required`, `user_not_found`, без изменений — ничего не пишет; в журнал — `user.moderator` `{is_moderator: было} → {is_moderator: стало}`.
- `moderator_queue_counts()` — `pending_tours`, `edited_tours`, `reports_new`, `contest_entries_pending`, `contest_comments_pending`, `contest_reports_new`. Те же определения, что в `admin_overview_stats()` и `admin_list_contests()`: цифры у модератора и администратора совпадают.

**Пересозданные функции.** Каждая взята из своего последнего определения и изменена только в проверке прав (`assert_admin()` → `assert_moderator()`), права исполнения те же:

| Функция                                                                                                                                             | Откуда взято тело                                      | Что ещё изменено                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin_list_tours`                                                                                                                                  | `supabase/migrations/20260929131814_….sql`             | —                                                                                                                                                                       |
| `admin_publish_tour`, `admin_reject_tour`, `admin_set_tour_hidden`, `admin_set_review_hidden`, `admin_dismiss_report`, `admin_set_user_status`      | `drizzle/migrations/0004_cc_i18n_error_codes.sql`      | `admin_set_user_status`: не администратор получает `moderator_target_forbidden` для админов и модераторов и `admin_reason_required` без причины                         |
| `admin_mark_tour_reviewed`, `get_tour_page`                                                                                                         | `drizzle/migrations/0001_cc_i18n.sql`                  | `get_tour_page`: предпросмотр неопубликованного тура по `is_moderator()`                                                                                                |
| `admin_list_users`                                                                                                                                  | `supabase/migrations/20260929215259_….sql`             | новая колонка `is_moderator`, фильтр `_role = 'moderator'`; `role` по-прежнему `admin` / `organizer` / `tourist`. Тип результата изменился — `drop function` + `create` |
| `admin_list_reviews`                                                                                                                                | `supabase/migrations/20260929200205_….sql`             | —                                                                                                                                                                       |
| `admin_list_review_reports`, `admin_audit_admins`                                                                                                   | `supabase/migrations/20260929195723_….sql`             | `admin_audit_admins` (только админ): все, у кого есть записи в журнале, плюс нынешние админы и модераторы, с флагами `is_admin`, `is_moderator`; через `drop function`  |
| `admin_moderate_entry`, `admin_moderate_comment`, `admin_resolve_report`, `admin_ban_from_contests`, `get_entry_comments`, `delete_contest_comment` | `drizzle/migrations/0007_cc_contests.sql`              | `admin_moderate_entry`: для `pin` / `unpin` дополнительно `assert_admin()`; `get_entry_comments` и `delete_contest_comment`: `is_admin()` → `is_moderator()`            |
| `admin_list_contests`, `admin_contest_entries`, `admin_contest_comments`                                                                            | `drizzle/migrations/0008_cc_contests_admin_emails.sql` | —                                                                                                                                                                       |

`is_admin()`, `assert_admin()` и `contest_is_admin()` не переопределены.

**Политики RLS** — отдельные, только на `select`, с `(select public.is_moderator())`: `tours moderator read`, `organizers moderator read`, `tour_translations moderator read`, `tour_day_translations moderator read`, `organizer_translations moderator read`, `contests moderator read`, `contest entries moderator read`, `contest comments moderator read`, `contest reports moderator read`. Фото туров, дни и места следуют за политиками `tours`. Политики с записью (`… admin all` у переводов), журнал, письма конкурсов, медиа сайта, hero, партнёры, «О нас» и eSIM не расширены. Файлы туров и работ конкурсов лежат в публичных бакетах и открываются по публичной ссылке — политики `storage.objects` не нужны. `contest_is_admin()` по-прежнему используют политики голосов, событий и файлов конкурсов — модератору они не нужны.

**Ошибки** (`код: русский текст`, английские и кыргызские тексты — в `src/i18n/errors.ts`):

| Код                          | Текст                                                          | Функции                                          | `hint`            |
| ---------------------------- | -------------------------------------------------------------- | ------------------------------------------------ | ----------------- |
| `moderator_only`             | Только для модератора или администратора                       | `assert_moderator` и все функции из таблицы прав | `forbidden`       |
| `moderator_target_forbidden` | Модератор не может менять статус администратора или модератора | `admin_set_user_status`                          | `forbidden`       |
| `admin_reason_required`      | Укажите причину (существующий код)                             | `admin_set_user_status` для модератора           | `reason_required` |

Функции, оставшиеся за администратором, отвечают модератору прежним `admin_only`.

## Интерфейс

- **Профиль.** `Profile.is_moderator`; до применения миграции колонки нет — `fetchProfile` получает `42703`, перечитывает профиль без неё и считает человека не модератором. Вход не ломается, интерфейс модератора просто не появляется.
- **Разделы и уровни** — один список `ADMIN_SECTIONS` в `src/lib/staff.ts`; страницы настроек конкурса (`/admin/contests/new`, `…/edit`) — админские внутри раздела модератора. По нему строятся навигация, охрана раскладки (`canOpen`) и ссылка в шапке.
- **Бейджи.** Администратор — `admin_overview_stats`, `admin_list_contests`, `admin_esim_waiting`; модератор — `moderator_queue_counts` и `admin_list_contests`. Админские RPC модератор не вызывает (в консоли нет ошибок); `useStaffQueue` отдаёт счётчики модерации и отзывов тому и другому.
- **Обзор модератора** — карточки очередей со ссылками на разделы, без заявок, итогов по пользователям и Telegram-бота.
- **Пользователи.** Администратор: бейдж «Модератор», фильтр «Модераторы», «Сделать модератором» / «Снять модератора» с подтверждением (без этого пункта у админов). Модератор: без ролей; блокировка только для тех, кто не администратор и не модератор; причина обязательна (и при разблокировке); для организатора диалог предупреждает, что туры пропадут из каталога, пока действует блокировка.
- **Туры** — всё как у администратора, кроме кнопки удаления (в карточке и в списке).
- **Конкурсы** — список без «Создать конкурс»; в конкурсе только вкладки «Модерация» и «Комментарии» (жалобы — там же), без настроек, действий этапа, итогов, голосов и экспорта; закрепление скрыто.
- **Журнал** (только админ) — действие `user.moderator`, поле `is_moderator`, подпись «модератор» рядом с автором действия и в фильтре.

![Блокировка модератором](images/moderator-block-dialog.png)

## Проверка

- `psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/cc_moderators_test.sql` — кто модератор; выдача и снятие роли; туры, отзывы, конкурсы, пользователи в обе стороны; матрица по всем `admin_*` функциям (открытые модератору не отвечают `admin_only`, остальные — ровно `admin_only`); очереди; `admin_audit_admins`; снятие роли и блокировка модератора; каждое действие — в журнале под его id.
- `cc_dual_mode_test.sql` и `cc_contests_admin_emails_test.sql` обновлены: `admin_list_users` и `admin_list_contests` отвечают обычному пользователю `moderator_only`, аудит `admin_*` принимает оба кода.
- `e2e/moderators.spec.ts`: админ выдаёт роль; модератор видит урезанную панель и ссылку «Модерация», без запросов к админским RPC; публикует тур с модерации, скрывает и показывает опубликованный, не видит «Удалить»; скрывает отзыв и комментарий конкурса; блокирует туриста с причиной, не может трогать админа; `/admin/bookings` и настройки конкурса уводят в `/admin/moderation`; телефон 390 px; админ снимает роль, и панель пропадает при следующей загрузке.
