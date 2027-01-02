# Конкурсы

Фотоконкурсы Tourricon. Админ создаёт конкурс (например, «Лучшее фото природы Кыргызстана»). Участники с ником в Instagram загружают фото и, по желанию, ссылку на свой пост. Остальные ставят лайки и пишут комментарии. Лайки и содержательные комментарии дают баллы, админ управляет конкурсом и публикует победителей.

Здесь описаны данные (таблицы, функции, правила, расписание, демо-данные), публичные страницы, админка и письма.

| Что         | Где                                                                                                                                                                                                                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Миграции    | `drizzle/migrations/0007_cc_contests.sql` (данные), `0008_cc_contests_admin_emails.sql` (админка и письма), `0009_cc_contests_demo_en.sql` (английская версия завершённого демо-конкурса), `0010_cc_contest_photos_only.sql` (в бакете — только фото) — копии Lovable, функции в них не менять |
| Тесты       | `supabase/tests/cc_contests_test.sql` (138 проверок), `cc_contests_admin_emails_test.sql` (51), e2e: `e2e/contests-*.spec.ts`                                                                                                                                                                  |
| Типы        | `src/types/contests.ts`                                                                                                                                                                                                                                                                        |
| Фото        | `src/lib/contests.ts`: `contestPhotoPath()`, `contestPhotoUrl()`                                                                                                                                                                                                                               |
| Админка     | `src/routes/admin.contests.*`, `src/components/admin/contests/`, `src/lib/contestsAdmin.ts`                                                                                                                                                                                                    |
| Письма      | `supabase/functions/contest-emails/` (Edge Function, Resend), раздел [Письма](#письма)                                                                                                                                                                                                         |
| Коды ошибок | раздел [Коды ошибок](#коды-ошибок), а также `DbErrorCode` и английские тексты в `src/i18n/dbErrors.en.ts`                                                                                                                                                                                      |

**Instagram.** С ноября 2025 года oEmbed Instagram не отдаёт ни превью, ни имя автора и требует проверки приложения в Meta. Поэтому мы ничего не загружаем из Instagram:

- фото участник всегда загружает в Tourricon;
- ссылка на пост хранится как есть и показывается официальным встраиванием Instagram, которое загружается по клику.

## Этапы

| Статус      | Что происходит                                                                         |
| ----------- | -------------------------------------------------------------------------------------- |
| `draft`     | черновик, видит только админ                                                           |
| `announced` | анонс: конкурс виден, приём работ ещё не начался                                       |
| `accepting` | приём работ; если окно голосования уже открыто, можно и голосовать                     |
| `voting`    | голосование, приём закрыт                                                              |
| `judging`   | подведение итогов: голосование закрыто, админ расставляет места и публикует результаты |
| `finished`  | итоги опубликованы (`results_published_at`)                                            |
| `cancelled` | отменён (с причиной в журнале)                                                         |

**Окна.**

- Приём работ: `entries_open_at`–`entries_close_at`.
- Голосование: `voting_open_at`–`voting_close_at`.
- Окна могут пересекаться: работы принимаются, пока уже идёт голосование.
- Проверки дат:
  - `entries_open_at < entries_close_at`;
  - `voting_open_at < voting_close_at`;
  - `voting_open_at >= entries_open_at`.
- Для любого статуса, кроме черновика и отмены, нужны все четыре даты.

**Когда что можно.**

- Подать работу: статус `accepting` и сейчас внутри окна приёма.
- Поставить или снять лайк: статус `accepting` или `voting` и сейчас внутри окна голосования.
- Комментировать: статусы `accepting`, `voting`, `judging` и `finished`, если включены комментарии (`comments_enabled`).

**По расписанию** (`contest_advance_stages()`, pg_cron каждые 5 минут):

- `announced` → `accepting` в `entries_open_at`;
- `accepting` → `voting`, когда наступили и `voting_open_at`, и `entries_close_at`;
- `accepting` или `voting` → `judging` в `voting_close_at`;
- в `finished` конкурс сам не переходит никогда — итоги публикует админ.

Каждая смена статуса (и по расписанию, и вручную) пишется в `contest_events`: `type` — новый статус, `payload = {from, to, by}`, где `by = null` для расписания. Письма читают эту таблицу и ставят `processed_at` (раздел [Письма](#письма)).

## Таблицы

| Таблица                  | Что хранит                                                                                                                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profiles` (+ колонки)   | `instagram_handle` — строчными буквами, без `@`, `^[a-z0-9._]{1,30}$`, уникален без учёта регистра; `contests_banned_until`; `contest_news_opt_in` — сообщать о новых конкурсах (по умолчанию нет)                                                                               |
| `contests`               | конкурс: `slug`, статус, тексты, обложка, даты, настройки (ниже), `original_language`, `is_demo`                                                                                                                                                                                 |
| `contest_translations`   | `title`, `short_description`, `rules`, `prizes` на другом языке, `unique (contest_id, lang)`                                                                                                                                                                                     |
| `contest_entries`        | работа: фото (`photo_path` или `photo_url`, размеры), `title` ≤ 80, `story` ≤ 500, `location_id`, `instagram_post_url`, `instagram_handle_snapshot`, статус, `rejection_reason`, `is_pinned`, счётчики, `jury_score` 0–10, `score`, `place`, `is_audience_award`, время согласий |
| `contest_votes`          | лайк: `unique (entry_id, user_id)`, `is_annulled`, `annulled_reason`, `annulled_by`                                                                                                                                                                                              |
| `contest_comments`       | комментарий ≤ 1000: статус `published`, `pending` или `hidden`; `is_counted`; `edited_at`                                                                                                                                                                                        |
| `contest_reports`        | жалоба на работу или комментарий: причина, статус `new` или `resolved`; одна от человека на цель                                                                                                                                                                                 |
| `contest_events`         | смены статусов для писем                                                                                                                                                                                                                                                         |
| `contest_emails`         | очередь писем (раздел [Письма](#письма)): вид, получатель, `dedupe_key`, статус, попытки, ошибка                                                                                                                                                                                 |
| `contest_news_tokens`    | токен ссылки отписки от новостей о конкурсах, один на человека                                                                                                                                                                                                                   |
| `contest_email_settings` | адрес сайта для ссылок, адрес функции и секрет для pg_cron                                                                                                                                                                                                                       |

**Настройки конкурса** (по умолчанию):

| Группа      | Настройка                    | По умолчанию | Что значит                                          |
| ----------- | ---------------------------- | ------------ | --------------------------------------------------- |
| Работы      | `require_instagram_handle`   | true         | нужен ник в Instagram                               |
|             | `require_instagram_post`     | false        | нужна ссылка на пост                                |
|             | `max_entries_per_user`       | 1            | работ от человека                                   |
|             | `min_photo_width`            | 1600         | минимальная ширина фото в пикселях                  |
|             | `require_adult`              | true         | нужно подтвердить 18+                               |
|             | `premoderate_entries`        | true         | работа ждёт одобрения админа                        |
| Голосование | `min_voter_account_age_days` | 3            | минимальный возраст аккаунта голосующего            |
|             | `max_likes_per_user`         | 0            | лайков на человека в конкурсе (0 — без ограничения) |
|             | `show_counts_during_voting`  | true         | показывать счётчики до публикации итогов            |
| Баллы       | `like_weight`                | 1            | вес лайка                                           |
|             | `comment_weight`             | 0            | вес засчитанного комментария                        |
|             | `min_comment_length`         | 20           | минимальная длина засчитываемого комментария        |
|             | `jury_weight`                | 0            | вес оценки жюри                                     |
| Победители  | `winner_mode`                | `score`      | `score`, `jury` или `manual`                        |
|             | `prize_places`               | 3            | призовых мест                                       |
|             | `audience_award`             | false        | приз зрительских симпатий                           |
| Комментарии | `comments_enabled`           | true         | комментарии открыты                                 |
|             | `premoderate_comments`       | false        | комментарий ждёт одобрения админа                   |

## Видимость

Клиенты только читают. Все изменения идут через функции (`security definer`), напрямую писать в таблицы нельзя.

| Таблица              | Кто читает                                                                            |
| -------------------- | ------------------------------------------------------------------------------------- |
| `contests`, переводы | все — конкурсы не в черновике; черновики — только админы                              |
| `contest_entries`    | все — одобренные работы видимых конкурсов; автор — свои в любом статусе; админы — всё |
| `contest_votes`      | человек — только свои лайки; админы — все; гости — ничего                             |
| `contest_comments`   | все — опубликованные (у одобренных работ); автор — свои на модерации; админы — все    |
| `contest_reports`    | автор жалобы — свои; админы — все                                                     |
| `contest_events`     | админы                                                                                |

- **Счётчики** (`likes_count`, `counted_comments_count`, `score`, `jury_score`) и время согласий нельзя прочитать напрямую: на эти колонки нет прав. Они доступны только через функции чтения (ниже). Так счётчики, скрытые во время голосования, не утекают.
- Колонки профиля `instagram_handle` и `contests_banned_until` пользователь напрямую не меняет. Ник меняется через `set_instagram_handle()`, бан ставит только админ.

## Фото

- **Бакет** `contest-entries`, публичный, до 15 МБ (лимит задан в настройках бакета). Типы файлов на самом бакете не ограничены: в Lovable Cloud миграции не могли менять настройки бакетов, а у инструмента такой настройки не было. Поэтому только фото (JPG, PNG, WebP) пропускают две проверки из `0010_cc_contest_photos_only.sql`:
  - правило загрузки смотрит и на расширение имени, и на тип файла, который Storage записывает в `metadata.mimetype`. Если загрузить, например, HTML с именем `photo.jpg`, Storage его не сохранит;
  - `submit_contest_entry()` принимает только файл, записанный как JPG, PNG или WebP.
- **Путь:** `{contest_id}/{user_id}/{uuid}.{jpg|jpeg|png|webp}`. Его строит `contestPhotoPath(contestId, userId, mimeType)`.
- **Правила хранилища:**
  - загружать можно только в свою папку (`{user_id}` — это вы), только с расширениями jpg, jpeg, png и webp и только файлы типа JPG, PNG или WebP;
  - удалять — свои файлы, а админы — любые; файл, с которым работа уже подана, не удаляет никто (`contest_photo_used()`, `20261224120000_cc_health_fixes.sql`): иначе у работы в галерее пропадало бы фото;
  - список файлов — только своей папки, админы видят все (`0011_cc_security_owner_reads.sql`). Сами фото открываются по публичной ссылке, как и раньше: публичные ссылки этих правил не проверяют, а вот получить чужой список файлов через API больше нельзя.
- **`submit_contest_entry()` проверяет:**
  - путь именно такой, с id этого конкурса и вашим id;
  - файл есть в хранилище;
  - этот файл не использован в другой работе.
- **Размеры** (`p_width`, `p_height`) сообщает клиент: он прочитал их из файла. Сервер сравнивает ширину с `min_photo_width`.
- **Адрес фото:**
  - у загруженной работы есть `photo_path`, а `photo_url = null`;
  - у демо-работ наоборот: внешний `photo_url`;
  - `contestPhotoUrl(entry)` возвращает адрес в обоих случаях.
- **Пост в Instagram** хранится в виде `https://www.instagram.com/p/<код>/` или `…/reel/<код>/`. Его показывают официальным встраиванием Instagram по клику.

## Функции участников

Все функции требуют входа и активного аккаунта (иначе `auth_required` или `account_blocked`). Ошибки — в разделе [Коды ошибок](#коды-ошибок).

### `set_instagram_handle(p_handle text) → text | null`

- Принимает `@name`, `name` или ссылку на профиль: `https://www.instagram.com/name/?igsh=…`.
- Сохраняет ник строчными буквами и возвращает его.
- Пустое значение или `null` очищает ник.
- Ошибки: `instagram_invalid` (в том числе ссылка на пост вместо профиля), `instagram_taken`.

### `submit_contest_entry(...) → uuid`

```
submit_contest_entry(
  p_contest_id uuid, p_photo_path text, p_width int, p_height int,
  p_title text = null, p_story text = null, p_location_id uuid = null,
  p_instagram_post_url text = null,
  p_accept_rules bool = false, p_accept_license bool = false, p_confirm_adult bool = false)
```

**Проверки по порядку:**

1. Конкурс есть и виден, иначе `contest_not_found`.
2. Email подтверждён, иначе `email_not_confirmed`.
3. Нет бана в конкурсах, иначе `contest_banned`.
4. Конкурс в статусе `accepting` и сейчас открыт приём работ, иначе `contest_not_accepting`.
5. Не превышен лимит работ, иначе `contest_entry_limit`. Считаются работы на модерации, одобренные и дисквалифицированные; отозванные и отклонённые — нет.
6. Указан ник в Instagram, если он нужен, иначе `contest_instagram_required`.
7. Ссылка на пост, если она нужна или указана: нет ссылки — `contest_post_required`; ссылка не на пост или Reels — `contest_post_invalid`.
8. Фото: неверный путь, файла нет или это не JPG, PNG или WebP — `contest_photo_invalid`; ширина меньше `min_photo_width` — `contest_photo_too_small`.
9. Согласия: правила и лицензия обязательны (`contest_consent_required`), 18+ — если нужно (`contest_adult_required`).
10. Длины текстов (`contest_invalid_text`) и место (`contest_location_invalid`).

**Что сохраняется:**

- ник участника на момент подачи — в `instagram_handle_snapshot`;
- время согласий;
- статус: `pending` при премодерации, иначе сразу `approved`.

Пункты 2–6 — та же проверка, что `get_contest_page() → me.submit_reason`.

### `update_contest_entry(p_entry_id, p_title, p_story, p_location_id, p_instagram_post_url) → void`

- Только автор и только пока открыт приём работ, иначе `contest_entry_not_editable`.
- Работа должна быть на модерации или одобрена.
- Фото не меняется.

### `withdraw_contest_entry(p_entry_id) → void`

- Автор отзывает работу до `voting_close_at`: статус становится `withdrawn`, и работа пропадает из галереи.
- Лайки остаются в базе, но в итогах не участвуют.

### `toggle_contest_like(p_entry_id) → { liked, likes_count }`

**Ставит или снимает лайк.**

- Сначала проверяется, что работа одобрена (`contest_entry_not_found`) и открыто голосование (`contest_voting_closed`).
- Снять лайк можно всегда, пока идёт голосование.

**Новый лайк дополнительно проверяет:**

1. Работа не своя, иначе `contest_own_entry`.
2. Email подтверждён, иначе `email_not_confirmed`.
3. Нет бана, иначе `contest_banned`.
4. Аккаунту (`auth.users.created_at`) на момент лайка не меньше `min_voter_account_age_days` дней, иначе `contest_account_too_new`.
5. Не исчерпан лимит `max_likes_per_user`, иначе `contest_like_limit`.
6. Не больше 20 лайков в минуту от человека, иначе `contest_rate_limited`.

**Особые случаи.**

- `likes_count = null`, пока счётчики скрыты: `show_counts_during_voting = false` и итоги не опубликованы. Админам счётчик виден всегда.
- Аннулированный лайк не снять и не поставить заново: функция возвращает `liked: true` и ничего не меняет. Иначе снятием и повторным лайком можно было бы обойти аннулирование.

### Комментарии

**`add_contest_comment(p_entry_id, p_text) → uuid`**

- Текст — от 1 до 1000 символов.
- Работа должна быть одобрена.
- Конкурс в статусе `accepting`, `voting`, `judging` или `finished`, и комментарии включены (`comments_enabled`). Иначе `contest_comments_disabled`.
- Нужны подтверждённый email и отсутствие бана.
- Лимит: не чаще одного раза в 10 секунд и не больше 10 в час, иначе `contest_rate_limited`.
- При премодерации комментарий попадает в статус `pending`.

**`edit_contest_comment(p_comment_id, p_text) → void`**

- Только автор и только в течение 15 минут, иначе `contest_comment_edit_too_late`.
- При премодерации опубликованный комментарий после правки снова уходит в `pending`.

**`delete_contest_comment(p_comment_id) → void`**

- Удалить может автор или админ.
- Удаление админом пишется в журнал.

### `report_contest_content(p_target_type, p_target_id, p_reason, p_comment) → uuid`

- Цель: `entry` или `comment`.
- Причина: `spam`, `offensive`, `stolen_photo`, `fake_votes` или `other`. Для `other` нужен комментарий, иначе `contest_report_invalid`.
- Одна жалоба от человека на одну цель, иначе `contest_report_duplicate`.

## Подсчёт

**Засчитанный комментарий** (`is_counted`) — это комментарий, который:

- опубликован;
- длиной не меньше `min_comment_length` (после обрезки пробелов);
- написан не автором работы;
- создан внутри окна голосования;
- **первый такой комментарий этого человека к этой работе**: один засчитанный на человека и работу.

Если засчитанный комментарий скрыли, удалили или отредактировали так, что он больше не подходит, засчитывается следующий подходящий комментарий того же человека. При восстановлении снова засчитывается первый.

**`likes_count`** — неаннулированные лайки от активных (незаблокированных) аккаунтов.

**Баллы:**

```
score = likes_count × like_weight + counted_comments_count × comment_weight + coalesce(jury_score, 0) × jury_weight
```

**Когда пересчитывается.** Всегда в той же транзакции, триггерами. Так счётчики верны при любом изменении: функции участников и админов, SQL-редактор, очистка демо-данных.

- **Лайки:** триггеры на уровне запроса с таблицами переходов. Массовое аннулирование пересчитывает каждую затронутую работу один раз, а не на каждый лайк.
- **Комментарии:** триггер на каждую строку при вставке, удалении и изменении `text`, `status` или `created_at`. Он заново выбирает засчитанный комментарий этого автора к этой работе и пересчитывает работу. Запись `is_counted` этот триггер не вызывает, поэтому зацикливания нет.
- **Работа:** `score` вычисляется перед каждой записью строки, в том числе при изменении `jury_score`.
- **Конкурс:** изменение `like_weight`, `comment_weight`, `jury_weight`, `min_comment_length` или дат голосования пересчитывает весь конкурс. Пересчитать вручную: `admin_recalculate_contest()`.
- **Блокировка или разблокировка** аккаунта пересчитывает работы, которые этот человек лайкнул.

**Места.**

- Порядок: `score` по убыванию, затем `likes_count` по убыванию, затем `created_at` по возрастанию.
- В режиме `jury` сначала идёт `jury_score`; работы без оценки — в конце.

## Функции чтения

Все функции принимают `p_lang text = 'ru'` и доступны гостям. Тексты конкурса подставляются по полям: перевод на `p_lang`, а если его нет — оригинал. Это те же правила, что у туров (`docs/i18n.md`). Название места тоже на нужном языке.

### `get_contests(p_lang, p_filter) → ContestCard[]`

**Фильтры:**

- `active` — `accepting`, `voting`, `judging`;
- `upcoming` — `announced`;
- `finished` — завершённые, свежие первыми.

**Карточка:**

```jsonc
{
  "id": "…",
  "slug": "demo-best-nature-photo-kyrgyzstan",
  "status": "voting",
  "title": "Best nature photo of Kyrgyzstan",
  "short_description": "…",
  "prizes_summary": "1st place — a Son-Kul tour for two", // первая строка призов
  "cover_url": "https://…",
  "is_translated": true,
  "is_demo": true,
  "announced_at": "…",
  "entries_open_at": "…",
  "entries_close_at": "…",
  "voting_open_at": "…",
  "voting_close_at": "…",
  "results_due_at": "…",
  "results_published_at": null,
  "entries_count": 12, // одобренные работы
  "participants_count": 8, // их авторы
}
```

### `get_active_contest_banner(p_lang) → ContestCard | null`

Конкурс для баннера:

- сначала тот, где идёт голосование, — с ближайшим концом голосования;
- иначе тот, где идёт приём, — с ближайшим концом приёма.

### `get_contest_page(p_slug, p_lang) → ContestPage | null`

`null`, если конкурса нет или он черновик (для не-админа).

```jsonc
{
  "lang": "ru",
  "contest": {
    /* карточка + */ "rules": "…",
    "prizes": "…",
    "original_language": "ru",
    "content_language": "ru",
    /* настройки из таблицы выше */
    "entries_open": false,
    "voting_open": true,
    "counts_visible": true,
  },
  "winners": null, // после публикации итогов: работы с местами, затем приз зрителей
  "me": {
    "signed_in": true,
    "can_submit": false,
    "submit_reason": "contest_not_accepting", // код ошибки, которую дала бы submit_contest_entry
    "entries": [/* мои работы в этом конкурсе, любой статус, ContestEntry */],
    "likes_left": null, // null — без ограничения
    "has_instagram": false,
    "instagram_handle": null,
    "banned_until": null,
  },
}
```

**`submit_reason`** — одно из значений:

- `auth_required`;
- `account_blocked`;
- `email_not_confirmed`;
- `contest_banned`;
- `contest_not_accepting`;
- `contest_entry_limit`;
- `contest_instagram_required`.

### `get_contest_entries(p_contest_id, p_sort, p_seed, p_limit, p_offset, p_lang) → { total, entries }`

Одобренные работы конкурса.

**Сортировки:**

- `random` — устойчивый случайный порядок: `md5(id || seed)`. Один `p_seed` — один и тот же порядок. Клиенту стоит выбрать seed один раз на сессию.
- `popular` — больше лайков первыми. Пока счётчики скрыты, работает как `new`, иначе порядок выдал бы счётчики.
- `new` — свежие первыми.

**Порядок групп:** после публикации итогов первыми идут места, затем закреплённые работы (`is_pinned`), затем выбранная сортировка.

`p_limit` — от 1 до 100 (по умолчанию 24).

**Работа (`ContestEntry`):**

```jsonc
{
  "id": "…",
  "contest_id": "…",
  "photo_path": null,
  "photo_url": "https://…",
  "photo_width": 2400,
  "photo_height": 1600,
  "title": "Пики Ала-Арчи",
  "story": "…",
  "location": { "id": "…", "name": "Ala-Archa", "region_name": "Chuy Region" }, // или null
  "instagram_post_url": "https://www.instagram.com/p/…/",
  "instagram_handle": "kg.nature.2",
  "author": { "id": "…", "name": "Айдай", "avatar_url": null },
  "status": "approved",
  "rejection_reason": null, // причина — только автору и админам
  "is_pinned": false,
  "likes_count": 7,
  "counted_comments_count": 2,
  "score": 8.0, // null, пока счётчики скрыты (автор и админ видят)
  "jury_score": null,
  "place": null,
  "is_audience_award": false, // после публикации итогов (админ — всегда)
  "liked_by_me": false,
  "is_mine": false,
  "created_at": "…",
  "approved_at": "…",
}
```

### `get_contest_entry(p_entry_id, p_lang, p_sort = 'new', p_seed = 0) → { entry, contest, prev_id, next_id } | null`

- Возвращает работу, карточку конкурса (плюс `voting_open`, `comments_enabled`, `counts_visible`) и соседей в той же сортировке, что и галерея.
- Чужие работы видны, только когда одобрены. Свои видны в любом статусе.

### `get_entry_comments(p_entry_id, p_limit = 50, p_offset = 0) → { total, comments } | null`

- Старые первыми.
- Возвращает опубликованные комментарии, а также свои на модерации. Админ видит все.
- Комментарий: `{ id, text, status, created_at, edited_at, author: {id, name, avatar_url}, is_mine, can_edit }`.

### `get_my_contest_entries(p_lang) → MyContestEntry[]`

Мои работы во всех конкурсах (для кабинета): `ContestEntry` плюс `contest: { id, slug, status, title, voting_close_at, results_published_at }`.

## Админка

Все функции — только для админов (`admin_only`), кроме модерации: `admin_list_contests`, `admin_contest_entries`, `admin_contest_comments`, `admin_moderate_entry` (без `pin` / `unpin`), `admin_moderate_comment`, `admin_resolve_report` и `admin_ban_from_contests` доступны и модераторам (`moderator_only`, `docs/moderators.md`). Каждое действие (кроме чтения) пишется в `admin_audit_log`.

| Функция                                                                            | Что делает                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin_upsert_contest(p_data jsonb) → uuid`                                        | создать (без `id` — новый черновик) или изменить конкурс. Поля, которых нет в запросе, не меняются. `translations: { "en": { title, short_description, rules, prizes } }`; пустой `title` удаляет перевод. Статус, итоги и `is_demo` здесь не задаются. Ошибки: `contest_invalid_data`, `contest_invalid_dates`, `contest_slug_taken` |
| `admin_set_contest_status(p_contest_id, p_status, p_reason) → void`                | `draft`, `announced`, `accepting`, `voting`, `judging`, `cancelled`. `finished` — только через публикацию итогов; из `finished` статус не меняется. Отмена требует причину. Для анонса, приёма, голосования и итогов нужны все даты                                                                                                   |
| `admin_moderate_entry(p_entry_id, p_action, p_reason) → void`                      | `approve` (из `pending` или `rejected`), `reject` (из `pending`, нужна причина), `disqualify` (из `pending` или `approved`, нужна причина; снимает закрепление и место), `restore` (из `rejected` или `disqualified`), `pin` (только одобренные), `unpin`                                                                             |
| `admin_moderate_comment(p_comment_id, p_action) → void`                            | `approve` (`pending` → `published`), `hide`, `restore` (`hidden` → `published`), `delete`                                                                                                                                                                                                                                             |
| `admin_resolve_report(p_report_id) → void`                                         | жалоба → `resolved`                                                                                                                                                                                                                                                                                                                   |
| `admin_annul_votes(p_contest_id, p_user_id, p_entry_id, p_reason) → int`           | аннулировать лайки человека и/или лайки работы (нужен хотя бы один из двух параметров и причина). Возвращает число изменённых лайков                                                                                                                                                                                                  |
| `admin_restore_votes(…тот же набор) → int`                                         | вернуть аннулированные лайки                                                                                                                                                                                                                                                                                                          |
| `admin_set_jury_score(p_entry_id, p_score) → void`                                 | оценка жюри от 0 до 10; `null` очищает её                                                                                                                                                                                                                                                                                             |
| `admin_recalculate_contest(p_contest_id) → void`                                   | полный пересчёт счётчиков и баллов                                                                                                                                                                                                                                                                                                    |
| `admin_preview_results(p_contest_id) → AdminContestResults`                        | итоги, какими они будут, без сохранения                                                                                                                                                                                                                                                                                               |
| `admin_set_places(p_contest_id, p_places jsonb, p_audience_entry_id) → void`       | только в статусе `judging`. `[{entry_id, place}]`: места от 1 до `prize_places`, без повторов, только одобренные работы. Пустой список снимает ручные места. Приз зрителей — работа без места                                                                                                                                         |
| `admin_publish_results(p_contest_id) → AdminContestResults`                        | только из `judging`. Пересчитывает конкурс, сохраняет места, ставит `finished` и `results_published_at`                                                                                                                                                                                                                               |
| `admin_ban_from_contests(p_user_id, p_until, p_reason) → void`                     | закрыть человеку конкурсы до `p_until` (нужна причина); `null` снимает бан                                                                                                                                                                                                                                                            |
| `admin_contest_export(p_contest_id) → rows`                                        | строки для CSV: работа, статус, автор, email, Instagram, пост, фото, место, лайки, засчитанные комментарии, жюри, баллы, итоговое место, приз зрителей, дата. Выгрузка пишется в журнал                                                                                                                                               |
| `admin_contest_suspicious(p_contest_id) → AdminContestSuspicious`                  | признаки накрутки (ниже)                                                                                                                                                                                                                                                                                                              |
| `contest_advance_stages() → int`                                                   | смена этапов по расписанию; админ может запустить её вручную                                                                                                                                                                                                                                                                          |
| `contests_seed_demo() → jsonb`                                                     | демо-данные (ниже)                                                                                                                                                                                                                                                                                                                    |
| `admin_list_contests() → AdminContestListItem[]`                                   | все конкурсы для списка в админке: даты, работы (опубликованные, на модерации, всего), действующие лайки, новые жалобы, комментарии на модерации                                                                                                                                                                                      |
| `admin_contest_entries(p_contest_id) → AdminContestEntry[]`                        | все работы конкурса со счётчиками и автором: имя, email, возраст аккаунта, Instagram в профиле сейчас (рядом со снимком ника при отправке)                                                                                                                                                                                            |
| `admin_contest_comments(p_contest_id) → AdminContestComments`                      | жалобы (сначала новые) с целью — работой или комментарием, и комментарии, которые нужно посмотреть: на модерации, скрытые и те, на которые жаловались                                                                                                                                                                                 |
| `admin_contest_voters(p_contest_id, p_user_ids, p_entry_id) → AdminContestVoter[]` | голосующие: указанные люди, голосовавшие за работу или (без фильтра) все, у кого есть аннулированные лайки. До 500                                                                                                                                                                                                                    |
| `admin_open_contest_entries(p_contest_id) → void`                                  | «Открыть приём сейчас»: из черновика или анонса; если приём должен был начаться позже, он начинается сейчас. Нужны все четыре даты и незакончившийся приём                                                                                                                                                                            |
| `admin_close_contest_voting(p_contest_id) → void`                                  | «Закрыть голосование досрочно»: из приёма или голосования, если голосование уже началось. Приём и голосование заканчиваются сейчас, статус — `judging`                                                                                                                                                                                |

**Как определяются итоги** (`admin_preview_results` и `admin_publish_results`):

- **Места.** Если админ расставил места (`admin_set_places`), используются они; для `winner_mode = manual` это единственный способ, иначе `contest_places_required`. Если не расставил — первые `prize_places` работ по рейтингу (баллы, а для режима `jury` — оценка жюри).
- **Приз зрителей** (если включён `audience_award`). Если его назначил админ — эта работа. Иначе — работа без места с наибольшим числом лайков; при равенстве — более ранняя.

**Признаки накрутки** (`admin_contest_suspicious`, считаются только неаннулированные лайки):

- `young_voters` — работы, у которых больше 30% лайков от аккаунтов младше 7 дней на момент лайка;
- `bursts` — 10 и больше лайков одной работе за 10 минут;
- `fast_voters` — люди, лайкнувшие 15 и больше работ за минуту;
- `clusters` — 5 и больше аккаунтов, созданных в один и тот же час, и все лайкнули одну работу.

## Расписание

`contest_advance_stages()` вызывается из pg_cron каждые 5 минут под владельцем базы. Миграция создаёт расписание сама, если в базе есть pg_cron. Если его нет или создать расписание не удалось, миграция всё равно применяется, а в лог пишется notice. Тогда расписание создаётся один раз в SQL-редакторе:

```sql
create extension if not exists pg_cron;
select cron.schedule('contests-advance-stages', '*/5 * * * *', 'select public.contest_advance_stages()');
```

Проверить: `select * from cron.job where jobname = 'contests-advance-stages';`.

## Демо-данные

`contests_seed_demo()` вызывается в конце миграции и создаёт два демо-конкурса (`is_demo = true`):

- **«Лучшее фото природы Кыргызстана»** (`demo-best-nature-photo-kyrgyzstan`):
  - статус `voting`, с английским переводом;
  - 12 одобренных работ и 1 на модерации;
  - до 60 лайков (при 8 демо-пользователях — 57: не больше 7 на работу, своя не лайкается);
  - 25 комментариев: длинные засчитываются, короткие нет;
  - до двух работ от участника.
- **«Осень в горах»** (`demo-autumn-in-the-mountains`): `finished`, 6 работ, 3 места и приз зрителей; английский перевод добавляет `0009_cc_contests_demo_en.sql` (и сразу, и триггером, если демо-конкурсы создадутся позже).

**Откуда данные:**

- **Авторы и голосующие** — демо-пользователи: владельцы демо-профилей организаторов и авторы демо-отзывов. Если их меньше 4, функция ничего не создаёт и возвращает `{skipped}`. После того как демо-данные появятся, её можно вызвать ещё раз: `select public.contests_seed_demo();`.
- **Фото и места** берутся из демо-туров: их фото и место тура. Затем используются 4 фото с Unsplash из встроенного Hero.
- **Повторный вызов** ничего не делает, если демо-конкурсы уже есть.

`purge_demo_data()` теперь удаляет и конкурсы: демо-конкурсы со всем содержимым, а также демо-работы, демо-комментарии и жалобы на них в настоящих конкурсах. В ответ добавлены ключи `contests`, `contest_entries`, `contest_comments`.

## Коды ошибок

Формат и правила — в `docs/i18n.md`, раздел «Коды ошибок». Конкурсы добавляют коды ниже; `auth_required`, `account_blocked`, `email_not_confirmed`, `admin_only` и `user_not_found` — общие. `hint` равен коду.

| Код                             | Текст (ru)                                                       |
| ------------------------------- | ---------------------------------------------------------------- |
| `contest_not_found`             | Конкурс не найден                                                |
| `contest_entry_not_found`       | Работа не найдена                                                |
| `contest_comment_not_found`     | Комментарий не найден                                            |
| `contest_report_not_found`      | Жалоба не найдена                                                |
| `contest_not_accepting`         | Приём работ сейчас закрыт                                        |
| `contest_voting_closed`         | Голосование сейчас закрыто                                       |
| `contest_entry_limit`           | Вы уже отправили максимум работ на этот конкурс                  |
| `contest_instagram_required`    | Укажите ник в Instagram в профиле                                |
| `contest_post_required`         | Добавьте ссылку на пост в Instagram                              |
| `contest_post_invalid`          | Ссылка должна вести на пост или Reels в Instagram                |
| `contest_photo_invalid`         | Фото не найдено — загрузите его ещё раз                          |
| `contest_photo_too_small`       | Фото слишком маленькое для этого конкурса                        |
| `contest_consent_required`      | Примите правила конкурса и условия использования фото            |
| `contest_adult_required`        | Подтвердите, что вам есть 18 лет                                 |
| `contest_location_invalid`      | Место не найдено                                                 |
| `contest_invalid_text`          | Проверьте длину текста                                           |
| `contest_entry_not_editable`    | Эту работу сейчас нельзя изменить                                |
| `contest_own_entry`             | Нельзя голосовать за свою работу                                 |
| `contest_account_too_new`       | Аккаунт слишком новый, чтобы голосовать в этом конкурсе          |
| `contest_like_limit`            | Вы использовали все голоса в этом конкурсе                       |
| `contest_rate_limited`          | Слишком часто — попробуйте чуть позже                            |
| `contest_banned`                | Вам закрыто участие в конкурсах                                  |
| `contest_comments_disabled`     | Комментарии здесь закрыты                                        |
| `contest_comment_edit_too_late` | Комментарий можно изменить только в течение 15 минут             |
| `contest_report_invalid`        | Выберите причину жалобы                                          |
| `contest_report_duplicate`      | Вы уже пожаловались на это                                       |
| `contest_invalid_data`          | Проверьте данные конкурса                                        |
| `contest_invalid_dates`         | Проверьте даты конкурса                                          |
| `contest_slug_taken`            | Такой адрес конкурса уже занят                                   |
| `contest_invalid_status`        | Такой статус сейчас поставить нельзя                             |
| `contest_invalid_action`        | Это действие сейчас недоступно                                   |
| `contest_reason_required`       | Укажите причину                                                  |
| `contest_invalid_score`         | Оценка жюри — от 0 до 10                                         |
| `contest_invalid_places`        | Проверьте места победителей                                      |
| `contest_places_required`       | Для этого конкурса места расставляются вручную                   |
| `contest_not_judging`           | Итоги публикуются после голосования (статус «Подведение итогов») |
| `instagram_invalid`             | Проверьте ник в Instagram                                        |
| `instagram_taken`               | Этот ник Instagram уже указан в другом аккаунте                  |

## Интерфейс

Страницы (у каждой есть английская версия под `/en`):

| Путь                               | Что показывает                                                                            |
| ---------------------------------- | ----------------------------------------------------------------------------------------- |
| `/contests`                        | Список с вкладками «Идут сейчас», «Скоро», «Завершённые» (`?tab=`)                        |
| `/contests/:slug`                  | Обложка, этапы, призы, правила, блок действий, победители, галерея                        |
| `/contests/:slug/submit`           | Отправка работы: фото, описание, место, ссылка на пост, согласия                          |
| `/contests/:slug/entries/:entryId` | Работа: фото, лайк, «Поделиться», пост из Instagram по клику, комментарии, жалоба         |
| `/account/contests`                | «Мои конкурсы»: статусы работ, причина отклонения, лайки, баллы, место, «Отозвать работу» |

Кроме того:

- В профиле (`/account/profile`) есть блок «Конкурсы»: поле Instagram и галочка «Сообщать о новых конкурсах» (`set_contest_news_opt_in`). Блок скрыт, пока в `profiles` нет колонки `instagram_handle`, а галочка — пока нет `contest_news_opt_in`.
- `/unsubscribe/contests?token=…` (и `/en/…`) — отписка из письма о новом конкурсе в один клик. Запрос уходит из браузера, поэтому сканеры ссылок в почте не отписывают людей сами.
- В шапке и подвале есть ссылка «Конкурсы». Пока `get_active_contest_banner` возвращает конкурс, рядом с ней горит точка.
- На главной после первой подборки туров показывается полоска с этим же конкурсом.

Как устроен код:

- Компоненты лежат в `src/components/contests/`, запросы и мутации — в `src/lib/contests.ts`.
- Фото загружается сразу после выбора (XHR — чтобы показывать прогресс) в `contest-entries/{contest_id}/{user_id}/{uuid}.{ext}`.
- Если уйти со страницы без отправки, загруженный файл удаляется.
- Пост из Instagram встраивается только по кнопке. `embed.js` загружается один раз.
- e2e-сценарий: `e2e/contests-ui.spec.ts` — гость, голосующий и участник.

## Админка: экраны

Пункт меню «Конкурсы» (`/admin/contests`); рядом счётчик работ на модерации и новых жалоб по всем конкурсам. Админка только на русском.

- **Список.** Конкурсы со статусом, окнами приёма и голосования (время бишкекское), работами (с плашкой «N на модерации»), голосами; фильтр по статусу; «Создать конкурс».
- **Форма** (`/admin/contests/new`, `/admin/contests/:id/edit`), вкладки:
  - «Основное» — название, адрес (заполняется из названия, пока его не изменили), обложка (в бакет `site-media`, папка `contests/`), описание, правила, призы; переключатель «Русский | English». Пустое английское название удаляет перевод;
  - «Даты» — все даты этапов в бишкекском времени (UTC+6), хранятся как `timestamptz`. Порядок дат проверяется до отправки;
  - «Участие», «Голосование», «Комментарии» — все настройки из таблицы выше, с подсказками;
  - «Подсчёт» — веса, минимальная длина комментария, способ выбора победителей, призовые места, приз зрителей и живая формула «Балл = лайки × 1 + комментарии × 0.5 + жюри × 0».
- **Страница конкурса** (`/admin/contests/:id`): действия по этапу с подтверждением — «Опубликовать анонс», «Открыть приём сейчас», «Закрыть голосование досрочно», «Отменить конкурс» (с причиной). Вкладки (`?tab=`):
  - «Модерация» — очередь работ от старых к новым: большое фото, история, автор (имя, email, возраст аккаунта), Instagram в профиле рядом с ником при отправке (если они разные — предупреждение), пост Instagram по клику. Кнопки «Одобрить» / «Отклонить» (причина видна участнику), клавиши A и R;
  - «Работы» — таблица с сортировкой: лайки (и аннулированные), засчитанные комментарии, оценка жюри (поле прямо в таблице, сохраняется по Enter или при уходе с поля), баллы, место. Действия: закрепить, одобрить, дисквалифицировать (с причиной), восстановить, аннулировать или вернуть лайки за работу;
  - «Голоса» — признаки накрутки (`admin_contest_suspicious`) карточками вида «За работу «X» 45% голосов от аккаунтов младше 7 дней», голосовавшие, «Аннулировать все голоса пользователя», «Запретить участие в конкурсах до…», «Вернуть голоса»;
  - «Комментарии» — жалобы и комментарии на проверке: одобрить, скрыть, вернуть, удалить, закрыть жалобу;
  - «Итоги» — предварительные итоги (`admin_preview_results`); для режима «Вручную» — места и приз зрителей; «Пересчитать баллы»; «Опубликовать итоги» с подтверждением, где видны победители. Публикация доступна только в статусе «Подведение итогов»;
  - «Экспорт» (в приложениях и в Telegram — подсказка открыть сайт в браузере, файл там не сохранить) — CSV всех работ из `admin_contest_export`: UTF-8 с BOM и «;» между колонками, чтобы файл сразу открывался в Excel. Тексты участников, которые начинаются как формула (`=`, `+`, `-`, `@` — в том числе полноширинные и после пробелов, которые некоторые таблицы обрезают при импорте, — табуляция или перевод строки), получают в начале апостроф: Excel покажет их как текст и не выполнит (защита от CSV-инъекции). Там же — сколько писем по конкурсу отправлено, ждёт или упало.
- Каждое действие показывает уведомление и попадает в «Журнал» (`/admin/log`, группа «Конкурсы»). Журнал подписывает конкурсы, работы, комментарии и жалобы.

## Письма

Письма уходят через Edge Function `contest-emails` и Resend, на языке получателя (`profiles.preferred_language`: английский или русский). Демо-конкурсы писем не отправляют.

| Письмо              | Кому                                          | Когда                                                                              |
| ------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------- |
| `entry_approved`    | автору                                        | админ одобрил работу (из «На модерации» или «Отклонена»)                           |
| `entry_rejected`    | автору, с причиной                            | админ отклонил работу                                                              |
| `voting_started`    | авторам одобренных работ                      | голосование открыто (в том числе пока ещё идёт приём); позже одобренным — тоже     |
| `results`           | авторам одобренных работ                      | итоги опубликованы: победители и спасибо                                           |
| `winner`            | победителям (место или приз зрителей)         | итоги опубликованы: «Вы победили! Мы свяжемся с вами для вручения приза»           |
| `contest_announced` | тем, кто включил «Сообщать о новых конкурсах» | конкурс впервые вышел из черновика (анонс или сразу приём); со ссылкой для отписки |

**Как устроено.**

- **Очередь** `contest_emails`. У каждого письма уникальный `dedupe_key` (`entry_approved:<работа>`, `results:<конкурс>:<человек>` и т. п.), поэтому одно и то же письмо не встаёт в очередь дважды.
- **Откуда письма берутся.** Одобрение и отклонение пишет триггер на `contest_entries`. Остальное раз в минуту добавляет `contest_emails_enqueue()`: она разбирает новые `contest_events` (и ставит им `processed_at`) и проверяет, где открыто голосование. Один список — одна вставка, поэтому большие конкурсы не тормозят.
- **Отправка.** `contest_emails_claim(50)` забирает пачку: пропускает тех, у кого нет подтверждённого email, заблокированных, отписавшихся и устаревшие письма (работу одобрили и тут же отклонили). Потом ставит письмам статус `sending` и отдаёт всё, что нужно шаблону.
- **Функция.** Отправляет каждое письмо с `Idempotency-Key = dedupe_key`: даже повтор после сбоя Resend не доставит дважды. Результат сообщает через `contest_emails_mark()`. Ошибка возвращает письмо в очередь; после 5 попыток оно `failed`, а застрявшее в `sending` на 15 минут уходит на повтор.
- **Скорость.** Функция работает до 50 секунд за вызов, с паузой под лимит Resend (`RESEND_RPS`, по умолчанию 2 письма в секунду).
- **Расписание.** pg_cron раз в минуту вызывает `contest_emails_kick()`: она добавляет письма в очередь и, если что-то ждёт, через pg_net делает `POST` на функцию с заголовком `x-cron-secret`. Без pg_net очередь всё равно наполняется, а функцию можно вызывать по расписанию снаружи: `POST` с `Authorization: Bearer <service role key>`.
- **Настройки** — в `contest_email_settings` (читает только service role): `site_url` для ссылок в письмах (`https://tourricon.com`; до своего домена был `https://tourricon.lovable.app`, сменён миграцией `drizzle/migrations/0014_20261016150000_cc_site_url_tourricon_app.sql`), `function_url` (адрес старого проекта заменён миграцией `20261129180000_cc_worker_schedule.sql`), `cron_secret`, `last_run_at` — время последнего запуска функции (ставит `contest_emails_mark_run()`, та же миграция).
- **Отписка.** В письме о новом конкурсе есть ссылка `/unsubscribe/contests?token=…` и заголовки `List-Unsubscribe` / `List-Unsubscribe-Post` (one-click `POST` на функцию). Токен — случайный uuid в `contest_news_tokens`, по нему `contest_news_unsubscribe()` выключает `contest_news_opt_in`.
- **Шаблоны** — `supabase/functions/contest-emails/templates.ts`: HTML и текстовая версия, все пользовательские данные экранируются.

## Настройка после миграции

Сделано (октябрь 2026): миграции применены (копии `drizzle/migrations/0007`–`0009`), бакет `contest-entries` создан (публичный, 15 МБ), функция `contest-emails` задеплоена, секреты добавлены, pg_cron и pg_net включены, оба расписания созданы, демо-конкурсы с английскими версиями есть. Если что-то придётся повторить:

1. Миграции применяются по порядку к проекту Supabase (`docs/deploy.md`, «База»), затем обновляются типы Supabase.
2. Бакет `contest-entries` — публичный, 15 МБ (задаётся в настройках бакета; `docs/deploy.md`, «База»). Типы файлов ограничивают правило загрузки и `submit_contest_entry()` из `0010_cc_contest_photos_only.sql` — см. раздел [Фото](#фото).
3. Расписания: `select jobname, schedule from cron.job;` — должны быть `contests-advance-stages` (каждые 5 минут) и `contest-emails` (каждую минуту). Если их нет — включить pg_cron и pg_net и создать (разделы [Расписание](#расписание) и [Письма](#письма)).
4. Функция `contest-emails` — деплой в проект Supabase, `docs/deploy.md` (`supabase/functions/contest-emails`, `verify_jwt = false` в `supabase/config.toml`: её вызывают pg_cron и почтовые клиенты). Секреты: `RESEND_API_KEY`, `EMAIL_FROM` (домен подтверждён в Resend, иначе Resend шлёт только на почту владельца аккаунта), по желанию `RESEND_RPS` (Supabase → Edge Functions → Secrets, `docs/deploy.md`, «Переменные»).
5. `contest_email_settings`: `site_url` — адрес сайта (`https://tourricon.com`), `function_url` — адрес функции.
6. Демо-конкурсы: если их нет — `select public.contests_seed_demo();` после появления демо-пользователей.

## Тесты

- `supabase/tests/cc_contests_admin_emails_test.sql` — 51 проверка: новости и отписка, права, `admin_list_contests`, «Открыть приём сейчас» и «Закрыть голосование досрочно», журнал, работы с авторами, голосующие, жалобы, очередь писем (кому, без повторов, демо, устаревшие), выдача пачки, ошибки и повторы.
- `e2e/contests-admin.spec.ts` — весь путь:
  - админ создаёт конкурс с английской версией и открывает приём;
  - участник без Instagram указывает ник; маленькое фото не принимается, нормальное отправляется;
  - админ одобряет работу клавишей A;
  - лайки и комментарии; своя работа и слишком новый аккаунт (русская и английская ошибка); второй комментарий не засчитывается;
  - телефон 375px;
  - аннулирование голосов из отчёта о накрутке снижает балл;
  - досрочное закрытие и публикация итогов: победители на сайте и вкладка «Завершённые»;
  - письма через функцию с подменой Resend, и второй запуск не шлёт ничего;
  - CSV;
  - новости, письмо об анонсе и отписка;
  - английские страницы без русского текста.

`supabase/tests/cc_contests_test.sql` — 138 проверок в одной транзакции с откатом. Если установлено pg-safeupdate, тест включает его. Что проверяется:

- ник Instagram;
- создание конкурса и видимость черновиков;
- каждая ошибка подачи работы;
- премодерация;
- лайки: своя работа, возраст аккаунта, лимит, 20 в минуту, закрытое голосование;
- комментарии: один засчитанный на человека и работу при скрытии, восстановлении, правке и удалении; лимиты; премодерация;
- формула баллов после аннулирования, смены весов и блокировки;
- скрытые счётчики для гостя, автора и админа;
- устойчивый случайный порядок;
- закрепление и соседи;
- жалобы и отзыв работы;
- смена этапов по расписанию;
- публикация итогов в режимах `score` (с ничьими), `jury` и `manual`;
- приз зрителей;
- признаки накрутки;
- выгрузка;
- RLS;
- списки и баннер;
- демо-данные и их очистка.
