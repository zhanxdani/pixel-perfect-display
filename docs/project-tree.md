# Дерево проекта Tourricon

Главный вход в проект для нового человека и для следующего AI-агента. Отсюда видно, из чего состоит Tourricon, что с чем связано и где это лежит в коде. Подробные страницы по областям — в папке [project-tree](project-tree/).

Собрано 22 декабря 2026 по коду ветки `main`. Если дерево и код расходятся, верен код.

## С чего начать

| Вам нужно                           | Читайте                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------- |
| Понять проект целиком               | эту страницу до конца                                                                    |
| Увидеть его картинкой               | [карту продукта](images/product-mindmap.webp) и [карту стека](images/stack-mindmap.webp) |
| Поменять раздел сайта               | его карточку в [дереве продукта](#дерево-продукта), потом документ из строки «Подробно»  |
| Поменять базу                       | [базу данных](project-tree/database.md): таблицы по областям, права, «По шагам»          |
| Добавить новый раздел               | [Рецепт: новый раздел](#рецепт-новый-раздел)                                             |
| Прочитать документ из `docs/`       | сверьтесь со списком [«Где документы отстали от кода»](project-tree/stale-docs.md)       |
| Как устроены отели и как их открыть | [«Отели»](hotels.md), [план](hotels-plan.md)                                             |
| Узнать правила веток, миграций и PR | [AGENTS.md](../AGENTS.md) и [deploy.md](deploy.md)                                       |

## Tourricon за минуту

Маркетплейс туров по Кыргызстану и за границу. Турист находит тур и оставляет заявку, организатор отвечает, деньги человек платит организатору напрямую, не через сайт. Вокруг этого — чаты, друзья и поездки вместе, конкурсы, прокат снаряжения, партнёры, видеоуроки.

- **Сайт** [tourricon.com](https://tourricon.com): React 19 и TanStack Start, работает в Cloudflare Workers. Три языка: русский, английский, кыргызский.
- **База и фоновая работа:** Supabase хранит данные и файлы и пускает людей в аккаунт. Там же 11 фоновых программ (Edge-функций): они отправляют письма, сообщения бота и уведомления.
- **Приложения:** родные для iPhone (Swift) и Android (Kotlin). В магазинах их ещё нет. Тот же сайт открывается внутри Telegram.
- **`main` — это живой сайт.** Каждое слияние сразу выкладывается.

### Что открыто людям на 22 декабря 2026

Состояние живёт в базе. Флаги и «Снаряжение» включают в `/admin/switches`, прокат — в `/admin/shop`, продажу eSIM — в `/admin/esim`. То, что выключено в сборке, кнопкой не включить: нужен ключ и новая выкладка. По коду состояние не узнать: в миграциях все 14 флагов выключены.

| Состояние                | Что                                                                                                                                                                                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Открыто всем             | туры и заявки, чаты, друзья, конкурсы, квиз, «Снаряжение» с прокатом, партнёры, видеоуроки, погода и сезон (`weather_widget`), шаблоны ответов (`reply_templates`)                                                     |
| Только команде           | сравнение версий тура (`review_diff`), участники выезда (`participants_list`), статистика тура (`organizer_analytics`)                                                                                                 |
| Закрыто                  | батл и опыт (`battle`, `battle_nav`, `xp_claims`), скидки лиг (`league_discounts`), «Отели» (`hotels`: готовы, ждут запуска), статьи `/guides` (`hike_guides`), 3D-игры `/game` и `/game/otara` (`game`), продажа eSIM |
| Включено, но не работает | уведомления в браузере: флаг `web_push` открыт всем, но включить их человек не может — на сайте не задан ключ `VITE_VAPID_PUBLIC_KEY` ([как задать](push.md))                                                          |
| Выключено в сборке       | вход через WhatsApp (`VITE_WHATSAPP_LOGIN`), аналитика PostHog (`VITE_POSTHOG_KEY`)                                                                                                                                    |

## Как всё связано

```mermaid
flowchart LR
  person([Человек]) --> site[Сайт<br/>src/]
  person --> ios[iPhone<br/>ios/]
  person --> android[Android<br/>android/]
  person --> tg[Telegram<br/>Mini App и бот]
  tg --> site
  ios -. страница сайта внутри .-> site
  android -. страница сайта внутри .-> site
  site --> worker[Cloudflare Worker<br/>src/server.ts]
  worker --> db[(Postgres<br/>supabase/migrations)]
  site --> db
  ios --> db
  android --> db
  db --> queue[[Очереди в базе]]
  cron[pg_cron<br/>раз в минуту] --> edge
  queue --> edge[Edge-функции<br/>supabase/functions]
  edge --> out[Письма · Telegram · push · eSIM]
```

1. **Страница.** Адрес — это файл в `src/routes`. Сервер читает общие данные без входа, браузер дорисовывает личное.
2. **Действие.** Страница и приложения вызывают одну и ту же функцию базы (`rpc` из `src/lib/rpc.ts`). Функция сама проверяет, кто человек и можно ли ему.
3. **Событие.** Функция или триггер кладёт строку в очередь. Edge-функция забирает её и шлёт письмо, сообщение бота или push. Запускает её страница, а если страница закрыта — расписание раз в минуту.
4. **Решение команды.** Новое и изменённое ждёт в `/admin`, решение пишется в `admin_audit_log`.

## Дерево папок

```text
.
├── AGENTS.md                 правила изменений: ветки, миграции, проверки
├── README.md                 вход в репозиторий и картинки карт
├── roadmap.md                что осталось сделать руками
├── src/                      сайт
│   ├── server.ts             первый код запроса: переадресации, защита, ошибки
│   ├── routes/               страницы: файл = адрес; en.* и ky.* — языковые копии
│   ├── components/           экраны по разделам: tours, booking, organizer, shop, admin …
│   │   └── ui/               общие элементы (shadcn на Radix)
│   ├── lib/                  данные и правила: запросы к базе, вход, SEO, флаги (siteFlags.ts), роли команды (staff.ts)
│   ├── i18n/                 тексты: ru.ts — основа, en.ts и ky.ts; ошибки базы — errors.ts; юридические — legal/
│   ├── integrations/supabase клиент и types.ts (создаётся скриптом)
│   ├── hooks/ config/ types/ demo/ assets/
│   └── routeTree.gen.ts      создаётся сам
├── supabase/
│   ├── migrations/           вся новая история базы; применённые файлы не правят
│   ├── functions/            11 Edge-функций на Deno и общее в _shared/
│   ├── tests/                SQL-тесты
│   └── seed/                 демо-туры, запускают руками
├── drizzle/migrations/       старая история базы, только для чтения
├── ios/                      приложение iPhone: Tourricon/App, Core, Features/<раздел>; виджеты; тесты; Config
├── android/                  приложение Android: app/src/main/java/com/tourricon/app — app, core, features
├── e2e/                      тесты в браузере, run.sh поднимает свою базу; support/ — помощники и заглушки
├── public/                   картинки, демо-фото, sw.js, manifest, .well-known для приложений
├── scripts/                  типы базы, сверка миграций, карты и проверка этого дерева
├── docs/                     документы по разделам (на русском)
│   ├── project-tree/         подробные страницы дерева
│   ├── mindmaps/             данные двух карт
│   ├── images/ legal/ admin-redesign/
│   └── hotels-plan.md        план раздела «Отели»
├── .github/workflows/        проверки, выкладка сайта и функций, Android, WebKit по ночам
└── .claude/skills/           навык «Здоровье репозитория»
```

## Дерево продукта

Каждая строка ведёт на карточку раздела: что он делает, адреса, файлы, таблицы, функции, флаг, состояние в приложениях, документ и тесты.

### [Туры, заявки и кабинет организатора](project-tree/tours.md)

- **Найти тур**
  - [Каталог туров](project-tree/tours.md#каталог-туров) — `/tours` · поиск и фильтры
  - [Виды туров](project-tree/tours.md#виды-туров) — один вид у тура · `/admin/references`
  - [Топ-выбор, 👍 и Популярное](project-tree/tours.md#топ-выбор--и-популярное) — золотые виды · отметки · счёт · `/admin/featured`
  - [«Вокруг света»](project-tree/tours.md#вокруг-света) — туры за границу · `/admin/world`
  - [Что ищут туристы](project-tree/tours.md#что-ищут-туристы) — запросы, на которые нет тура · `/organizer`
  - [Барашек-помощник](project-tree/tours.md#барашек-помощник) — чат по правилам, без ИИ
- **О туре**
  - [Страница тура](project-tree/tours.md#страница-тура) — описание · выезды · заявка · `/tours/$slug`
  - [Погода и сезон](project-tree/tours.md#погода-и-сезон) — MET Norway · 12 месяцев · `/api/weather/$place`
  - [Написать в WhatsApp](project-tree/tours.md#написать-в-whatsapp) — ссылка wa.me с готовым текстом · `/tours/$slug`
  - [Отзывы](project-tree/tours.md#отзывы) — после состоявшейся поездки · `/account/reviews`
  - [Страница организатора](project-tree/tours.md#страница-организатора) — `/organizers/<адрес>`
- **Заявка**
  - [Заявка на тур](project-tree/tours.md#заявка-на-тур) — выезд · своя дата · с друзьями · `/tours/$slug`
  - [Запись на выезд](project-tree/tours.md#запись-на-выезд) — дата и свободные места · `/tours/$slug`
  - [«Другая дата»](project-tree/tours.md#другая-дата) — желаемая дата туриста · `/tours/$slug`
  - [Поехать с друзьями](project-tree/tours.md#поехать-с-друзьями) — одна заявка на всех · `/trips/$code`
  - [Лист ожидания](project-tree/tours.md#лист-ожидания) — сообщить, если освободится · `/tours/$slug`
  - [Состояния заявки](project-tree/tours.md#состояния-заявки) — пять состояний
  - [Мои заявки](project-tree/tours.md#мои-заявки) — `/account/bookings`
  - [Чат по заявке](project-tree/tours.md#чат-по-заявке) — турист и организатор
  - [Письма о заявках](project-tree/tours.md#письма-о-заявках) — очередь → Resend
- **Работа организатора**
  - [Стать организатором](project-tree/tours.md#стать-организатором) — анкета и профиль · `/organizer/onboarding`
  - [Кабинет организатора](project-tree/tours.md#кабинет-организатора) — `/organizer`
  - [Мастер создания тура](project-tree/tours.md#мастер-создания-тура) — шесть шагов · `/organizer/tours`
  - [Переводы тура](project-tree/tours.md#переводы-тура) — вкладка на каждый язык
  - [Проверка и публикация](project-tree/tours.md#проверка-и-публикация) — не опубликован → на сайте · `/admin/moderation`
  - [Выезды и места](project-tree/tours.md#выезды-и-места) — даты группового тура · `/organizer/tours/$tourId/departures`
  - [Участники выезда](project-tree/tours.md#участники-выезда) — список для гида · `/organizer/tours/$tourId/departures/$departureId`
  - [Отметка по билету](project-tree/tours.md#отметка-по-билету) — `/checkin/<id заявки>`
  - [Заявки на туры](project-tree/tours.md#заявки-на-туры) — ответ в кабинете или в Telegram · `/organizer/bookings`
  - [Шаблоны ответов](project-tree/tours.md#шаблоны-ответов) — готовые тексты для чата · `/organizer/templates`
  - [Статистика тура](project-tree/tours.md#статистика-тура) — 7, 30 или 90 дней · `/organizer/tours/$tourId/stats`
  - [Скидки по лигам](project-tree/tours.md#скидки-по-лигам) — скидка опытным туристам · `/organizer/discounts`
  - [Тариф](project-tree/tours.md#тариф) — бесплатно · ранний доступ · `/organizer/plan`
  - [Корзина](project-tree/tours.md#корзина) — 14 дней на возврат · `/admin/trash`

### [Сервисы вокруг поездки](project-tree/services.md)

- **Прокат и продажа вещей**
  - [«Снаряжение»](project-tree/services.md#снаряжение) — прокат и продажа вещей · `/shop`
  - [Заявка в магазин](project-tree/services.md#заявка-в-магазин) — прокат на даты или покупка · `/shop/$seller/$item`
  - [Стать продавцом](project-tree/services.md#стать-продавцом) — анкета с документом · `/shop/sell`
  - [«Мой магазин»](project-tree/services.md#мой-магазин) — кабинет магазина или проката · `/shop-cabinet`
  - [Отзывы о магазинах](project-tree/services.md#отзывы-о-магазинах) — рейтинг у продавца · `/shop/sellers/$slug`
  - [«Снаряжение» в админке](project-tree/services.md#снаряжение-в-админке) — заявки, проверка, удаление · `/admin/shop`
  - [Выключатели «Снаряжения»](project-tree/services.md#выключатели-снаряжения) — раздел и прокат · `/admin/switches`
- **Жильё**
  - [«Отели»](project-tree/services.md#отели) — готовы, ждут запуска · `/hotels` · [как работают](hotels.md)
  - [«Отельный бизнес»](project-tree/services.md#отельный-бизнес) — анкета и кабинет владельца · `/hotel-business`, `/hotel-cabinet`
  - [«Отели» в админке](project-tree/services.md#отели-в-админке) — проверка, заявки, владельцы · `/admin/hotels`
- **eSIM и билеты**
  - [eSIM Travel](project-tree/services.md#esim-travel) — интернет в поездке · `/esim`
  - [Выпуск eSIM](project-tree/services.md#выпуск-esim) — фоновая функция и письма
  - [eSIM в админке](project-tree/services.md#esim-в-админке) — оплата, возврат, настройки · `/admin/esim`
  - [Buy Tickets](project-tree/services.md#buy-tickets) — страница в разработке · `/tickets`
- **Партнёры, уроки, статьи**
  - [Партнёры](project-tree/services.md#партнёры) — лента под Hero и страницы · `/partners`
  - [«Сотрудничество»](project-tree/services.md#сотрудничество) — заявка «Стать партнёром» · `/partnership`
  - [Видеоуроки](project-tree/services.md#видеоуроки) — как пользоваться Tourricon · `/tutorials`
  - [Статьи «В походе»](project-tree/services.md#статьи-в-походе) — для приложений и `/guides`

### [Сообщество и игра](project-tree/community.md)

- **Люди и переписка**
  - [Кабинет путешественника](project-tree/community.md#кабинет-путешественника) — `/account`
  - [Друзья и лента](project-tree/community.md#друзья-и-лента) — `/account/friends`
  - [Профиль путешественника](project-tree/community.md#профиль-путешественника) — `/u/<ник>`
  - [Поездки вместе](project-tree/community.md#поездки-вместе) — `/trips/<код>`
  - [Колокольчик и уведомления](project-tree/community.md#колокольчик-и-уведомления) — `/account/notifications`
  - [Сообщения друзей](project-tree/community.md#сообщения-друзей) — один на один, только текст · `/account/messages`
  - [Переписка с командой](project-tree/community.md#переписка-с-командой) — золотая, одна на аккаунт · `/account/messages`
  - [Безопасность переписки](project-tree/community.md#безопасность-переписки) — предупреждения, жалобы, фильтр · `/admin/chat`
- **Конкурсы**
  - [Фотоконкурсы](project-tree/community.md#фотоконкурсы) — `/contests`
- **Опыт, лиги и батл**
  - [Опыт и лиги](project-tree/community.md#опыт-и-лиги) — XP, шесть лиг, `/account/xp`
  - [Достижения](project-tree/community.md#достижения) — 24 значка, `/u/<ник>/a/<код>`
  - [Заявки на походы](project-tree/community.md#заявки-на-походы) — опыт за поход без тура · `/account/xp/claims`
  - [Награды лиг](project-tree/community.md#награды-лиг) — скидка на eSIM и на туры · `/account/xp`
  - [Приглашения друзей](project-tree/community.md#приглашения-друзей) — ?ref=1, +100 XP · `/u/$username`
  - [Уведомления об опыте](project-tree/community.md#уведомления-об-опыте) — `xp_events`, раз в 5 минут · `/account/profile`
  - [Картинки «Поделиться»](project-tree/community.md#картинки-поделиться) — достижение, лига, батл, сезон · `/dev/xp-share`
  - [Опыт в админке](project-tree/community.md#опыт-в-админке) — `/admin/xp`
  - [Батл областей](project-tree/community.md#батл-областей) — `/battle`, сезоны
  - [Карта областей](project-tree/community.md#карта-областей) — 9 областей в SVG · `/battle`
  - [Паспорт путешественника](project-tree/community.md#паспорт-путешественника) — штампы, в приложениях
  - [«Галоп по джайлоо»](project-tree/community.md#галоп-по-джайлоо) — 3D-игра, очки идут в опыт · `/game`
  - [«Отара»](project-tree/community.md#отара) — 3D-игра в духе Agar.io, тот же опыт · `/game/otara`
- **Квиз и ссылки**
  - [Какой вы путешественник?](project-tree/community.md#какой-вы-путешественник) — `/quiz`, 5 вопросов
  - [Превью ссылок](project-tree/community.md#превью-ссылок) — `/admin/share`

### [Аккаунты, роли, вход и админка](project-tree/accounts.md)

- **Роли и права**
  - [Кто что может](project-tree/accounts.md#кто-что-может) — 7 ролей · права проверяет база
  - [Гость](project-tree/accounts.md#гость) — без аккаунта, только смотрит · `/login`
  - [Турист](project-tree/accounts.md#турист) — любой активный аккаунт · `/account`
  - [Организатор](project-tree/accounts.md#организатор) — профиль организатора · `/organizer`
  - [Продавец снаряжения](project-tree/accounts.md#продавец-снаряжения) — магазин после анкеты · `/shop/sell`
  - [Владелец жилья](project-tree/accounts.md#владелец-жилья) — «Отельный бизнес» после анкеты · `/hotel-business`
  - [Модератор](project-tree/accounts.md#модератор) — 14 разделов админки · `/admin`
  - [Администратор](project-tree/accounts.md#администратор) — все 32 раздела · `/admin`
  - [Режим аккаунта](project-tree/accounts.md#режим-аккаунта) — турист или организатор · `/account`
- **Вход и профиль**
  - [Вход и регистрация](project-tree/accounts.md#вход-и-регистрация) — почта · Google · Telegram · `/login`
  - [Вход через Google](project-tree/accounts.md#вход-через-google) — свой адрес возврата · `/auth/google`
  - [Вход через Telegram](project-tree/accounts.md#вход-через-telegram) — OIDC и Mini App · `/auth/telegram`
  - [Вход через WhatsApp](project-tree/accounts.md#вход-через-whatsapp) — на сайте «Скоро» · `/login`
  - [Вход через Apple](project-tree/accounts.md#вход-через-apple) — в приложении iPhone, ждёт настройки
  - [Расскажите о себе](project-tree/accounts.md#расскажите-о-себе) — имя, фамилия, ник, фото · `/account/complete`
  - [Удаление аккаунта](project-tree/accounts.md#удаление-аккаунта) — сам человек, если нет заявок · `/delete-account`
- **Модерация и админ-панель**
  - [Админ-панель: каркас](project-tree/accounts.md#админ-панель-каркас) — пульт, группы, вкладки · `/admin`
  - [Разделы админки](project-tree/accounts.md#разделы-админки) — 32 раздела: 14 М, 18 А · `/admin`
  - [Модерация](project-tree/accounts.md#модерация) — туры, отзывы, жалобы, люди · `/admin/moderation`
  - [Карточка пользователя](project-tree/accounts.md#карточка-пользователя) — история человека для команды · `/admin/users`
  - [Журнал действий](project-tree/accounts.md#журнал-действий) — кто что изменил · `/admin/log`
  - [Выключатели и флаги](project-tree/accounts.md#выключатели-и-флаги) — 4 выключателя, 14 флагов · `/admin/switches`
- **Работа системы**
  - [Здоровье системы](project-tree/accounts.md#здоровье-системы) — очереди, воркеры, ошибки · `/admin/health`
  - [Журнал ошибок сайта](project-tree/accounts.md#журнал-ошибок-сайта) — своя таблица, без Sentry
  - [Оповещения о сбоях](project-tree/accounts.md#оповещения-о-сбоях) — Telegram администраторам · `/admin/health`
  - [Воронка](project-tree/accounts.md#воронка) — просмотры → заявки → поездки · `/admin/funnel`
  - [Аудит репозитория](project-tree/accounts.md#аудит-репозитория) — по просьбе, последние PR

### [Сайт как программа](project-tree/site.md)

- **Что видит посетитель**
  - [Главная страница](project-tree/site.md#главная-страница) — /, /en, /ky
  - [Первый экран и «сторис» видов туров](project-tree/site.md#первый-экран-и-сторис-видов-туров) — фон, заголовок, поиск · `/admin/home`
  - [Карточка тура и карусели](project-tree/site.md#карточка-тура-и-карусели) — одна форма карточки везде · `/tours`
  - [Движение, бегущие строки, орнамент](project-tree/site.md#движение-бегущие-строки-орнамент) — анимации и их пределы
  - [Шапка и подвал](project-tree/site.md#шапка-и-подвал) — общее меню сайта
  - [Сайт как приложение](project-tree/site.md#сайт-как-приложение) — нижняя панель, установка
  - [Языки и валюты](project-tree/site.md#языки-и-валюты) — RU · EN · KY, шесть валют · `/en`
  - [«О нас»](project-tree/site.md#о-нас) — история, команда, планы · `/about`
  - [«Инвесторам» и короткие ссылки](project-tree/site.md#инвесторам-и-короткие-ссылки) — `/investors`, `/g`, `/i`
  - [Страницы для организаторов и партнёров](project-tree/site.md#страницы-для-организаторов-и-партнёров) — `/for-organizers`, `/partnership`
  - [Юридические страницы](project-tree/site.md#юридические-страницы) — политика, соглашение, удаление · `/privacy`
  - [Подпись «Дирижёр и оркестр AI-Agents»](project-tree/site.md#подпись-дирижёр-и-оркестр-ai-agents) — строка в подвале и ролик
  - [Билеты](project-tree/site.md#билеты) — страница-заглушка · `/tickets`
- **Поиск и аналитика**
  - [Поиск: SEO и карты сайта](project-tree/site.md#поиск-seo-и-карты-сайта) — один индекс и семь карт · `/sitemap.xml`
  - [Превью ссылки на сайт](project-tree/site.md#превью-ссылки-на-сайт) — картинка в мессенджерах · `/admin/share`
  - [Аналитика](project-tree/site.md#аналитика) — PostHog, сейчас без ключа
- **Код и сервер**
  - [Маршруты и загрузка страниц](project-tree/site.md#маршруты-и-загрузка-страниц) — 249 файлов, 242 адреса
  - [Оформление и общие элементы](project-tree/site.md#оформление-и-общие-элементы) — Tailwind 4, Radix, Manrope
  - [Вход сервера](project-tree/site.md#вход-сервера) — `src/server.ts`
  - [Память сервера](project-tree/site.md#память-сервера) — чтения до 60 секунд
  - [Адреса для программ](project-tree/site.md#адреса-для-программ) — `/api`/`*`
  - [Выключатели и выкатка функций](project-tree/site.md#выключатели-и-выкатка-функций) — 4 выключателя, 14 флагов · `/admin/switches`
  - [Ошибки страниц и старые вкладки](project-tree/site.md#ошибки-страниц-и-старые-вкладки) — после выкладки
  - [Переменные и секреты](project-tree/site.md#переменные-и-секреты) — сборка, воркер, функции
- **Сборка, проверки, выкладка**
  - [Сборка сайта](project-tree/site.md#сборка-сайта) — Bun 1.4.4, Vite 8.1.7
  - [Хостинг сайта](project-tree/site.md#хостинг-сайта) — Cloudflare, воркер tourricon
  - [Проверки перед слиянием](project-tree/site.md#проверки-перед-слиянием) — Checks на каждый PR
  - [Выкладка](project-tree/site.md#выкладка) — main — это живой сайт · `/api/health`
  - [Миграции и типы базы](project-tree/site.md#миграции-и-типы-базы) — 125 + 42 файла
  - [Тесты базы](project-tree/site.md#тесты-базы) — 118 файлов `*_test.sql`
  - [Тесты в браузере](project-tree/site.md#тесты-в-браузере) — 117 спеков Playwright
  - [Обновления пакетов](project-tree/site.md#обновления-пакетов) — раз в неделю
  - [Проверка здоровья репозитория](project-tree/site.md#проверка-здоровья-репозитория) — по просьбе владельца
- **Документы**
  - [Документы и карты проекта](project-tree/site.md#документы-и-карты-проекта) — 73 документа в docs
  - [План улучшений](project-tree/site.md#план-улучшений) — этапы 1–5 сделаны

### [База данных и Edge-функции](project-tree/database.md)

- **Как устроена база**
  - [База данных целиком](project-tree/database.md#база-данных-целиком) — 161 таблица, 991 функция
  - [Права доступа в базе](project-tree/database.md#права-доступа-в-базе) — revoke, RLS, `assert_*`
  - [Миграции и типы базы](project-tree/database.md#миграции-и-типы-базы) — 137 + 42 файла, 168 уникальных
  - [SQL-тесты](project-tree/database.md#sql-тесты) — 110 тестов и 1 проверка
  - [Задания по расписанию](project-tree/database.md#задания-по-расписанию) — 18 заданий `pg_cron`
  - [Файлы и корзина](project-tree/database.md#файлы-и-корзина) — 11 бакетов, стирание через 14 дней · `/admin/trash`
- **Таблицы по областям**
  - [Данные: аккаунты и вход](project-tree/database.md#данные-аккаунты-и-вход) — профиль, роли, способы входа
  - [Данные: организаторы](project-tree/database.md#данные-организаторы) — профиль, шаблоны, скидки
  - [Данные: туры](project-tree/database.md#данные-туры) — тур, программа, фото, статистика
  - [Данные: справочники](project-tree/database.md#данные-справочники) — виды туров, места, страны
  - [Данные: выезды и заявки](project-tree/database.md#данные-выезды-и-заявки) — даты, места, статусы, ожидание
  - [Данные: переписка](project-tree/database.md#данные-переписка) — три чата, жалобы, фильтр
  - [Данные: отзывы о турах](project-tree/database.md#данные-отзывы-о-турах) — отзыв, ответ, жалоба
  - [Данные: фотоконкурсы](project-tree/database.md#данные-фотоконкурсы) — работы, голоса, баллы, итоги
  - [Данные: снаряжение](project-tree/database.md#данные-снаряжение) — магазины, товары, заявки
  - [Данные: отели](project-tree/database.md#данные-отели) — объекты, места, цены, занятость, заявки
  - [Данные: eSIM](project-tree/database.md#данные-esim) — каталог, заказы, установка
  - [Данные: партнёры](project-tree/database.md#данные-партнёры) — логотипы и заявки партнёров
  - [Данные: друзья и поездки](project-tree/database.md#данные-друзья-и-поездки) — дружба, поездки вместе, лента
  - [Данные: опыт и батл](project-tree/database.md#данные-опыт-и-батл) — журнал опыта, лиги, сезоны
  - [Данные: билет и паспорт](project-tree/database.md#данные-билет-и-паспорт) — место сбора, билет, штампы
  - [Данные: уведомления](project-tree/database.md#данные-уведомления) — 8 очередей и колокольчик
  - [Данные: настройки сайта](project-tree/database.md#данные-настройки-сайта) — флаги, главная, «О нас»
  - [Данные: журнал команды](project-tree/database.md#данные-журнал-команды) — действия, правки, снимки туров · `/admin/log`
  - [Данные: ошибки и здоровье](project-tree/database.md#данные-ошибки-и-здоровье) — журнал ошибок, оповещения · `/admin/health`
- **Edge-функции**
  - [Edge-функции Supabase](project-tree/database.md#edge-функции-supabase) — 11 функций на Deno
  - [Функция booking-emails](project-tree/database.md#функция-booking-emails) — письма о заявках и турах
  - [Функция contest-emails](project-tree/database.md#функция-contest-emails) — письма фотоконкурсов
  - [Функция telegram-notify](project-tree/database.md#функция-telegram-notify) — сообщения бота и файлы корзины
  - [Функция telegram-webhook](project-tree/database.md#функция-telegram-webhook) — бот: команды и кнопки
  - [Функция telegram-auth](project-tree/database.md#функция-telegram-auth) — вход через Telegram
  - [Функция whatsapp-auth](project-tree/database.md#функция-whatsapp-auth) — вход через WhatsApp
  - [Функция apple-auth](project-tree/database.md#функция-apple-auth) — отзыв токенов Apple
  - [Функция esim-orders](project-tree/database.md#функция-esim-orders) — покупка eSIM у TransitPay
  - [Функция esim-installation](project-tree/database.md#функция-esim-installation) — данные установки покупателю
  - [Функция push-notify](project-tree/database.md#функция-push-notify) — Push в браузер и телефоны
  - [Функция wallet-pass](project-tree/database.md#функция-wallet-pass) — билет Apple Wallet

### [Приложение для iPhone](project-tree/ios.md)

- **Основа**
  - [Приложение для iPhone](project-tree/ios.md#приложение-для-iphone) — Swift · SwiftUI · iOS 17.4+
  - [Вкладки и маршруты iOS](project-tree/ios.md#вкладки-и-маршруты-ios) — 5 вкладок · Route · ссылки · `/tours/$slug`
  - [Страницы сайта внутри iOS](project-tree/ios.md#страницы-сайта-внутри-ios) — WebScreen · WKWebView · `/login`
  - [Вход и общая сессия iOS](project-tree/ios.md#вход-и-общая-сессия-ios) — связка ключей · мост с сайтом · `/login`
  - [Работа без сети на iPhone](project-tree/ios.md#работа-без-сети-на-iphone) — SwiftData · одна очередь
  - [Уведомления на iPhone](project-tree/ios.md#уведомления-на-iphone) — APNs · напоминания
  - [Вид и анимации iOS](project-tree/ios.md#вид-и-анимации-ios) — Liquid Glass · две темы
  - [Языки и тексты iOS](project-tree/ios.md#языки-и-тексты-ios) — RU · EN · KY · 16 таблиц
  - [Сборка и выпуск iOS](project-tree/ios.md#сборка-и-выпуск-ios) — только Xcode владельца
- **Экраны**
  - [Туры в iOS](project-tree/ios.md#туры-в-ios) — каталог · карта · заявка · `/tours`
  - [«В походе» в iOS](project-tree/ios.md#в-походе-в-ios) — всё открывается без сети · `/account/bookings`
  - [Чаты в iOS](project-tree/ios.md#чаты-в-ios) — сообщения | Уведомления · `/account/messages`
  - [Батл, опыт и конкурсы в iOS](project-tree/ios.md#батл-опыт-и-конкурсы-в-ios) — тёмная вкладка · камера · `/battle`
  - [Профиль и настройки в iOS](project-tree/ios.md#профиль-и-настройки-в-ios) — данные · заявки · удаление · `/account`
  - [Друзья в iOS](project-tree/ios.md#друзья-в-ios) — лента · заявки · QR-код · `/account/friends`
  - [Паспорт и итоги года в iOS](project-tree/ios.md#паспорт-и-итоги-года-в-ios) — штампы · карта · истории
  - [Тест путешественника в iOS](project-tree/ios.md#тест-путешественника-в-ios) — колода карточек · `/quiz`
  - [Отзывы о турах в iOS](project-tree/ios.md#отзывы-о-турах-в-ios) — «Как прошёл тур?» · `/account/reviews`
  - [Кабинет организатора в iOS](project-tree/ios.md#кабинет-организатора-в-ios) — заявки · туры · выезды · `/organizer`
  - [Билет в Apple Wallet](project-tree/ios.md#билет-в-apple-wallet) — pkpass · живая активность
  - [Виджеты iPhone](project-tree/ios.md#виджеты-iphone) — следующий тур · Моя область
- **Чего нет и что впереди**
  - [Магазин и отели в iOS](project-tree/ios.md#магазин-и-отели-в-ios) — своих экранов нет · `/shop`
  - [Что осталось сделать в iOS](project-tree/ios.md#что-осталось-сделать-в-ios) — перед App Store и после

### [Android, Telegram, push и WhatsApp](project-tree/android-telegram.md)

- **Приложение Android**
  - [Приложение Android](project-tree/android-telegram.md#приложение-android) — Kotlin, Compose, файл APK
  - [Android: «Туры» и заявка](project-tree/android-telegram.md#android-туры-и-заявка) — каталог, тур, заявка, копии · `/tours`
  - [Android: «В походе» и билет](project-tree/android-telegram.md#android-в-походе-и-билет) — поездка и QR-код без сети · `/checkin/$bookingId`
  - [Android: «Батл», опыт и конкурсы](project-tree/android-telegram.md#android-батл-опыт-и-конкурсы) — сезон, отметка похода, фото · `/battle`
  - [Android: паспорт и виджеты](project-tree/android-telegram.md#android-паспорт-и-виджеты) — штампы, карта, экран телефона
  - [Android: «Чаты» и колокольчик](project-tree/android-telegram.md#android-чаты-и-колокольчик) — заявки, друзья, команда · `/account/messages`
  - [Android: уведомления](project-tree/android-telegram.md#android-уведомления) — через Google или опросом
  - [Android: вход и «Профиль»](project-tree/android-telegram.md#android-вход-и-профиль) — почта и Google — свои · `/login`
  - [Android: страницы сайта внутри](project-tree/android-telegram.md#android-страницы-сайта-внутри) — WebScreen и общая сессия
  - [Android: сборка и выпуск](project-tree/android-telegram.md#android-сборка-и-выпуск) — GitHub Actions, ключ, магазин · `/delete-account`
  - [Android: страница /app и обновления](project-tree/android-telegram.md#android-страница-app-и-обновления) — файл с сайта, флаг `android_app` · `/app`
  - [Android: что осталось](project-tree/android-telegram.md#android-что-осталось) — первый выпуск и шаг 7
- **Telegram**
  - [Telegram Mini App](project-tree/android-telegram.md#telegram-mini-app) — сайт внутри Telegram
  - [Telegram-бот](project-tree/android-telegram.md#telegram-бот) — команды, кнопки, подключение
  - [Отправка в Telegram](project-tree/android-telegram.md#отправка-в-telegram) — четыре очереди, одна функция
  - [Telegram: заявки и туры](project-tree/android-telegram.md#telegram-заявки-и-туры) — 16 видов, `templates.ts`
  - [Telegram: друзья и опыт](project-tree/android-telegram.md#telegram-друзья-и-опыт) — 6 видов, `social.ts`
  - [Telegram: снаряжение](project-tree/android-telegram.md#telegram-снаряжение) — 9 видов, `shop.ts`
  - [Telegram: отели](project-tree/android-telegram.md#telegram-отели) — 9 видов, `hotels.ts`
  - [Telegram: переписка и сбои](project-tree/android-telegram.md#telegram-переписка-и-сбои) — 10 видов, `chat.ts`
- **Push, PWA и WhatsApp**
  - [Push-уведомления](project-tree/android-telegram.md#push-уведомления) — браузер, iPhone, Android
  - [Уведомления в браузере](project-tree/android-telegram.md#уведомления-в-браузере) — Web Push, флаг `web_push` · `/account/profile`
  - [Сайт как приложение (PWA)](project-tree/android-telegram.md#сайт-как-приложение-pwa) — панель вкладок, установка
  - [«Написать в WhatsApp»](project-tree/android-telegram.md#написать-в-whatsapp) — ссылка wa.me с текстом · `/tours/$slug`
  - [WhatsApp: вход](project-tree/android-telegram.md#whatsapp-вход) — сообщением или по коду · `/admin/whatsapp`

## Кто что может

Один аккаунт может совмещать роли. Право всегда проверяет функция базы, страница только прячет лишнее. Подробнее — [роли и права](project-tree/accounts.md#роли-и-права).

| Роль                | Как появляется                                    | Что даёт                                                                      | Чем проверяется                                     |
| ------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------- |
| Гость               | без входа                                         | смотреть туры, магазины, конкурсы, открытые профили                           | список `supabase/tests/cc_guest_functions_test.sql` |
| Турист              | любой активный аккаунт                            | заявки, отзывы, чаты, друзья, конкурсы                                        | `assert_active_user()`                              |
| Организатор         | анкета, `become_organizer()`                      | туры, выезды, ответы на заявки; отправка на проверку требует бота в Telegram  | `my_organizer_id()`                                 |
| Продавец снаряжения | анкета с документом, одобряет команда             | свой магазин и заявки в `/shop-cabinet`                                       | `shop_my_seller()`                                  |
| Владелец жилья      | анкета с фото, одобряет команда                   | свои объекты, календарь и заявки в `/hotel-cabinet`; пока под флагом `hotels` | `_hotel_host_of()`                                  |
| Модератор           | назначает администратор (`profiles.is_moderator`) | 14 разделов админки                                                           | `assert_moderator()`                                |
| Администратор       | `profiles.is_admin`                               | все 32 раздела                                                                | `assert_admin()`                                    |

## Данные

161 таблица. Карточки со всеми таблицами и функциями — в [базе данных](project-tree/database.md#таблицы-по-областям).

| Область              | Таблиц | Какие                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Миграции и типы базы | 1      | `cc_migration_marks`                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Аккаунты и вход      | 10     | `profiles`, `telegram_accounts`, `telegram_auth_requests`, `telegram_link_tokens`, `whatsapp_accounts`, `whatsapp_auth_codes`, `whatsapp_login_requests`, `apple_tokens`, `apple_token_revocations`, `apple_settings`                                                                                                                                                                                                                                                          |
| Организаторы         | 5      | `organizer_profiles`, `organizer_translations`, `organizer_reply_templates`, `organizer_reply_template_starts`, `organizer_league_discounts`                                                                                                                                                                                                                                                                                                                                   |
| Туры                 | 16     | `tours`, `tour_days`, `tour_media`, `tour_categories`, `tour_locations`, `tour_stops`, `tour_activities`, `tour_translations`, `tour_day_translations`, `tour_collections`, `tour_likes`, `tour_daily_stats`, `tour_stat_hits`, `tour_stat_salts`, `tour_requests`, `tour_request_hits`                                                                                                                                                                                        |
| Справочники          | 6      | `categories`, `regions`, `locations`, `travel_activities`, `world_countries`, `world_cities`                                                                                                                                                                                                                                                                                                                                                                                   |
| Выезды и заявки      | 6      | `bookings`, `booking_status_history`, `booking_attendance`, `booking_nudge_log`, `tour_departures`, `departure_waitlist`                                                                                                                                                                                                                                                                                                                                                       |
| Переписка            | 13     | `booking_messages`, `booking_chat_reads`, `friend_chats`, `friend_messages`, `friend_chat_reads`, `team_chats`, `team_messages`, `chat_sends`, `chat_reports`, `chat_restrictions`, `chat_signals`, `chat_filter_terms`, `chat_filter_hits`                                                                                                                                                                                                                                    |
| Отзывы о турах       | 2      | `reviews`, `review_reports`                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Фотоконкурсы         | 8      | `contests`, `contest_translations`, `contest_entries`, `contest_votes`, `contest_comments`, `contest_reports`, `contest_events`, `contest_news_tokens`                                                                                                                                                                                                                                                                                                                         |
| Снаряжение           | 9      | `shop_sellers`, `shop_items`, `shop_categories`, `shop_requests`, `shop_reviews`, `shop_review_reports`, `shop_seller_applications`, `shop_daily_stats`, `shop_stat_hits`                                                                                                                                                                                                                                                                                                      |
| Отели                | 9      | `hotel_hosts`, `hotel_applications`, `hotels`, `hotel_units`, `hotel_unit_prices`, `hotel_unit_blocks`, `hotel_requests`, `hotel_reviews`, `hotel_review_reports`                                                                                                                                                                                                                                                                                                              |
| eSIM                 | 4      | `esim_orders`, `esim_packages`, `esim_installations`, `esim_settings`                                                                                                                                                                                                                                                                                                                                                                                                          |
| Партнёры             | 2      | `partners`, `partner_requests`                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Друзья и поездки     | 11     | `friendships`, `user_blocks`, `profile_privacy`, `profile_item_visibility`, `profile_reports`, `group_trips`, `group_trip_members`, `wish_intents`, `wish_match_log`, `social_events`, `social_rate_log`                                                                                                                                                                                                                                                                       |
| Опыт и батл          | 24     | `traveller_xp`, `xp_ledger`, `xp_rules`, `xp_leagues`, `xp_achievements`, `xp_user_achievements`, `xp_auto_achievements`, `xp_booking_completions`, `xp_claims`, `xp_claim_photos`, `xp_events`, `xp_place_tags`, `xp_restrictions`, `battle_regions`, `battle_participants`, `battle_seasons`, `battle_season_points`, `battle_point_rows`, `battle_season_members`, `battle_season_results`, `battle_season_awards`, `battle_region_places`, `battle_overtakes`, `game_runs` |
| Билет и паспорт      | 1      | `tour_meeting`                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Уведомления          | 16     | `booking_emails`, `booking_email_settings`, `contest_emails`, `contest_email_settings`, `esim_emails`, `telegram_notifications`, `telegram_social_notifications`, `telegram_shop_notifications`, `telegram_chat_notifications`, `telegram_settings`, `telegram_pending_actions`, `push_notifications`, `push_settings`, `push_subscriptions`, `push_devices`, `social_notifications`                                                                                           |
| Настройки сайта      | 11     | `site_flags`, `home_hero_settings`, `home_hero_slides`, `site_hero_media`, `site_live_signal`, `share_preview`, `about_settings`, `about_team_members`, `about_roadmap_items`, `tutorial_videos`, `hike_guides`                                                                                                                                                                                                                                                                |
| Журнал команды       | 3      | `admin_audit_log`, `tour_moderation_edits`, `tour_review_snapshots`                                                                                                                                                                                                                                                                                                                                                                                                            |
| Ошибки и здоровье    | 2      | `app_errors`, `ops_alert_state`                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Файлы и корзина      | 2      | `trash`, `storage_purge`                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

## Правила, на которых всё держится

Полные списки — в разделах «На чём легко ошибиться» каждой страницы дерева.

1. **Применённую миграцию не правят.** Любое изменение базы — новый файл в `supabase/migrations` с именем позже последнего и отметкой `cc_migration_marks` в конце.
2. **Миграцию применяют к рабочей базе до слияния.** Значит, до конца выкладки на новой базе работает прежний код сайта: миграция не должна ничего ему ломать или показывать. Если миграцию забыли применить, сверка перед выкладкой останавливает Deploy, и сайт остаётся на прошлой версии.
3. **Новая таблица и функция открыты всем, пока их не закроют.** После `create table` — `revoke all`, потом нужные права; то же с функциями.
4. **Проверяет база, а не страница.** Функция сама проверяет, кто её вызвал: `assert_active_user()`, `assert_moderator()`, `assert_admin()` или владельца — `my_organizer_id()`, `shop_my_seller()`. Роль не проверяют только функции для гостя. Флаг в базе проверяют лишь `battle`, `xp_claims`, `web_push` и `league_discounts`.
5. **`UPDATE` и `DELETE` — всегда с `WHERE`.** Рабочая база такой запрос без условия отвергнет, а локальная пропустит.
6. **Списки задаются целиком.** Новый ключ флага (`site_flags_key_check`) и новый вид сообщения (`…_kind_check`) добавляют вместе со всеми старыми значениями из последней миграции.
7. **Удаление аккаунта — одно на все разделы.** Отказ, пока есть открытые заявки, добавляют в `delete_own_account()`, взяв её последнее тело; очистку личного — в триггер `profiles_forget…`: он срабатывает, и когда аккаунт удаляет команда.
8. **`src/integrations/supabase/types.ts` создаёт скрипт** `scripts/gen-types.sh`, руками его не правят.
9. **Тексты — на трёх языках.** Кабинет организатора переведён частично, админка — только по-русски.
10. **Сервер не знает, кто вошёл.** Всё личное рисует браузер; в памяти сервера личных данных нет.
11. **Новое закрыто флагом,** пока его не проверила команда ([flags.md](flags.md)).
12. **То, что открывают в Telegram и на iPhone, проверяют и в WebKit** (`e2e/webkit-specs.txt`).
13. **iOS в GitHub не собирается.** Ошибку в `ios/` увидит только сборка в Xcode.
14. **Тексты Android создаются из таблиц iOS** (`scripts/android-strings.mjs`).
15. **Код закрытый:** наружу его не отправляют и не публикуют ([LICENSE](../LICENSE)).

## Рецепт: новый раздел

Порядок взят из «Снаряжения» — последнего большого раздела. Каждый пункт — место, про которое легко забыть.

1. **База.** Миграция: таблицы, `revoke`, функции, флаг, бакет для фото с правилами, виды сообщений Telegram, отметка в конце. Как это делается по шагам — [база данных](project-tree/database.md#по-шагам).
2. **SQL-тесты.** Свой тест, а также точные списки: `supabase/tests/cc_grants_test.sql` (таблицы), `supabase/tests/cc_guest_functions_test.sql` (функции для гостя), `supabase/tests/cc_account_deletion_test.sql` (удаление аккаунта).
3. **Типы.** `scripts/gen-types.sh`, закоммитить `src/integrations/supabase/types.ts`.
4. **Данные и правила.** Модуль в `src/lib`; ключ флага — `ROLLOUT_FLAGS` в `src/lib/siteFlags.ts` и его название в `src/i18n/staffTexts.ts`; коды ошибок — `src/types/i18n.ts`, тексты — `src/i18n/dbErrors.en.ts` и `dbErrors.ky.ts`.
5. **Экраны.** Папка в `src/components`, маршруты в `src/routes` на трёх языках; переведённые адреса записаны в `src/i18n/index.ts`.
6. **Входы.** Шапка и мобильное меню `src/components/SiteHeader.tsx`, подвал `src/components/SiteFooter.tsx`, главная `src/components/home/HomePage.tsx`, плитка `src/components/home/hero/HeroCategoryStrip.tsx`, каталог `src/components/tours/catalog/CatalogFilters.tsx`, профиль `src/components/account/ProfileHub.tsx`.
7. **Поиск.** `src/lib/pageSeo.ts`, разметка страницы, карта сайта в `src/lib/sitemap.ts` и её маршрут.
8. **Админка.** Раздел в `src/lib/staff.ts`, счётчик в `src/components/admin/AdminNav.tsx`, подписи журнала в `src/routes/admin.log.tsx` и `src/i18n/staffTexts.ts`.
9. **Сообщения.** Тексты в `supabase/functions/telegram-notify`. Функцию выкладывает `.github/workflows/deploy-functions.yml` при слиянии.
10. **Приложения.** Новый адрес и так откроется страницей сайта внутри приложения. Страницу только на русском добавляют в `russianOnly` (`ios/Tourricon/Core/Backend/AppConfig.swift`) и `RUSSIAN_ONLY` (`android/app/src/main/java/com/tourricon/app/core/AppConfig.kt`), иначе на английском телефоне она не найдётся. Вкладку и свой маршрут задают `ios/Tourricon/App/Routes.swift` и `android/app/src/main/java/com/tourricon/app/app/Routes.kt`.
11. **Тесты в браузере.** Спек в `e2e/`, строка в `e2e/webkit-specs.txt`, адрес админки в `e2e/admin-mobile.spec.ts`.
12. **Документ и дерево.** Документ в `docs/`, карточка в `docs/project-tree`, узел карты в `docs/mindmaps/product.json`.

## Команды

```sh
bun install && bun run dev          # сайт на http://localhost:8080
bun run build && bun run lint       # сборка и линтер
bun run format:check                # оформление
export PG_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:5432/postgres  # локальный Postgres
scripts/sql-tests.sh                # SQL-тесты
scripts/gen-types.sh                # типы базы; один раз до этого: npm ci --prefix scripts/gen-types
cd e2e && ./run.sh catalog.spec.ts  # один тест в браузере, нужны переменные из e2e/README.md
node scripts/project-tree.mjs       # проверить это дерево
node scripts/mindmap.mjs            # перерисовать карты
```

`scripts/sql-tests.sh` и `scripts/gen-types.sh` удаляют и создают свои базы. На рабочую базу их не направляют.

## Что впереди

| Работа                                                     | Где описана                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| «Отели»: запуск (дела владельца)                           | [hotels.md](hotels.md#как-открыть-раздел), [hotels-plan.md](hotels-plan.md)                       |
| iPhone: выпуск в App Store, остались дела владельца        | [ios-app-store.md](ios-app-store.md), [что осталось](project-tree/ios.md#чего-нет-и-что-впереди)  |
| Android: первый выпуск (дела владельца) и шаг 7            | [android-app.md](android-app.md#выпуск-на-сайт), [android-native-plan.md](android-native-plan.md) |
| План улучшений: этапы 1–5 сделаны, остались дела владельца | [improvement-status.md](improvement-status.md)                                                    |
| Проверки дешевле (открыт PR №278)                          | [deploy.md](deploy.md)                                                                            |

## Как держать дерево верным

- Изменили раздел — поправьте его карточку в `docs/project-tree` в том же PR. Новый раздел — новая карточка, строка здесь и узел в `docs/mindmaps/product.json`.
- `node scripts/project-tree.mjs` проверяет, что каждый названный путь есть в репозитории, ссылки ведут куда надо и ни одна таблица базы не забыта. `node scripts/mindmap.mjs --check` проверяет карты.
- `node scripts/project-tree.mjs --numbers` печатает числа, которые стоят на этой странице и на карте стека.
- Таблица «Что открыто людям» — снимок. Настоящее состояние — в админке: `/admin/switches`, для eSIM `/admin/esim`, для проката `/admin/shop`.
