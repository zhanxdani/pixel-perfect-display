# Опыт, лиги, достижения и «Батл областей» — план работ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** опыт (XP), цветные лиги, достижения с картинками «поделиться», «Батл областей» с картой Кыргызстана, скидки по лигам и модерация опыта — по утверждённому ТЗ.

**Architecture:** ядро в Postgres: скрытый журнал `xp_ledger` и итог `traveller_xp`, все начисления идут через одну внутреннюю функцию `xp_award`, события для уведомлений — таблица `xp_events`. Остальные части (источники опыта, заявки на походы, батл, награды, интерфейс) подключаются к ядру через его функции и триггеры на `xp_ledger`, не меняя друг друга. Фронтенд — маршруты TanStack Start, общие компоненты лиг и картинок из задач волны 1.

**Tech Stack:** TanStack Start / React 19 на Cloudflare Workers, Supabase Postgres (RLS, `security definer`, pg_cron), Bun 1.4.4, Playwright 1.65.1, canvas в браузере для картинок.

**Spec:** `docs/superpowers/specs/2026-12-05-traveller-xp-battle-design.md` (утверждено 05.12.2026). Каждая задача читает ТЗ целиком; номера разделов ниже — оттуда.

## Global Constraints

- `AGENTS.md` целиком. Ветка и pull request на задачу; без force-push, rebase и amend опубликованных коммитов; в `main` сливает только владелец.
- Миграции: новый файл `supabase/migrations/<timestamp>_cc_<what>.sql`, последняя строка — `insert into public.cc_migration_marks(name) values ('<имя файла без .sql>') on conflict do nothing;`. Имя должно быть позже последней миграции в `main` на момент слияния (`scripts/migration-marks-guard.mjs --base`). У каждой задачи свой слот (таблица ниже); если раньше слилась задача с более поздним слотом — переименовать свою миграцию (и строку отметки) на время позже последней слитой. Применённые миграции не меняются.
- После `create table`: `revoke all … from anon, authenticated`, затем явные права; новые права — в `supabase/tests/cc_grants_test.sql`.
- `src/integrations/supabase/types.ts` только генерируется (`scripts/gen-types.sh`). При конфликте после слияния `main` — сгенерировать заново, не править руками.
- Вызов функций базы — `rpc` из `src/lib/rpc.ts`; флаги — `src/lib/siteFlags.ts` (`useFlag`); e2e-помощники — `e2e/support/helpers.ts`. Общий помощник переносится туда, не копируется.
- Тексты на ru/en/ky (`src/i18n/ru.ts`, `en.ts`, `ky.ts`); кыргызские помечаются на вычитку в описании PR.
- Код проприетарный: ничего не публиковать и не отправлять во внешние сервисы (в том числе контуры карты и картинки — только в репозиторий).
- Журнал `xp_ledger` никогда не отдаётся путешественнику: ни таблицей, ни функцией, ни полем в ответе.
- Опыт не уходит ниже 0; сезонные очки не уходят ниже 0.
- Время сезонов, «зимних» месяцев и суточных пределов — по `Asia/Bishkek`.
- Перед PR: `bun run build`, `bun run lint`, `bun run format:check`, SQL-тесты (`scripts/sql-tests.sh`), свои e2e. Всё, что видно в Telegram или на iPhone, — ещё и WebKit (`e2e/webkit-specs.txt`, «Nightly WebKit» на ветке).
- После зелёных «Checks»: проверка PR субагентом Fable (раздел «Как закрывается задача»). Не сливать: о готовности сказать владельцу.

## Review Focus

1. **Повторная смена статуса заявки** (`completed → accepted → completed`, удаление заявки) — итог как после одного прохода, без двойного опыта и без «вечного минуса». Тест: задача 5, `cc_xp_auto_test.sql`.
2. **Снятие больше, чем есть** (у человека 120, модератор снимает 500) — итог 0, в журнале записана реально снятая сумма (−120); отмена этого снятия возвращает ровно 120. Тест: задача 1, `cc_xp_core_test.sql`.
3. **Утечки приватности**: скрытый участник батла, закрытые достижения, город без согласия, журнал — не видны гостю и чужому ни через функции, ни через страницу достижения и её превью. Тесты: задачи 1, 8, 11.
4. **Гонки персонала**: два модератора решают одну заявку на поход; два ручных начисления одновременно обходят суточный предел 2000. Ожидание: одно решение, предел держится (блокировка строки/`for update`). Тесты: задачи 1 и 6.
5. **Границы времени**: строка журнала ровно в момент конца сезона, сезон в полночь по Бишкеку, зимний поход 1 декабря и 28/29 февраля. Тесты: задачи 6 и 8.

---

## Как идут задачи

| Задача | Что                                                       | Волна | Слот миграции                               | Зависит от |
| ------ | --------------------------------------------------------- | ----- | ------------------------------------------- | ---------- |
| 1      | Ядро опыта в базе                                         | 1     | `20261206100000_cc_xp_core`                 | —          |
| 2      | Карта Кыргызстана (SVG 9 областей)                        | 1     | —                                           | —          |
| 3      | Картинки «поделиться» и окно «Поделиться»                 | 1     | —                                           | —          |
| 4      | Лиги и значки достижений: токены и компоненты             | 1     | —                                           | —          |
| 5      | Опыт за туры, отзывы, конкурсы; достижения; задним числом | 2     | `20261207100000_cc_xp_auto`                 | 1          |
| 6      | Заявки на походы и их модерация                           | 2     | `20261207110000_cc_xp_claims`               | 1          |
| 7      | Персонал: журнал, ручной опыт, настройки, сводка          | 2     | `20261207120000_cc_xp_admin`                | 1          |
| 8      | Батл: участники, сезоны, очки, `/battle`                  | 2     | `20261207130000_cc_battle`                  | 1, 2, 3, 4 |
| 9      | Путешественник: бейдж, профиль, `/account/xp`             | 2     | `20261207140000_cc_xp_profile` (если нужна) | 1, 3, 4    |
| 10     | Награды: eSIM и скидки организаторов                      | 2     | `20261207150000_cc_xp_rewards`              | 1, 4       |
| 11     | Приглашения, уведомления, страница достижения             | 2     | `20261207160000_cc_xp_invites_notify`       | 1, 3, 4    |

Волна 1 идёт сразу и параллельно. Волна 2 начинается, когда задача 1 слита в `main` и её миграция применена в production; задачи волны 2 идут параллельно между собой. Задача 8 ещё ждёт 2, 3, 4; задачи 9 и 11 — 3 и 4; задача 10 — 4. Если зависимость ещё не слита, задача начинает с базы и подключает интерфейс, когда зависимость появится в `main` (слить `main` в свою ветку).

## Как закрывается задача (для каждой)

- [ ] Ветка `claude/xp-<n>-<что>` от свежего `main`, коммиты небольшие.
- [ ] SQL-тест и e2e написаны до кода, падают, потом проходят.
- [ ] Локально: build, lint, format:check, SQL-тесты, свои e2e (и WebKit, если задача видна в Telegram/iPhone).
- [ ] PR по шаблону репозитория; в описании — номер задачи, что из ТЗ сделано, что сознательно оставлено и почему, строки на вычитку (ky).
- [ ] «Checks» зелёные (для миграции: владелец применил её в production до слияния — сказать об этом в PR).
- [ ] Проверка Fable: запустить субагента с моделью `fable` (Agent tool, `model: "fable"`) и дать ему номер PR, этот план (задача N) и ТЗ — попросить найти ошибки, расхождения с ТЗ и Review Focus, без своих выводов в задании. Подтверждённое исправить, спорное — в описание PR.
- [ ] Сообщить владельцу: PR готов, проверен Fable, что осталось. Не сливать самому.

---

### Task 1: Ядро опыта в базе

ТЗ: разделы 3, 4, 5.3, 6, 7 (каталог), 9.2 (приватность достижений), 11.4, 13 (флаги), 14.

**Files:**

- Create: `supabase/migrations/20261206100000_cc_xp_core.sql`
- Create: `supabase/tests/cc_xp_core_test.sql`
- Modify: `supabase/tests/cc_grants_test.sql`, `src/lib/siteFlags.ts` (`ROLLOUT_FLAGS` += `battle`, `xp_claims`, `league_discounts`), `src/integrations/supabase/types.ts` (генерируется)
- Create: `src/lib/xp.ts` (типы и обёртки `rpc` для чтения), `docs/xp.md` (как устроено ядро: таблицы, функции, кто что видит)

**Interfaces — Produces (на это опираются задачи 5–11, имена не менять):**

Таблицы:

- `traveller_xp(user_id uuid pk → profiles, total int not null default 0 check (total >= 0), league_code text not null default 'bronze', updated_at timestamptz)`
- `xp_ledger(id bigserial pk, user_id uuid, amount int not null, source text not null, source_ref text, rule_code text not null, actor_id uuid null, reason_code text null, comment text null, reverses_id bigint null → xp_ledger, reversed_by bigint null, created_at timestamptz default now())`. `source`: `booking`, `review`, `contest_entry`, `contest_result`, `claim`, `manual`, `achievement`, `invite`, `group_trip`, `backfill`. Уникальность «одно действующее начисление на правило»: partial unique index на `(user_id, rule_code, source_ref)` where `reverses_id is null and reversed_by is null and source <> 'manual'`.
- `xp_rules(code text pk, amount int, enabled bool, params jsonb)` — значения раздела 5.1, 5.2 (по высотам), 5.3 (пределы `moderator_action_max` 500, `moderator_daily_max` 2000), лимиты заявок; засеять.
- `xp_leagues(code text pk, sort int, threshold int, color_token text, names jsonb, perks jsonb)` — 6 лиг раздела 6: `bronze 0, silver 300, gold 1000, platinum 2500, diamond 5000, legend 10000`; `perks.esim_percent` 0/3/5/7/10/12.
- `xp_achievements(code text pk, enabled bool, bonus int, rarity text check in ('common','rare','epic','legendary'), names jsonb, share_texts jsonb, sort int)` — 24 достижения раздела 7 с ru/en/ky.
- `xp_user_achievements(user_id uuid, code text, unlocked_at timestamptz, ledger_id bigint null, primary key (user_id, code))`
- `xp_place_tags(location_id → locations, tag text check in ('issyk_kul','son_kul','lenin_peak'), primary key (location_id, tag))` — засеять по названиям мест (ru/en), чтобы задачи 5 и 6 узнавали Иссык-Куль, Сон-Куль, пик Ленина одинаково.
- `xp_claims(...)` — только таблица и RLS по разделу 14 (функции — задача 6): `id uuid pk, user_id, kind text check in ('peak','pass','lake','multiday','tent','winter'), location_id null, place_text, region_code null, hike_date date, altitude int null, days int null, description text, status text check in ('pending','info_requested','approved','rejected') default 'pending', decided_by, decided_at, reason_code, staff_comment, xp_awarded int, claimed_by, claimed_at, created_at`; `xp_claim_photos(claim_id, path text, sha256 text, exif jsonb)`.
- `battle_regions(code text pk, sort int, names jsonb, region_id → regions null, is_city bool)` — 9 строк раздела 8.1 с кодами `bishkek, osh_city, chui, issyk_kul, naryn, talas, jalal_abad, osh, batken` (те же, что `BattleRegionCode` задачи 2); `region_id` заполнить для 7 областей по `regions`, у городов `is_city = true`. Здесь, а не в задаче 8, потому что по ней считают `new_region` и `regions_*` (задача 5). Остальные таблицы батла — задача 8.
- `xp_restrictions(user_id pk, battle_banned_until timestamptz null, claims_banned_until timestamptz null, reason text, by uuid, at timestamptz)`
- `xp_events(id bigserial pk, user_id, kind text, payload jsonb, quiet bool default false, created_at, delivered_at null, seen_at null)` — `kind`: `league_up`, `league_down`, `achievement_unlocked`, `claim_decided`, `battle_*`, `season_result`. Задачи пишут сюда, задача 11 доставляет, задача 9 показывает поздравление.
- Настройка приватности раздела «Достижения» (`all` / `friends` / `me`, по умолчанию `all`) — тем же механизмом, что остальные разделы профиля (`docs/social.md`).
- Флаги `battle`, `xp_claims`, `league_discounts`: ключи в проверке и строки с audience `off` (как в `docs/flags.md`). Все три — здесь, чтобы другие задачи не меняли одну и ту же проверку.

Внутренние функции (`security definer`, `revoke execute … from public, anon, authenticated`):

- `xp_award(p_user uuid, p_amount int, p_source text, p_source_ref text, p_rule_code text, p_actor uuid default null, p_reason_code text default null, p_comment text default null, p_quiet bool default false) returns bigint` — пишет строку и обновляет `traveller_xp` под `for update`. Отрицательная сумма больше итога записывается как реально снятая (итог → 0). Повтор того же действующего правила для того же `source_ref` возвращает `null` и ничего не меняет. Пересчитывает лигу; при смене пишет `xp_events` `league_up`/`league_down` (с `quiet`).
- `xp_reverse(p_ledger_id bigint, p_actor uuid default null, p_reason_code text default null, p_comment text default null) returns bigint` — строка с `−amount`, `reverses_id`; ставит `reversed_by`; повторная отмена — `null`.
- `xp_reverse_source(p_source text, p_source_ref text, p_actor uuid default null) returns int` — отменяет все действующие строки источника, возвращает число.
- `xp_unlock_achievement(p_user uuid, p_code text, p_quiet bool default false) returns boolean` — один раз; если достижение включено и `bonus > 0` — `xp_award(source 'achievement', source_ref p_code, rule_code 'achievement')`; пишет `xp_events` `achievement_unlocked`. После каждого `xp_award` проверяет `legend` (лига `legend` → достижение `legend`).
- `xp_league_for(p_total int) returns text` (stable).
- `xp_is_staff() returns boolean` / `xp_is_admin() returns boolean` — по существующей проверке модераторов (`docs/moderators.md`), не копируя её.

Функции для сайта:

- `get_my_xp() returns jsonb` — `{total, league, next_league, next_threshold, achievements:[{code, unlocked_at}], unseen_events:[…]}` для вошедшего.
- `get_traveller_xp(p_user uuid) returns jsonb` — `{total, league}` по видимости профиля и `{achievements}` по настройке приватности; гостю и чужому — без закрытого.
- `get_xp_catalog() returns jsonb` — лиги, включённые достижения (названия, тексты, бонус, редкость), правила «Как заработать» (`code, amount`). Доступно гостю.
- `mark_xp_events_seen(p_ids bigint[]) returns void` — только свои.
- `staff_xp_adjust(p_user uuid, p_amount int, p_reason_code text, p_comment text) returns bigint` — модератор: `|amount| ≤ moderator_action_max`, сумма модуля его ручных за сутки (Бишкек) `≤ moderator_daily_max`, под блокировкой; админ — без пределов; причина из списка раздела 5.3, комментарий обязателен; `log_admin_action`.
- `staff_xp_reverse(p_ledger_id bigint, p_reason_code text, p_comment text) returns bigint` — модератор: только своё ручное, в течение 24 ч; админ — любое; `log_admin_action`.
- `staff_xp_ledger(p_user uuid default null, p_source text default null, p_actor uuid default null, p_from timestamptz default null, p_to timestamptz default null, p_before_id bigint default null, p_limit int default 100) returns table(id bigint, user_id uuid, nick text, amount int, source text, source_ref text, rule_code text, actor_id uuid, actor_nick text, reason_code text, comment text, reverses_id bigint, reversed_by bigint, created_at timestamptz)` — только персонал.
- `staff_xp_restrict(p_user uuid, p_kind text check in ('battle','claims'), p_days int, p_reason text) returns void` — модератор до 30 дней, админ любой срок (`p_days = 0` снимает).

- [ ] **Step 1: SQL-тест `cc_xp_core_test.sql` (падает)** — утверждения:
  - `xp_award(u, 100, 'booking','b1','tour_completed')` → итог 100, лига `bronze`; повтор → `null`, итог 100.
  - до 300 → `league_code = 'silver'` и строка `xp_events.kind = 'league_up'`.
  - итог 120, `xp_award(u, -500, 'manual', …)` → итог 0, строка с `amount = -120`; `xp_reverse` её → итог 120.
  - `xp_reverse` дважды → второй `null`; `xp_reverse_source('booking','b1')` → 1 и итог уменьшен.
  - `xp_unlock_achievement(u,'first_tour')` → `true`, бонус 50 в итоге; второй раз → `false`.
  - путешественник: `select from xp_ledger` → 0 строк/ошибка прав; `staff_xp_ledger` → ошибка прав; модератор — видит.
  - модератор: `staff_xp_adjust(u, 501, …)` → ошибка; четыре по 500 → проходят, пятое → ошибка суточного предела; админ — 5000 проходит.
  - модератор отменяет чужое ручное → ошибка; своё старше 24 ч → ошибка; админ — любое.
  - гость: `get_traveller_xp` при достижениях `me` — без `achievements`; `get_xp_catalog` — 6 лиг, 24 достижения.
  - `xp_award` не вызывается ролью `authenticated` (ошибка прав).
- [ ] **Step 2: Запустить** `PG_ADMIN_URL=… scripts/sql-tests.sh` — тест падает (нет таблиц).
- [ ] **Step 3: Миграция** со всем из Interfaces, RLS, права, отметка в конце.
- [ ] **Step 4: SQL-тесты проходят**, `cc_grants_test.sql` обновлён и проходит.
- [ ] **Step 5: `scripts/gen-types.sh`**, `src/lib/xp.ts` с типами `LeagueCode = 'bronze'|'silver'|'gold'|'platinum'|'diamond'|'legend'`, `XpCatalog`, `MyXp`, `TravellerXp` и функциями `fetchMyXp()`, `fetchTravellerXp(userId)`, `fetchXpCatalog()`; флаги в `ROLLOUT_FLAGS`; `docs/xp.md`.
- [ ] **Step 6: Закрыть задачу** по разделу «Как закрывается задача». В PR — напоминание владельцу применить миграцию до слияния: от неё зависит волна 2.

### Task 2: Карта Кыргызстана

ТЗ: 8.1, 8.4 (карта, лицензия), 8.6.

**Files:**

- Create: `src/lib/battleMap.ts`, `src/components/battle/KyrgyzstanMap.tsx`, `e2e/battle-map.spec.ts` (страница-витрина только в dev или тест компонента — как принято в репозитории), `docs/battle-map.md` (источник, лицензия, как упрощали)
- Modify: страница «О сайте» / подвал — подпись источника карты, если лицензия требует атрибуции на сайте

**Interfaces — Produces:**

- `export type BattleRegionCode = 'bishkek' | 'osh_city' | 'chui' | 'issyk_kul' | 'naryn' | 'talas' | 'jalal_abad' | 'osh' | 'batken'`
- `export const BATTLE_MAP: { viewBox: string; regions: { code: BattleRegionCode; d: string; label: [number, number] }[] }` — 9 фигур; Бишкек и Ош (город) — заметные кружки/вставки поверх областей, чтобы на них можно было нажать на 360 px.
- `export const BATTLE_REGION_NAMES: Record<BattleRegionCode, { ru: string; en: string; ky: string }>`
- `<KyrgyzstanMap fills?: Partial<Record<BattleRegionCode, string>> labels?: Partial<Record<BattleRegionCode, string>> selected?: BattleRegionCode onSelect?: (code) => void highlight?: BattleRegionCode className?: string />` — доступная (кнопки с `aria-label`, управление с клавиатуры), цвета только из токенов темы.

- [ ] **Step 1: e2e падает** — на 360×740 все 9 областей видны и нажимаются (`onSelect` получает код), у каждой `aria-label` на текущем языке, в тёмной теме контуры видны; на 1280 карта не шире контейнера.
- [ ] **Step 2: Контуры** из открытых данных (geoBoundaries ADM1, CC BY 4.0, или OSM, ODbL), упрощённые до ≤ 40 КБ для всего `BATTLE_MAP`; файл источника не коммитить, в `docs/battle-map.md` — источник, лицензия, команда упрощения.
- [ ] **Step 3: Компонент** и подпись лицензии.
- [ ] **Step 4: e2e проходит** в Chromium и WebKit; спек — в `e2e/webkit-specs.txt`.
- [ ] **Step 5: Закрыть задачу.**

### Task 3: Картинки «поделиться» и окно «Поделиться»

ТЗ: 12.1, 12.2 (кнопки), 8.5 (картинка итогов), 9.3.

**Files:**

- Create: `src/lib/xpImage.ts`, `src/components/xp/ShareSheet.tsx`, `src/lib/xpImage.test.ts` (или юнит-тест по принятому в репозитории способу), `e2e/xp-share.spec.ts`
- Reuse: приёмы `src/lib/quizImage.ts`; QR — тот же способ, что на странице «Друзья» (не новая библиотека, если уже есть)

**Interfaces — Produces:**

- `export type XpImageFormat = 'story' | 'post' | 'og'` — 1080×1920, 1080×1080, 1200×630.
- `drawAchievementImage(o: { format; lang; code: string; name: string; shareText: string; rarity; nick: string; league: LeagueCode; inviteUrl: string }): Promise<Blob>`
- `drawLeagueImage(o: { format; lang; league: LeagueCode; leagueName: string; total: number; nextThreshold: number | null; nick; inviteUrl }): Promise<Blob>`
- `drawBattleImage(o: { format; lang; regionCode: string; regionName: string; place: number; seasonName: string; nick; inviteUrl; map?: { viewBox: string; regions: { code: string; d: string }[] } }): Promise<Blob>`
- `drawSeasonResultImage(o: { format; lang; seasonName: string; places: { regionName: string; points: number }[]; map? }): Promise<Blob>`
- `<ShareSheet open onOpenChange title text url files?: () => Promise<File[]> analytics: { type: string } />` — «Поделиться» (Web Share API с файлом, если умеет), «Скачать», «Копировать ссылку», Telegram, WhatsApp; событие аналитики `xp_share` с `type` и `channel`.
- Цвета лиг берутся из токенов задачи 4; пока их нет в `main` — из временной таблицы в `xpImage.ts` с пометкой заменить (задача 4 заменяет).

- [ ] **Step 1: Тест падает** — каждая функция для каждого формата даёт PNG нужного размера; длинный ник (40 символов) и длинное кыргызское название не выходят за поля (проверка ширины текста через `measureText`); на каждой картинке логотип, `tourricon.com/battle` и QR.
- [ ] **Step 2: e2e падает** — `ShareSheet`: в браузере без Web Share видны «Скачать» и «Копировать ссылку», копирование кладёт URL, ссылки Telegram/WhatsApp содержат URL и текст.
- [ ] **Step 3: Реализация.**
- [ ] **Step 4: Тесты проходят** в Chromium и WebKit (Web Share и canvas в iPhone).
- [ ] **Step 5: Закрыть задачу.**

### Task 4: Лиги и значки достижений — токены и компоненты

ТЗ: 6 (цвета, где видны), 7 (редкость, иконки), 9.1–9.2 (рамка, прогресс), 10.3.

**Files:**

- Modify: файл токенов темы (светлая и тёмная): `--league-bronze`, `--league-silver`, `--league-gold`, `--league-platinum`, `--league-diamond`, `--league-legend` (+ `-fg` для текста на бейдже)
- Create: `src/lib/leagues.ts`, `src/components/xp/LeagueBadge.tsx`, `src/components/xp/LeagueAvatarFrame.tsx`, `src/components/xp/XpProgress.tsx`, `src/components/xp/AchievementBadge.tsx`, `src/components/xp/achievementIcons.tsx` (24 SVG-иконки), `e2e/xp-components.spec.ts`

**Interfaces — Produces:**

- `export type LeagueCode` (тот же союз, что в `src/lib/xp.ts` задачи 1; если задача 1 ещё не слита — объявить здесь, задача 1 при слиянии импортирует отсюда, одно определение).
- `export type LeagueDef = { code: LeagueCode; sort: number; threshold: number }`
- `leagueFor(total: number, leagues: LeagueDef[]): LeagueDef`
- `leagueProgress(total: number, leagues: LeagueDef[]): { current: LeagueDef; next: LeagueDef | null; toNext: number; ratio: number }` — `ratio` 0…1, у последней лиги `next = null, ratio = 1`.
- `leagueColorVar(code: LeagueCode): string` → `var(--league-<code>)`.
- `<LeagueBadge league size?: 'sm'|'md' showName? />`, `<LeagueAvatarFrame league size>{avatar}</LeagueAvatarFrame>`, `<XpProgress total leagues />`, `<AchievementBadge code rarity locked? size? title />`.

- [ ] **Step 1: Юнит-тест `leagues`** — `leagueFor(0)` → bronze, `299` → bronze, `300` → silver, `10000` → legend; `leagueProgress(1420)` → current gold, next platinum, `toNext 1080`; `leagueProgress(12000).next === null`.
- [ ] **Step 2: e2e падает** — витрина компонентов: контраст текста бейджа к фону ≥ 4.5:1 для каждой лиги в обеих темах (вычислить из стилей), `locked` значок — силуэт с условием в `title`, рамка не меняет размер аватара.
- [ ] **Step 3: Реализация**, иконки в стиле дизайн-системы сайта.
- [ ] **Step 4: Тесты проходят** в Chromium и WebKit.
- [ ] **Step 5: Закрыть задачу.**

### Task 5: Опыт за туры, отзывы, конкурсы; достижения; опыт задним числом

ТЗ: 5.1, 7 (условия по турам, отзывам, конкурсам, поездкам вместе), 13, 18 (решения владельца).

**Files:**

- Create: `supabase/migrations/20261207100000_cc_xp_auto.sql`, `supabase/tests/cc_xp_auto_test.sql`, `e2e/xp-auto.spec.ts`
- Modify: письмо/Telegram организатору о «турист отметил тур состоявшимся» с кнопкой «Оспорить» (существующие каналы уведомлений заявок), кабинет организатора — кнопка «Оспорить» в заявке

**Interfaces:**

- Consumes: `xp_award`, `xp_reverse_source`, `xp_unlock_achievement`, `xp_rules`, `xp_place_tags` (задача 1).
- Produces: `xp_booking_completions(booking_id pk, marked_by_role text check in ('organizer','tourist','admin'), marked_at timestamptz, award_after timestamptz, disputed_at timestamptz null, awarded_at timestamptz null)`; `organizer_xp_dispute(p_booking_id uuid, p_note text) returns void`; задание pg_cron `xp-award-due` (раз в час); `xp_backfill() returns jsonb` (только админ, идемпотентна, `quiet`); правило `rule_code` для каждого источника — коды из таблицы 5.1.

Правила (ТЗ 5.1 и 18):

- Кто отметил `completed` — фиксирует новый триггер на смену статуса (по `auth.uid()`: организатор тура, турист заявки, админ через `admin_change_booking_status`). Организатор/админ — опыт сразу; турист — `award_after = marked_at + 7 days`, организатору уведомление; оспорил до срока — опыта нет. Защищённые функции заявок не меняются: только новые триггеры.
- Опыт получают турист заявки и каждый участник поездки вместе (`group_trips`), никогда — организатор этого тура; собирающий поездку — ещё `group_trip` +30 и достижение `group_leader`.
- `tour_multiday`: тур длится 2+ дня — как каталог это хранит (`duration_hours`, формат), решает строитель, записать в `docs/xp.md`.
- `tour_altitude` по максимуму `locations.altitude` мест тура; `new_region` — по 7 областям через `battle_regions.region_id → regions` (таблица из задачи 1; тур в регионе без связи — без бонуса).
- Туры «Вокруг света»: `tour_completed`, `tour_multiday` и счёт туров — да; `tour_altitude`, `new_region`, `regions_*`, `issyk_kul`, `son_kul`, `alt_*` — нет.
- Заявка ушла из `completed` или удалена — `xp_reverse_source('booking', id)`; ещё не начисленный опыт по отметке туриста — отменяется.
- `review` 30: отзыв к пройденному туру от 60 символов; скрыт модерацией — снять; показан снова — вернуть.
- Конкурсы: только чтение итогов и статусов работ, защищённые функции конкурсов не меняются (триггер на их таблицы или сверка заданием — выбрать и описать).
- Достижения: `first_tour`, `tours_5`, `tours_20`, `regions_3`, `regions_all`, `issyk_kul`, `son_kul` (по `xp_place_tags`), `alt_3000/4000/5000`, `winter` (тур в декабре–феврале по Бишкеку), `tent` (многодневный тур), `reviewer`, `photographer`, `champion`, `group_leader`.
- `xp_backfill()`: всё выше задним числом, `quiet = true`, отметки туриста старше 7 дней — засчитать, свежие — поставить в очередь со своим сроком; повторный вызов ничего не меняет.

- [ ] **Step 1: SQL-тест падает** — утверждения: организатор отметил → +100 (+50 многодневный, +100 при 4100 м, +50 новая область) сразу; турист отметил → 0, через 7 дней задание → +100; оспорено → 0 навсегда; `completed → accepted → completed` → итог как после одного раза; удаление заявки → итог 0; поездка вместе на 3 человек → каждому, собирающему ещё +30; организатор как турист своего тура → 0; тур за границей → 100 без бонусов области/высоты; отзыв 59 символов → 0, 60 → +30, скрыт → снято; `xp_backfill()` дважды → одинаковый итог, событий не `quiet` нет.
- [ ] **Step 2: Запустить — падает.**
- [ ] **Step 3: Миграция.**
- [ ] **Step 4: SQL-тесты проходят**; e2e: организатор отмечает тур в кабинете → у туриста в `get_my_xp` +100 и `first_tour`; турист отмечает → организатор видит «Оспорить».
- [ ] **Step 5: Закрыть задачу.** В PR — что владелец запускает `xp_backfill()` после применения миграции (раздел 13).

### Task 6: Заявки на походы и их модерация

ТЗ: 5.2, 7 (достижения по заявкам), 9.3 («Мои заявки»), 9.4, 11.1 (очередь, «взять в работу», счётчик), 11.4.

**Files:**

- Create: `supabase/migrations/20261207110000_cc_xp_claims.sql`, `supabase/tests/cc_xp_claims_test.sql`, маршруты `/account/xp/claims` (список) и `/account/xp/claim` (форма) с en-вариантами по принятой схеме маршрутов, `/admin/xp/claims` (очередь), `src/lib/xpClaims.ts`, `e2e/xp-claims.spec.ts`
- Modify: `moderator_queue_counts` — новая миграция `drop function` + создать заново с прежними полями и новым `xp_claims`, права заново; сводка модератора показывает счётчик

**Interfaces:**

- Consumes: `xp_claims`, `xp_claim_photos`, `xp_restrictions`, `xp_award`, `xp_reverse`, `xp_unlock_achievement`, `xp_place_tags`, `xp_events`, флаг `xp_claims` (задача 1).
- Produces: `submit_xp_claim(p_kind text, p_location_id uuid, p_place_text text, p_region_code text, p_hike_date date, p_altitude int, p_days int, p_description text, p_photos jsonb) returns uuid`; `add_xp_claim_info(p_claim uuid, p_text text, p_photos jsonb) returns void` (один раз); `my_xp_claims() returns setof …` (без `staff_comment`); `staff_xp_claims_queue(p_status text default 'pending') returns setof …`; `staff_claim_xp_claim(p_claim uuid) returns void`; `staff_decide_xp_claim(p_claim uuid, p_decision text check in ('approve','reject','request_info'), p_xp int default null, p_reason_code text default null, p_comment text default null) returns void`.

Правила: опыт по высоте/типу (40/80/150/300, +60 многодневный 3+ дня, +40 зимний декабрь–февраль), модератор правит в пределах ±50%; лимиты 5 в неделю и 3 на рассмотрении; одно место раз в год; дата не старше 2 лет и не в будущем; одинаковый `sha256` фото среди всех заявок — отказ при подаче; аккаунт младше 7 дней или без подтверждённой почты/Telegram — нельзя; `claims_banned_until` — нельзя; модератор не решает свою заявку; решение под `for update`, второе решение — ошибка «уже решено». Одобрение: `xp_award(source 'claim')`, достижения `son_kul`, `issyk_kul`, `lenin_peak`, `alt_*`, `tent`, `winter` по заявке; `xp_events` `claim_decided`. Фото — приватное хранилище, видят владелец и персонал; EXIF (дата, координаты) читается в браузере при загрузке и показывается модератору как подсказка.

- [ ] **Step 1: SQL-тест падает** — утверждения: 6-я заявка за неделю → ошибка; 4-я на рассмотрении → ошибка; дата завтра/3 года назад → ошибка; повтор фото → ошибка; аккаунт 6 дней → ошибка; модератор одобряет 4100 м → +150 и `alt_4000`; правка 300 при базе 150 → ошибка (больше +50%); два решения подряд → второе ошибка; своя заявка → ошибка; путешественник не видит `staff_comment` в `my_xp_claims`; зимний поход 1 декабря и 29 февраля → +40, 1 марта → нет; `moderator_queue_counts()` возвращает прежние поля и `xp_claims`.
- [ ] **Step 2: Запустить — падает.**
- [ ] **Step 3: Миграция и функции.**
- [ ] **Step 4: Интерфейс**: форма (предупреждение о фальшивых заявках), список своих заявок, очередь с «Взять в работу», фото, EXIF, похожими заявками человека и историей решений. e2e: подача → очередь → одобрение → опыт и уведомление-событие; отказ с причиной виден путешественнику без внутреннего комментария. Форма — в WebKit (загрузка фото на iPhone).
- [ ] **Step 5: Закрыть задачу.**

### Task 7: Персонал — журнал, ручной опыт, настройки, сводка

ТЗ: 5.3, 11.1 (карточка пользователя), 11.2, 11.3 (кроме сезонов), 11.4.

**Files:**

- Create: `supabase/migrations/20261207120000_cc_xp_admin.sql`, `supabase/tests/cc_xp_admin_test.sql`, маршруты `/admin/xp/ledger`, `/admin/xp/settings`, `/admin/xp` (сводка), блок «Опыт» в карточке пользователя (`staff_user_card` не переопределять — свой запрос `staff_xp_user`), `src/lib/xpAdmin.ts`, `e2e/xp-admin.spec.ts`
- Modify: меню урезанной админки модератора и админки (`docs/moderators.md` — что видит модератор)

**Interfaces:**

- Consumes: `staff_xp_adjust`, `staff_xp_reverse`, `staff_xp_ledger`, `staff_xp_restrict`, таблицы правил/лиг/достижений (задача 1).
- Produces: `staff_xp_user(p_user uuid) returns jsonb` (итог, лига, ограничения, последние 20 строк журнала); `admin_xp_save_rules(p_rules jsonb)`, `admin_xp_save_leagues(p_leagues jsonb)`, `admin_xp_save_achievements(p_items jsonb)` (вкл/выкл, бонус, тексты — не условие), `admin_xp_summary() returns jsonb` (участники по областям — когда есть задача 8, иначе пусто; начисления за неделю; очередь; топ модераторов по решениям) — только админ, `log_admin_action`.

Правила: смена порогов лиг не пересчитывает прошлые начисления, но лига каждого пересчитывается по текущему итогу (одна функция, без уведомлений `league_down` массово — `quiet`); пороги строго возрастают, у `bronze` порог 0.

- [ ] **Step 1: SQL-тест падает** — модератор не может `admin_xp_save_*`; порог `silver` 0 или убывающие пороги → ошибка; после снижения порога `gold` до 900 человек с 950 — `gold`, событие `quiet`; `staff_xp_user` гостю/путешественнику — ошибка прав.
- [ ] **Step 2: Запустить — падает.**
- [ ] **Step 3: Миграция.**
- [ ] **Step 4: Интерфейс** журнала (фильтры: человек, источник, кто, период; «отменено»), кнопки «Начислить»/«Снять»/«Отменить» с причиной из списка и комментарием, «Закрыть доступ к батлу/заявкам» на срок, настройки, сводка. e2e: модератор начисляет 200 → строка в журнале и в общем журнале админки; 600 → понятная ошибка предела; админ отменяет → итог вернулся.
- [ ] **Step 5: Закрыть задачу.**

### Task 8: Батл — участники, сезоны, очки, `/battle`

ТЗ: 8 целиком, 7 (`battle_join`, `pioneer`, `season_*`, `region_winner`), 11.3 (сезоны), 12.2 (превью `/battle`), 15 (кэш, 1 запрос).

**Files:**

- Create: `supabase/migrations/20261207130000_cc_battle.sql`, `supabase/tests/cc_battle_test.sql`, маршрут `/battle` (+ en, и ky, если у сайта есть ky-маршруты), `/admin/xp/seasons`, `src/lib/battle.ts`, `src/components/battle/*`, `e2e/battle.spec.ts`, `docs/battle.md`
- Modify: `e2e/webkit-specs.txt` (+ `battle.spec.ts`), `sitemap`/SEO страницы `/battle`

**Interfaces:**

- Consumes: `xp_ledger` (триггер), `battle_regions`, `xp_unlock_achievement`, `xp_events`, `xp_restrictions`, флаг `battle` (задача 1); `BATTLE_MAP`, `KyrgyzstanMap`, `BattleRegionCode` (задача 2); `drawBattleImage`, `drawSeasonResultImage`, `ShareSheet` (задача 3); `LeagueBadge` (задача 4).
- Produces: таблицы раздела 14 (`battle_regions` уже есть из задачи 1; новые — `battle_participants`, `battle_seasons`, `battle_season_points`, `battle_season_results`); `battle_join(p_region text, p_city text, p_show_city bool, p_show_in_ranking bool) returns void`; `battle_change_region(p_region text)` (раз в сезон, очки остаются прежней области); `battle_leave()`; `battle_update_visibility(p_show_city bool, p_show_in_ranking bool)`; `get_battle(p_season_id uuid default null, p_region text default null) returns jsonb` — сезон, 9 областей (очки, место, участников, в среднем), топ (50 или область), «я» для вошедшего; скрытые — «Скрытый участник» без ника; город — только при `show_city`; `admin_battle_save_season(…)`, `admin_battle_recalc_season(p_season uuid)` (в течение 7 дней после конца); задание pg_cron `battle-close-seasons` (раз в час).

Правила: очки сезона — триггер на вставку в `xp_ledger`: если человек участник, у сезона статус `active`, строка создана в датах сезона и после `joined_at` в этом сезоне — прибавить `amount` (включая минусы и отмены) к области, за которую он сейчас играет, не ниже 0; строки достижений `season_top10`, `season_champion`, `region_winner` не идут. Очки области — сумма 50 лучших (число — настройка админа). Ничья — раньше набравшая. Закрытие: `battle_season_results`, достижения итогов, `xp_events` `season_result`. `pioneer` — первые 100 участников. `battle_banned_until` — нельзя выйти на батл, очки не идут. Нужен ник. Меньше 3 участников у области — «Стань первым за {область}». `get_battle` — один запрос на просмотр, на сервере `serverCached` (`src/lib/serverCache.ts`) на 60 с для гостя.

- [ ] **Step 1: SQL-тест падает** — утверждения: начисление до выхода на батл не идёт в очки; после — идёт; снятие модератором уменьшает очки, не ниже 0; строка ровно в `ends_at` — по правилу «в датах сезона» (полуинтервал `[starts_at, ends_at)`); смена области второй раз за сезон → ошибка, очки остались у прежней; область из 60 участников считает 50 лучших; ничья — раньше набравшая; закрытие сезона создаёт итоги и достижения один раз (повтор задания ничего не меняет); пересчёт на 8-й день → ошибка; гость в `get_battle` не видит ника скрытого и города без согласия; забаненный не может `battle_join`.
- [ ] **Step 2: Запустить — падает.**
- [ ] **Step 3: Миграция.**
- [ ] **Step 4: Страница `/battle`** по эскизу 8.4: карта (цвет = место, подпись = очки), рейтинг областей, «моя область», «Лучшие: все / моя область», выход на батл (ник → область/город → видимость → согласие), «Поделиться» (картинка батла), прошлые сезоны; гость — призыв войти; превью Open Graph с лидером сезона; `/admin/xp/seasons` с кнопкой «Скачать» итоги. e2e на 360 px и 1280, светлая/тёмная, ru/en; Chromium и WebKit.
- [ ] **Step 5: Закрыть задачу.**

### Task 9: Путешественник — бейдж на главной, профиль, `/account/xp`

ТЗ: 6 (где виден цвет), 9.1–9.3, 6 («Новая лига: поздравление при следующем входе»).

**Files:**

- Create: `src/components/xp/HomeXpCard.tsx`, `src/components/xp/LeagueUpDialog.tsx`, маршрут `/account/xp` (+ en), `e2e/xp-traveller.spec.ts`
- Modify: главная (карточка над лентой, место зарезервировано), профиль `/u/<ник>` (рамка, лига и XP в шапке, счётчик «XP», раздел «Достижения» с приватностью), рамка лиги в отзывах, чатах заявки и друзей, списке друзей, значок лиги и «Опытный турист» (Золото+) у имени в заявке у организатора, меню кабинета

**Interfaces:**

- Consumes: `get_my_xp`, `get_traveller_xp`, `get_xp_catalog`, `mark_xp_events_seen`, флаг `battle` (задача 1); `LeagueBadge`, `LeagueAvatarFrame`, `XpProgress`, `AchievementBadge`, `leagueProgress` (задача 4); `drawAchievementImage`, `drawLeagueImage`, `ShareSheet` (задача 3); `get_battle` (задача 8, если слита — иначе строка «Выйди на батл» без места).
- Produces: `/account/xp` со ссылкой «Мои заявки на походы» → `/account/xp/claims` (задача 6) при флаге `xp_claims` и местом под блок «Мои награды» (`<MyRewards />` добавит задача 10).

Правила: путешественник никогда не видит журнал; гость — промо-карточка «Собирай опыт, открывай скидки» → `/battle`; карточка не сдвигает раскладку (резерв высоты, проверка CLS); всё за флагом `battle`; поздравление с новой лигой/достижением — по `unseen_events`, один раз, с картинкой для сторис; событие аналитики `league_up`/`achievement_unlocked` при показе.

- [ ] **Step 1: e2e падает** — у вошедшего с 1420 XP: на главной «Золото · 1 420 XP», «до Платины 1 080 XP»; гость — промо; сдвиг раскладки главной < 0.1; профиль друга с достижениями «только я» — без раздела; поздравление показывается один раз; на `/account/xp` таблица лиг с «ты здесь» и «Как заработать» из `get_xp_catalog`; флаг `off` — ничего не видно.
- [ ] **Step 2: Реализация.**
- [ ] **Step 3: e2e проходит** в Chromium и WebKit (главная и профиль — в Telegram Mini App), спек в `e2e/webkit-specs.txt`.
- [ ] **Step 4: Закрыть задачу.**

### Task 10: Награды — eSIM и скидки организаторов

ТЗ: 6 (eSIM по лигам), 10.1, 10.2, флаг `league_discounts`.

**Files:**

- Create: `supabase/migrations/20261207150000_cc_xp_rewards.sql`, `supabase/tests/cc_xp_rewards_test.sql`, `src/components/xp/MyRewards.tsx`, кабинет организатора «Скидки по лигам», `e2e/xp-rewards.spec.ts`
- Modify: создание заказа eSIM (скидка лиги в заказе, «−5% · Золото» в оформлении и админке eSIM, переключатель в админке), страница тура («−7% для Золота и выше», своя цена для вошедшего нужной лиги), создание заявки (снимок), заявка у организатора, письмо и Telegram организатору, `/account/xp` (вставить `<MyRewards />`)

**Interfaces:**

- Consumes: `traveller_xp.league_code`, `xp_leagues.perks.esim_percent`, флаг `league_discounts` (задача 1); `LeagueBadge` (задача 4).
- Produces: `organizer_league_discounts(id, organizer_id, tour_id null, min_league text, percent int check (percent between 1 and 30), created_at)`; `bookings.league_discount jsonb` — `{lines:[{user_id, league, percent, price_kgs, discounted_kgs}], total_kgs, total_discounted_kgs}`; `organizer_save_league_discount(...)`, `organizer_delete_league_discount(p_id)`; `get_tour_league_discount(p_tour uuid) returns jsonb` (доступно гостю: минимальная лига и процент).

Правила: eSIM — процент по текущей лиге при создании заказа, фиксируется в заказе; с другими акциями eSIM не суммируется — большая. Снимок в заявке при создании: цена `tours.price_kgs` за человека; в поездке вместе — строка на каждого участника по его лиге; скидка для тура важнее скидки «для всех туров» организатора; изменение скидки — только для новых заявок; снимок не меняется после создания. Организатор видит «Скидка лиги Золото −7%: 9 300 сом вместо 10 000» в заявке, письме и Telegram.

- [ ] **Step 1: SQL-тест падает** — Золото, eSIM 1000 сом → заказ 950 и в заказе лига/процент; Бронза → 1000; переключатель выкл → 1000; скидка организатора «от Золота −7%», заявка Серебра → снимок пуст, Золота → 9 300 из 10 000; группа из Золота и Бронзы на 2 места по 10 000 → 19 300; изменение скидки после заявки — снимок прежний; организатор не может сохранить 31% или скидку на чужой тур.
- [ ] **Step 2: Запустить — падает.**
- [ ] **Step 3: Миграция и изменения eSIM/заявок** — только новыми функциями/триггерами, защищённые функции не менять (если создание заказа или заявки защищено — снимок через новый триггер).
- [ ] **Step 4: Интерфейс** и e2e: организатор включает скидку → цена на странице тура у Золота, снимок в заявке, текст в письме/Telegram (через `runNotify`); eSIM-оформление показывает «−5% · Золото».
- [ ] **Step 5: Закрыть задачу.**

### Task 11: Приглашения, уведомления, страница достижения

ТЗ: 5.4, 7 (`inviter`), 12.2 (страница и превью), 12.3, 15 (`app_errors`, пульт здоровья).

**Files:**

- Create: `supabase/migrations/20261207160000_cc_xp_invites_notify.sql`, `supabase/tests/cc_xp_invites_notify_test.sql`, маршрут `/u/<ник>/a/<код>` с превью Open Graph 1200×630, `e2e/xp-invites.spec.ts`, `e2e/xp-notify.spec.ts`
- Modify: страница «Друзья» (ссылка-приглашение и QR), вход/регистрация (запомнить `ref` до конца регистрации), настройки уведомлений (переключатель «Батл и опыт»), доставка в колокольчик (`social_notifications`), Telegram (`telegram_social_notifications`) и push (`docs/push.md`), пульт `/admin/health` (очередь `xp_events`)

**Interfaces:**

- Consumes: `xp_events`, `xp_award`, `xp_unlock_achievement`, `get_traveller_xp`, приватность достижений (задача 1); `drawAchievementImage` (задача 3); `AchievementBadge` (задача 4).
- Produces: `profiles.invited_by uuid null`; `set_invited_by(p_nick text) returns boolean` — только сам себе, один раз, только в первые 24 ч после создания аккаунта, не себя; триггер на `xp_ledger` (первая строка `tour_completed` приглашённого) → `xp_award(inviter, 100, 'invite', invitee_id, 'friend_trip')`, не больше 10 в календарный месяц (Бишкек); `inviter` после 3; задание доставки `xp-events-deliver` (раз в 5 минут).

Правила: доставка по настройкам человека; `quiet` не доставляется; про батл (`battle_*`) — не чаще 1 в сутки на человека; ошибки доставки — в `app_errors`. Страница достижения видна, только если раздел «Достижения» человека открыт всем и достижение получено; иначе 404 без подробностей; превью рисует сервер — технология на выбор строителя под Cloudflare Workers (SVG → PNG на Worker или заранее нарисованные картинки достижений без ника), описать в `docs/xp.md`.

- [ ] **Step 1: SQL-тест падает** — `set_invited_by` второй раз → `false`; через 25 ч → `false`; на себя → `false`; приглашённый прошёл первый тур → пригласившему +100, второй тур → ничего; 11-й за месяц → ничего; 3 друга → `inviter`; `quiet`-события не доставляются; два события батла за сутки → доставлено одно.
- [ ] **Step 2: Запустить — падает.**
- [ ] **Step 3: Миграция.**
- [ ] **Step 4: Интерфейс** и e2e: переход по `/u/<ник>?ref=1` → регистрация → `invited_by` записан; достижение → колокольчик и Telegram (`runNotify`); выключенный переключатель — ничего; `/u/<ник>/a/first_tour` открыт всем — страница с кнопкой «Выйти на батл» и `og:image`; раздел «только я» — 404. Страница достижения — в WebKit.
- [ ] **Step 5: Закрыть задачу.**
