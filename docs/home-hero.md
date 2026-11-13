# Заголовок Hero главной страницы

Админ меняет заголовок и подзаголовок Hero в админке: **Админ-панель → «Главная: заголовок»** (`/admin/hero`).

Фон Hero (фото или видео), фото категорий и строки категорий под поиском живут отдельно: **«Главная страница»** (`/admin/home`), `docs/living-home.md`.

## Что можно менять

- **Заголовок и подзаголовок** — по-русски и по-английски. Пустое поле — текст сайта по умолчанию (`home.title`, `home.subtitle` в словарях). На `/en` без английского текста показывается текст сайта на английском.

Пока в админке ничего не сохранено (или таблицы ещё не созданы), сайт показывает свои тексты.

**Слайды прежнего Hero** («настроения» с фото и сменой раз в N секунд) на сайте больше не показываются. Редактор их не показывает, но при сохранении передаёт `admin_save_home_hero` как есть, вместе с `autoplay_seconds`, — ничего не теряется. Первый фон «Главной страницы» создан из фото первого слайда, и файл не удаляется, пока слайд на него ссылается.

## База

Миграции `drizzle/migrations/0005_cc_home_hero.sql` и `drizzle/migrations/0006_cc_home_hero_safe_delete.sql`:

- `home_hero_settings` — одна строка: `title_ru/en`, `subtitle_ru/en`, `autoplay_seconds` (больше не используется сайтом);
- `home_hero_slides` — слайды прежнего Hero: `key`, `sort_order`, `is_active`, `image_url`, `image_alt_ru/en`, `label_ru/en`, `subtitle_ru/en`, `place_label_ru/en`, `place_query_ru/en`, `link_category_id`, `link_max_hours`, `link_query`;
- настройки читают все; слайды все читают только включённые (`is_active`), а админы — все, включая скрытые (`0011_cc_security_owner_reads.sql`). Пишет только `admin_save_home_hero(p_data jsonb)`: сохраняет всё сразу (слайды заменяются в переданном порядке) и пишет в журнал действие `hero.update` со старой и новой версией;
- в Lovable Cloud запросы через API шли с расширением pg-safeupdate: `DELETE` и `UPDATE` без `WHERE` были запрещены. Поэтому старые слайды удаляются с `where true` (миграция `0006_cc_home_hero_safe_delete.sql`). Локальные тесты включают pg-safeupdate, если оно установлено (`e2e/run.sh`, `cc_home_hero_test.sql`);
- ошибки — с кодами `hero_*` (`docs/i18n.md`, «Коды ошибок»).

## Код

- `src/lib/hero.ts` — чтение (`fetchHomeHero`, `useHomeHero`), форма админки (`useAdminHero`, `useSaveHomeHero`, `heroPayload`).
- `src/components/home/HomeHero.tsx` — Hero; заголовки приходят из загрузчика маршрутов `/` и `/en` (`loadHomePage`), поэтому сервер сразу рендерит нужные тексты. Если база не ответила за 2,5 с, показываются тексты сайта, а браузер сразу запрашивает данные ещё раз.
- `src/components/admin/HeroEditor.tsx`, `src/routes/admin.hero.tsx` — редактор.

## Тесты

- `supabase/tests/cc_home_hero_test.sql` — права, сохранение, проверки, журнал.
- `e2e/admin-hero.spec.ts` — админ меняет заголовок и подзаголовок, главная на двух языках показывает их, сохранённые слайды не меняются; не-админ не может сохранить.
