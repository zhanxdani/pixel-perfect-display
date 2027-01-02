# Сайт как программа

Главная, оформление, языки, поиск, сервер, сборка, выкладка и проверки.

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Что видит посетитель

### Главная страница

Первая страница сайта для всех. Сервер отдаёт готовый HTML с фоном, видами туров, партнёрами и лентой туров. Остальные блоки браузер дочитывает сам, когда освободится.

- Порядок блоков в коде: первый экран с поиском → «сторис» видов туров → «Батл областей» (флаг battle) → «Наши партнёры» → «Мой опыт» (флаг battle) → «Туры на Tourricon» → «У друзей» (только вошедшим) → баннер конкурса → «Популярные направления» → «Подборки за границей» → «Что происходит на Tourricon» → «Снаряжение».
- Сервер читает шесть частей одним вызовом `get_home_page`: заголовки, фон и виды туров, партнёров, ленту, отметки «Топ-выбор», подборки за границей. Срок — 2,5 секунды, потом страница рисуется без данных и дочитывает их сама.
- Если `get_home_page` упала, этот процесс сервера 5 минут читает шесть частей по отдельности.
- Лента — это вкладки одной карусели. Порядок вкладок задан в `TOUR_TAB_ORDER`: recommended, popular, `top_rated`, new, `one_day`, `near_bishkek`, horse. Секция, где меньше трёх туров, не приходит; исключение — «Рекомендуем».
- Скрытые вкладки есть в HTML ссылками на все свои туры, чтобы их видели поисковики.
- Блоки «Снаряжение» и фото конкурсов запрашиваются только после загрузки страницы (`usePageIdle`).
- Выбранная вкладка и «Пауза» помнятся до конца сессии в `sessionStorage`.

- **Адреса:** `/`, `/en`, `/ky`
- **Код:** `src/components/home/HomePage.tsx`, `src/components/home/HomeBlocks.tsx`, `src/components/home/HomeTabs.tsx`, `src/components/home/LiveFeedSection.tsx`, `src/lib/livingHome.ts`, `src/lib/carousels.ts`, `src/routes/index.tsx`
- **Таблицы:** `home_hero_settings`, `site_hero_media`, `categories`, `partners`, `tours`, `reviews`
- **Функции базы:** `get_home_page`, `get_home_feed`, `get_hero_data`, `get_live_feed`, `get_featured`, `get_world_collections`
- **Флаг:** battle, shop
- **Приложения:** В приложениях iOS и Android главной страницы нет: адрес «/» открывает родную вкладку «Туры».
- **Подробно:** `docs/carousels.md`, `docs/living-home.md`, `docs/home-hero.md`, `docs/seo.md`
- **Тесты:** `e2e/carousels-ui.spec.ts`, `e2e/living-motion.spec.ts`, `e2e/home-hero.spec.ts`, `supabase/tests/cc_home_page_test.sql`, `supabase/tests/cc_carousels_test.sql`

### Первый экран и «сторис» видов туров

Фон первого экрана — фото или видео, которое выбирает администратор. Под ним ряд кругов с видами туров; нажатие сразу открывает каталог с фильтром.

- Строка поиска сама печатает подсказки, показывает туры под полем и их число на кнопке. Стрелка компаса на кнопке указывает на место от Бишкека. Пустое поле ищет подсказку.
- Активный фон всегда один: это держит уникальный индекс таблицы `site_hero_media`. Фото — от 1920 px и до 10 МБ, видео — MP4 до 15 МБ и до 20 секунд, обложка у видео обязательна.
- Заголовок и подзаголовок администратор меняет в `/admin/hero`, фон — в `/admin/home`, фото видов туров — в «Справочниках». На кыргызском всегда текст сайта, полей для него нет.
- Порядок кругов приходит из базы: сначала виды, чьи туры больше смотрели за 30 дней, при равенстве — `sort_order`.
- Два вида — не виды туров: type-gear ведёт в `/shop`, а если магазин закрыт, круга нет; type-hotels («Отели») не показывается никогда — раздела ещё нет.
- Открытая страница следит за изменениями через Supabase Realtime и перечитывает данные не чаще раза в 500 мс. Режим переключается в `src/config/live.ts`: realtime или focus.
- Каждая открытая главная держит одно соединение Realtime; в документе указан предел тарифа — 500 одновременных.
- Видео не загружается при экономии трафика, медленной сети и настройке «Уменьшить движение» — остаётся обложка.

- **Адреса:** `/`, `/admin/home`, `/admin/hero`, `/admin/references`
- **Код:** `src/components/home/HomeHero.tsx`, `src/components/home/HomeSearch.tsx`, `src/components/home/hero/HeroBackground.tsx`, `src/components/home/hero/HeroCategoryStrip.tsx`, `src/components/home/hero/heroMedia.ts`, `src/lib/hero.ts`, `src/lib/livingHome.ts`, `src/lib/storySeen.ts`, `src/config/live.ts`
- **Таблицы:** `site_hero_media`, `site_live_signal`, `home_hero_settings`, `home_hero_slides`, `categories`, `tour_daily_stats`
- **Функции базы:** `get_hero_data`, `admin_upsert_hero_media`, `admin_set_active_hero_media`, `admin_delete_hero_media`, `admin_update_category_cover`, `admin_save_home_hero`, `site_media_check`
- **Приложения:** В приложениях этого экрана нет.
- **Подробно:** `docs/living-home.md`, `docs/search.md`, `docs/home-hero.md`, `docs/top-picks.md`
- **Тесты:** `e2e/home-hero.spec.ts`, `e2e/home-search.spec.ts`, `e2e/living-home.spec.ts`, `e2e/living-motion.spec.ts`, `e2e/admin-hero.spec.ts`, `supabase/tests/cc_living_home_test.sql`, `supabase/tests/cc_living_signal_test.sql`, `supabase/tests/cc_home_hero_test.sql`

### Карточка тура и карусели

Каталог, главная и «Похожие туры» получают карточку тура одной формы из функции базы. Карусели листаются пальцем, колесом, стрелками и клавишами и сами не двигаются.

- Карточку собирает только `get_tour_cards`. Функция сама отсеивает неопубликованные и удалённые туры и туры заблокированных организаторов.
- Карусель построена на Embla. CarouselRow — сама лента, CarouselArrows — стрелки, CarouselSection — блок с заголовком.
- «Смотреть все» открывает каталог с теми же правилами: параметры разбирает `parseCatalogSearch` в `src/lib/catalog.ts`.
- Размеры фото даёт `getImageUrl`. Уменьшенные копии есть только у фото первого экрана и видов туров (файлы -800w и -1600w) и у Unsplash.
- Фото туров из Supabase Storage отдаются исходным файлом: переменная `VITE_SUPABASE_IMAGE_TRANSFORMS` в .env не задана.
- Секции «Рядом с Бишкеком» и «Конные» база ищет по началу русского названия («Бишкек», «Чуй», «Конн») или по slug (bishkek, chuy, chui; horse, konn). При переименовании slug остаётся прежним. Секция пропадает, если не подошло ни название, ни slug.

- **Адреса:** `/`, `/tours`, `/tours/$slug`
- **Код:** `src/components/CarouselSection.tsx`, `src/hooks/use-carousel-controls.ts`, `src/components/tours/TourCatalogCard.tsx`, `src/components/tours/CardPhotos.tsx`, `src/lib/carousels.ts`, `src/lib/images.ts`, `src/lib/catalog.ts`, `src/types/carousels.ts`
- **Таблицы:** `tours`, `tour_media`, `reviews`
- **Функции базы:** `get_tour_cards`, `get_home_feed`, `get_similar_tours`
- **Приложения:** В приложениях свои родные карточки туров; данные те же.
- **Подробно:** `docs/carousels.md`, `docs/catalog.md`
- **Тесты:** `e2e/carousels.spec.ts`, `e2e/carousels-ui.spec.ts`, `supabase/tests/cc_carousels_test.sql`

### Движение, бегущие строки, орнамент

Общие правила движения на сайте: блоки появляются при прокрутке, партнёры и фото конкурсов едут строкой, за страницами стоит почти невидимый узор.

- Двигаются только transform и opacity. При настройке «Уменьшить движение» всё стоит.
- Бегущую строку Marquee используют две ленты: партнёры и фото конкурсов. Она останавливается под мышью, при фокусе, вне экрана и на скрытой вкладке.
- Орнамент неподвижен, непрозрачность 3,5 %, в `/admin` его нет. Выключается константой `ORNAMENT_ENABLED`.
- `useReveal` показывает блок, когда до него докрутили. В HTML с сервера ничего не спрятано.
- Если переход между страницами идёт дольше 700 мс, показывается знак с растущими рогами (PageLoader).

- **Код:** `src/components/marquee/Marquee.tsx`, `src/components/motion/motion.css`, `src/components/ornament/OrnamentLayer.tsx`, `src/hooks/use-reveal.ts`, `src/hooks/use-page-idle.ts`, `src/hooks/use-swipe-lock.ts`, `src/components/RamLoader.tsx`, `src/config/live.ts`
- **Подробно:** `docs/living-home.md`
- **Тесты:** `e2e/living-motion.spec.ts`

### Шапка и подвал

Шапка и подвал общие для всех страниц, кроме админки. Состав ссылок зависит от включённых разделов.

- На компьютере в шапке: Снаряжение, Батл (флаги battle и `battle_nav`), Сервисы (eSIM), Конкурсы, Организаторам. Отдельной ссылки «Туры» в шапке нет.
- В меню гостя на телефоне: карточка батла, Конкурсы, Организаторам, О нас, Снаряжение, Купить eSIM, вход.
- После входа меню-бургера на телефоне нет: его заменяют нижняя панель и «Профиль».
- В подвале три колонки: туристам, организаторам, о проекте. Ссылка «В походе» есть только при включённом флаге `hike_guides`, ссылка на игру — при `game`, «Инвесторам» — пока включён выключатель `investors_link`.
- Заголовок вложенной страницы на телефоне берётся из title страницы до « — » или « | ».

- **Код:** `src/components/SiteHeader.tsx`, `src/components/SiteFooter.tsx`, `src/components/LanguageSwitch.tsx`, `src/routes/__root.tsx`
- **Таблицы:** `site_flags`
- **Функции базы:** `get_site_flags`
- **Флаг:** battle_nav, hike_guides, game, shop, investors_link
- **Приложения:** На страницах сайта внутри приложения шапка остаётся; своей панели вкладок сайт там не рисует.
- **Подробно:** `docs/app-shell.md`
- **Тесты:** `e2e/app-shell.spec.ts`, `e2e/site-switches.spec.ts`

### Сайт как приложение

На телефоне вошедший человек видит нижнюю панель из пяти вкладок, гость — карточку «Войти / Регистрация». Сайт можно поставить на экран «Домой».

- Панель видна только после входа и только на экранах уже 1024 px. Её нет на входе, в мастере тура, на анкете организатора и в `/admin`.
- Наборов вкладок два: путешественник (Главная, Поиск, Поездки, Конкурсы, Профиль) и организатор (Сводка, Туры, Заявки, Отзывы, Профиль).
- Всё, что прибито к низу экрана, ставится на bottom: var(--tabbar-offset). Полноэкранное окно не из components/ui должно само вызвать `useTabBarHidden()`.
- Сервис-воркер `public/sw.js` хранит только оболочку и файлы `/assets/`. Страницы всегда берутся из сети, без сети показывается offline.html. Живой сайт перенаправляет его на /offline, поэтому воркер хранит его отдельным ответом, без перенаправления.
- Он же показывает уведомления браузера. При изменении его поведения поднимают число REVISION в начале файла.
- Открытая вкладка сравнивает свою сборку с сервером, когда возвращается на экран, когда появляется сеть и раз в полчаса, и предлагает «Обновить».
- Внутри приложений iOS и Android сайт узнаёт их по user agent (TourriconApp … NativeTabs) и не рисует свою панель.

- **Код:** `src/components/app-shell/AppTabBar.tsx`, `src/components/app-shell/tabs.ts`, `src/components/app-shell/GuestAuthBar.tsx`, `src/components/app-shell/InstallPrompt.tsx`, `src/components/app-shell/useTabBarHidden.ts`, `src/lib/pwa.ts`, `public/sw.js`, `src/lib/iosApp.ts`
- **Приложения:** В приложениях iOS и Android панель вкладок родная: Туры, Батл, В походе, Чаты, Профиль.
- **Подробно:** `docs/app-shell.md`
- **Тесты:** `e2e/app-shell.spec.ts`, `e2e/app-mode.spec.ts`, `e2e/auth-bar.spec.ts`, `e2e/profile-hub.spec.ts`

### Языки и валюты

Сайт работает на трёх языках: русский без приставки в адресе, английский под /en, кыргызский под `/ky`. Рядом с ценой в сомах показывается примерная сумма в валюте посетителя.

- Язык страницы берётся только из адреса. Сайт помнит выбор в cookie `tourricon_lang` и переводит адрес без языка на выбранный (ответ 307), но только у страниц из списка `TRANSLATED_PAGES`.
- Каждая страница на трёх языках — это три файла маршрута: `x.tsx`, en.x.tsx, ky.x.tsx. Сейчас таких файлов 55 английских и 55 кыргызских.
- Страница загружает тексты только своего языка: `ru.ts`, `en.ts` и `ky.ts` — три отдельных файла, их подгружает `src/i18n/index.ts` до первой отрисовки. Тексты админки и кабинетов — в `src/i18n/staffTexts.ts`, посетитель их не скачивает. Размер первой загрузки проверяет `scripts/first-load.mjs`.
- Кабинет организатора и админка — на русском. Исключение: мастер тура, правка тура, профиль организатора и анкета говорят на запомненном языке.
- Тексты туров переводит организатор. Пустое поле перевода база заменяет оригиналом.
- Валют шесть: KGS, USD, EUR, KZT, RUB, CNY. Валюта — выбор человека (cookie `tourricon_currency`), иначе страна из заголовка cf-ipcountry, иначе доллары на английском и сомы на других языках.
- Курсы — Нацбанка Кыргызстана, сервер держит их 6 часов. Пересчёт примерный: заявки и прокат считаются в сомах.
- Политика конфиденциальности на кыргызском помечена как черновик.

- **Адреса:** `/en`, `/ky`, `/api/rates`
- **Код:** `src/i18n/index.ts`, `src/i18n/cabinet.ts`, `src/i18n/ru.ts`, `src/i18n/staffTexts.ts`, `src/i18n/errors.ts`, `src/lib/langMemory.ts`, `src/lib/currency.ts`, `src/lib/rates.ts`, `src/components/LanguageSwitch.tsx`
- **Таблицы:** `tour_translations`, `tour_day_translations`, `organizer_translations`, `categories`, `regions`, `locations`
- **Функции базы:** `set_preferred_language`, `upsert_tour_translation`, `upsert_organizer_translation`, `search_tours`, `get_tour_page`, `get_organizer_page`
- **Приложения:** В приложениях iOS и Android те же три языка, тексты свои: `ios/Tourricon/*.lproj`, Android берёт их оттуда же. Пересчёт валют в разделе «Туры» есть в обоих приложениях.
- **Подробно:** `docs/i18n.md`, `docs/catalog.md`
- **Тесты:** `e2e/i18n-en.spec.ts`, `e2e/i18n-ky.spec.ts`, `e2e/i18n-cabinet.spec.ts`, `e2e/i18n-account.spec.ts`, `e2e/currency.spec.ts`, `supabase/tests/cc_i18n_test.sql`

### «О нас»

Страница доверия: основатель, команда, принципы, открытый план работ, контакты. Почти всё администратор правит в `/admin/about` на трёх языках.

- Если в базе пусто, страница показывает тексты словаря, а блоки, которые живут только в базе, скрывает.
- Показанный пункт плана со сроком — обещание: после публикации его нельзя удалить, можно только отметить «Планы изменились» или скрыть.
- Счётчик выполненных обещаний появляется от трёх обещаний (`about_promises`).
- Живые цифры не учитывают демо-данные и скрыты, если любое число меньше порога `stats_min` (по умолчанию 5).
- Гость читает настройки через `about_public_settings`: почта инвестора и ссылка на презентацию приходят пустыми, пока их блок выключен.

- **Адреса:** `/about`, `/en/about`, `/ky/about`, `/admin/about`
- **Код:** `src/lib/about.ts`, `src/components/pages/AboutPage.tsx`, `src/routes/admin.about.tsx`, `src/components/pages/ContactPhone.tsx`
- **Таблицы:** `about_settings`, `about_team_members`, `about_roadmap_items`
- **Функции базы:** `about_public_settings`, `about_promises`, `about_public_stats`, `admin_save_about_settings`, `admin_save_about_member`, `admin_save_about_roadmap_item`
- **Приложения:** Открывается страницей сайта внутри приложения.
- **Подробно:** `docs/about.md`
- **Тесты:** `e2e/about.spec.ts`, `supabase/tests/cc_about_test.sql`

### «Инвесторам» и короткие ссылки

Одна страница для инвестора, на которую ведёт QR-код визитки. Своих таблиц нет: цифры и план берутся из «О нас».

- Короткие адреса: `/g` ведёт на «Организаторам», `/i` — на «Инвесторам». Ответ 302 без кэша, с UTM-метками визитки.
- Почта — из `/admin/about`, когда блок инвестора включён; если он включён, а почта не задана, — support@tourricon.com. Пока блок выключен — connect@tourricon.com.
- Ссылку «Инвесторам» в подвале скрывает выключатель `investors_link`. Сама страница открывается по адресу всегда.
- Новая короткая ссылка — запись в `SHORT_LINKS` и файл маршрута из нескольких строк.

- **Адреса:** `/investors`, `/en/investors`, `/ky/investors`, `/g`, `/i`
- **Код:** `src/components/pages/InvestorsPage.tsx`, `src/lib/shortLinks.ts`, `src/routes/investors.tsx`, `src/routes/g.ts`, `src/routes/i.ts`
- **Таблицы:** `about_settings`, `about_roadmap_items`, `site_flags`
- **Функции базы:** `about_public_settings`, `admin_set_investors_link`
- **Флаг:** investors_link
- **Приложения:** Открывается страницей сайта внутри приложения.
- **Подробно:** `docs/investors.md`

### Страницы для организаторов и партнёров

Две рекламные страницы: одна зовёт проводить туры, другая принимает заявку на партнёрство. Логотипы партнёров и их страницы описаны в узле «Партнёры».

- `/for-organizers` ведёт гостя на регистрацию, туриста — на анкету организатора, организатора — в его кабинет.
- Форма `/partnership` сохраняет черновик гостя в `sessionStorage`, но отправить её можно только после входа.
- Предел — 3 заявки в сутки на аккаунт и до 5 файлов по 10 МБ. Файлы лежат в закрытом хранилище partner-requests.
- Заявки разбирают администраторы и модераторы в `/admin/partner-requests`. Письмо в ответ сайт сам не отправляет.

- **Адреса:** `/for-organizers`, `/partnership`, `/en/for-organizers`, `/ky/for-organizers`, `/en/partnership`, `/ky/partnership`, `/admin/partner-requests`
- **Код:** `src/components/pages/ForOrganizersPage.tsx`, `src/components/partners/PartnershipPage.tsx`, `src/lib/partnerRequests.ts`, `src/routes/admin.partner-requests.tsx`, `src/components/partners/BecomePartnerCard.tsx`
- **Таблицы:** `partner_requests`
- **Функции базы:** `submit_partner_request`, `my_partner_requests`, `staff_partner_requests`, `staff_set_partner_request`
- **Приложения:** Открывается страницей сайта внутри приложения.
- **Подробно:** `docs/partners.md`
- **Тесты:** `e2e/partnership.spec.ts`, `supabase/tests/cc_partner_requests_test.sql`

### Юридические страницы

Политика конфиденциальности, Пользовательское соглашение и страница об удалении аккаунта на трёх языках.

- Тексты документов лежат в коде, в `src/i18n/legal`. Админ их не правит.
- Русская редакция имеет преимущественную силу. Кыргызская политика помечена как черновик.
- Новую редакцию объявляют заранее: дата стоит в `NEXT_EDITION` (2026-12-05), добавки — в поле upcoming разделов. Сейчас эта редакция действует.
- Баннер о новой редакции виден вошедшим ещё 14 дней после её начала. Срок закончился 19 декабря 2026.
- `/delete-account` открывается без входа: такую страницу требует Google Play.

- **Адреса:** `/privacy`, `/terms`, `/delete-account`
- **Код:** `src/components/LegalPage.tsx`, `src/lib/legalEdition.ts`, `src/components/LegalUpdateBanner.tsx`, `src/i18n/legal/privacy.ru.ts`, `src/i18n/legal/terms.ru.ts`, `src/components/pages/DeleteAccountPage.tsx`
- **Функции базы:** `delete_own_account`, `admin_send_legal_notice`
- **Приложения:** Политику и соглашение приложение iPhone открывает страницами сайта. Удаление аккаунта в нём — свой экран.
- **Подробно:** `docs/account-deletion.md`, `docs/chat-safety.md`, `docs/i18n.md`
- **Тесты:** `e2e/chat-reports.spec.ts`, `e2e/legal-notice.spec.ts`, `e2e/account-profile.spec.ts`

### Подпись «Дирижёр и оркестр AI-Agents»

В подвале стоит подпись автора сайта. Имя ведёт на его GitHub, «AI-Agents» открывает ролик на весь экран.

- Подпись прячет и возвращает администратор: `/admin/switches`, выключатель `agents_credit`.
- Роликов два: широкий для компьютера и вертикальный для телефона, около 13 и 14 МБ. Страница их не загружает до нажатия.
- Заготовка, которая рисует агентов поверх страницы, работает только на сервере разработки или в сборке --mode demo (?demo=1 или Shift+D).
- Каждая новая версия роликов навсегда остаётся в истории git, поэтому менять их стоит редко.

- **Код:** `src/components/agents/AgentsCredit.tsx`, `src/components/agents/AgentsVideoDialog.tsx`, `src/components/agents/media.ts`, `src/demo/index.ts`, `src/demo/agents-overlay.ts`, `scripts/render-agents-video.mjs`
- **Таблицы:** `site_flags`
- **Функции базы:** `admin_set_site_flag`
- **Флаг:** agents_credit
- **Подробно:** `docs/agents-demo.md`
- **Тесты:** `e2e/site-switches.spec.ts`

### Билеты

Страница о покупке билетов, раздел в разработке. Ссылок на неё нет.

- Открывается только по адресу `/tickets`, `/en/tickets`, `/ky/tickets`.
- Закрыта от поиска: noindex.

- **Адреса:** `/tickets`
- **Код:** `src/components/pages/ExtraPages.tsx`, `src/routes/tickets.tsx`
- **Подробно:** `docs/extra.md`
- **Тесты:** `e2e/extra.spec.ts`

## Поиск и аналитика

### Поиск: SEO и карты сайта

Как страницы видят Google, Яндекс и Bing: заголовки, основные адреса, языковые версии, разметка и карты сайта. Примеры (демо-данные) из поиска убраны.

- Карт сайта семь плюс индекс `/sitemap.xml`: pages, tours, organizers, partners, contests, shop, hotels. Магазин и отели попадают в индекс, только пока раздел открыт гостям.
- В карте страниц 13 постоянных адресов на трёх языках. `/battle`, `/guides`, `/app`, `/game` и `/game/otara` добавляются, когда их флаг открыт всем.
- На каких языках страница существует, решает база: `sitemap_entries`. Страница без перевода получает noindex и основной адрес оригинала.
- Демо-туры, демо-организаторы, пробные партнёры и магазины закрыты от поиска: `INDEX_DEMO_CONTENT` = false в `src/lib/seo.ts`.
- Каталог с поиском или сочетанием фильтров не индексируется, основной адрес у него всегда `/tours`.
- Страница `/esim` всегда noindex и не входит в карты сайта, даже когда продажи открыты.
- Все адреса, кроме tourricon.com, получают X-Robots-Tag: noindex.

- **Адреса:** `/sitemap.xml`, `/sitemap-pages.xml`, `/sitemap-tours.xml`, `/sitemap-organizers.xml`, `/sitemap-partners.xml`, `/sitemap-contests.xml`, `/sitemap-shop.xml`, `/sitemap-hotels.xml`
- **Код:** `src/lib/seo.ts`, `src/lib/pageSeo.ts`, `src/lib/pageLangs.ts`, `src/lib/jsonld.ts`, `src/lib/sitemap.ts`, `public/robots.txt`, `scripts/indexnow.mjs`
- **Таблицы:** `tours`, `organizer_translations`, `tour_translations`, `partners`, `contests`
- **Функции базы:** `sitemap_entries`, `seo_page_langs`, `shop_sitemap`, `hotels_sitemap`
- **Подробно:** `docs/seo.md`, `docs/seo-audit.md`
- **Тесты:** `e2e/seo.spec.ts`, `supabase/tests/cc_sitemap_test.sql`

### Превью ссылки на сайт

Администратор задаёт картинку, заголовок и описание, которые видны при отправке ссылки tourricon.com в мессенджер. Заголовок страницы для поиска при этом не меняется.

- Редактор — `/admin/share`. Картинка обрезается в браузере до 1200×630 и хранится в site-media/share/.
- Данные лежат в одной строке таблицы `share_preview`, писать может только `admin_save_share_preview`.
- Главная ждёт эти данные не дольше 1,5 секунды и держит их в памяти сервера до минуты.
- У страницы батла своё превью: картинка области-лидера из `public/og`.

- **Адреса:** `/admin/share`
- **Код:** `src/lib/sharePreview.ts`, `src/components/admin/SharePreviewEditor.tsx`, `src/lib/seo.ts`, `scripts/battle-og.mjs`
- **Таблицы:** `share_preview`
- **Функции базы:** `admin_save_share_preview`
- **Подробно:** `docs/share-preview.md`
- **Тесты:** `e2e/share-preview.spec.ts`, `supabase/tests/cc_share_preview_test.sql`

### Аналитика

События сайта уходят в PostHog, если задан ключ. Сейчас ключа в .env нет, поэтому события никуда не отправляются.

- Ключ `VITE_POSTHOG_KEY` читается при сборке. В репозиторном .env и в `deploy.yml` его нет.
- Настройки: без cookie, без записи экрана, без автоматического сбора кликов, с учётом Do Not Track.
- Все события сайта — функции в `src/lib/analytics.ts`. Часть считается один раз за просмотр страницы.
- Просмотры и клики по турам база считает отдельно, без PostHog: таблица `tour_daily_stats`. На них стоят «Популярное», воронка и статистика организатора.
- Из адресов в событиях убирается всё, кроме меток `utm_…`: текст поиска в PostHog не уходит (`src/lib/cleanUrls.ts`).
- Переходы с визиток видны по `utm_campaign`, но только когда PostHog подключён.

- **Код:** `src/lib/posthog.ts`, `src/lib/analytics.ts`, `src/routes/__root.tsx`
- **Таблицы:** `tour_daily_stats`
- **Приложения:** В коде приложений iOS и Android PostHog нет.
- **Подробно:** `docs/carousels.md`, `docs/funnel.md`
- **Тесты:** `e2e/carousels-ui.spec.ts`

## Код и сервер

### Маршруты и загрузка страниц

Каждая страница — файл в `src/routes`. Сервер читает данные, рисует HTML и заголовки, браузер продолжает с того же места.

- Файлов маршрутов 249: 234 .tsx и 15 .ts вместе с корневым `__root.tsx`. Уникальных адресов в `routeTree`.gen.ts — 242, без языковых копий — 134.
- Из них админка — 40 файлов, кабинет организатора — 22, английские и кыргызские копии — по 55.
- `routeTree`.gen.ts создаётся сам, руками его не правят.
- Корневой маршрут держит общее: шапку, подвал, нижнюю панель, помощника-барашка, вход, уведомления, выбор языка и флаги.
- Страницы `/dev`/… существуют только на сервере разработки, на сайте они отвечают 404.
- Загрузчики читают через `loaderRead`: не успели к сроку — страница рисуется без данных, опоздавший ответ выбрасывается.

- **Код:** `src/routes/__root.tsx`, `src/router.tsx`, `src/start.ts`, `src/routeTree.gen.ts`, `src/routes/README.md`, `src/lib/loaderRead.ts`
- **Подробно:** `docs/seo.md`, `docs/i18n.md`
- **Тесты:** `e2e/seo.spec.ts`

### Оформление и общие элементы

Цвета, шрифты и готовые элементы интерфейса. Тема у сайта одна — светлая.

- Цвета и отступы заданы переменными в `src/styles.css`. Главный цвет — бирюзовый.
- Шрифт Manrope лежит в репозитории; буквы Ң и ң берутся из Onest, потому что в Manrope их нет.
- В `src/components/ui` 46 элементов shadcn на Radix. 23 из них никто за пределами этой папки не подключает.
- Библиотека форм react-hook-form установлена, но страницы ею не пользуются: формы написаны на обычном состоянии React.
- Графики Recharts есть в трёх местах: воронка администратора, здоровье системы (`/admin/health`) и статистика тура. Все рисует общий TrendChart.
- Иконки — lucide-react.

- **Код:** `src/styles.css`, `components.json`, `src/components/ui/chart.tsx`, `src/components/charts/TrendChart.tsx`, `src/lib/typography.tsx`
- **Приложения:** У приложений свой вид «Ала-Тоо» и своя тёмная тема; стили сайта на них не действуют.
- **Подробно:** `docs/seo.md`, `docs/app-shell.md`

### Вход сервера

Первый код, который встречает запрос: переадресации, режим обслуживания, защита заголовками, ошибки.

- www.tourricon.com, tourricon.app и www.tourricon.app получают 301 на https://tourricon.com. Косая черта в конце адреса тоже убирается через 301.
- Переменная MAINTENANCE=on закрывает сайт ответом 503. Адрес `*.workers.dev` при этом остаётся открытым для проверки.
- Показывать сайт во фрейме может только web.telegram.org, админку — никто.
- HTML не кэшируется на краю сети: private, no-cache.
- Страну посетителя сервер кладёт в заголовок cf-ipcountry, по ней выбирается валюта.
- Ошибки рендеринга пишутся в `app_errors`, только если у воркера есть `SUPABASE_SERVICE_ROLE_KEY`.
- Middleware в `src/start.ts` ставит посетителю корзину 0–99 (cookie `tourricon_bucket`) для выкатки функций по частям.

- **Код:** `src/server.ts`, `src/start.ts`, `src/lib/site.ts`, `src/lib/error-page.ts`, `src/lib/errorReport.server.ts`, `src/lib/bucket.ts`
- **Таблицы:** `app_errors`
- **Функции базы:** `report_server_error`
- **Подробно:** `docs/deploy.md`, `docs/seo.md`, `docs/errors.md`
- **Тесты:** `e2e/seo.spec.ts`, `e2e/flag-rollout.spec.ts`

### Память сервера

Сервер недолго помнит общие данные, чтобы не ходить в базу на каждый запрос. Личных данных там нет.

- До 20 секунд данные отдаются как есть, до 60 — отдаются сразу и перечитываются в фоне, старше — читаются заново.
- Хранится не больше 64 записей в одном процессе воркера. Между процессами память не общая.
- На сервере разработки и в e2e память выключена. На сайте её выключает `SERVER_CACHE`=off.
- Клиент Supabase на сервере анонимный: сервер не знает, кто вошёл. Поэтому всё личное дорисовывает браузер.
- После правки в админке HTML с сервера может показывать прежнее до минуты.

- **Код:** `src/lib/serverCache.ts`, `src/lib/loaderRead.ts`, `src/lib/livingHome.ts`, `src/integrations/supabase/client.ts`
- **Функции базы:** `get_home_page`, `get_site_flags`
- **Подробно:** `docs/seo.md`
- **Тесты:** `supabase/tests/cc_home_page_test.sql`

### Адреса для программ

Четыре адреса сервера, которые отвечают JSON: здоровье сайта, курсы валют и погода.

- `/api/health` — версия сборки и ответ базы. База молчит 3 секунды — статус 503. Никогда не кэшируется.
- `/api/rates` — курсы Нацбанка, хранятся 6 часов. Если банк не ответил, отдаётся прежний курс, а без него — 502.
- `/api/weather/<место>` — погода для семи точек помощника-барашка.
- `/api/weather/loc/<id места>` — прогноз для страницы тура по координатам из таблицы locations. Без координат — 404.
- Погоду даёт MET Norway, один запрос на точку раз в полчаса. Подпись «MET Norway» на странице обязательна.
- Все данные туров, заявок и чатов идут не через эти адреса, а напрямую в Supabase.

- **Адреса:** `/api/health`, `/api/rates`, `/api/weather/$place`, `/api/weather/loc/$locationId`
- **Код:** `src/routes/api.health.ts`, `src/routes/api.rates.ts`, `src/routes/api.weather.$place.ts`, `src/routes/api.weather.loc.$locationId.ts`, `src/lib/weatherServer.ts`, `src/lib/rates.ts`
- **Таблицы:** `locations`
- **Функции базы:** `get_site_flags`
- **Приложения:** Android берёт курсы из `/api/rates` и погоду из `/api/weather/bishkek`.
- **Подробно:** `docs/deploy.md`, `docs/weather.md`, `docs/kochkor-helper.md`, `docs/catalog.md`
- **Тесты:** `e2e/smoke.spec.ts`, `e2e/currency.spec.ts`, `e2e/tour-weather.spec.ts`

### Выключатели и выкатка функций

Новую функцию включают без выкладки кода: сначала сотрудникам, потом части посетителей, потом всем.

- Выключатели «да / нет»: shop, `shop_rent`, `investors_link`, `agents_credit`. На `/admin/switches` меняют shop и `agents_credit`, `shop_rent` — на `/admin/shop`, `investors_link` — на `/admin/about`.
- Флаги выкатки: `weather_widget`, `web_push`, `organizer_analytics`, `participants_list`, `reply_templates`, `review_diff`, battle, `battle_nav`, `xp_claims`, `league_discounts`, `hotels`, `hike_guides`, `android_app`, `game`.
- Этапы: никому, сотрудникам, проценту посетителей, всем. Можно ограничить языками.
- Кому включено сейчас, хранит боевая база, снимок на 22 декабря 2026 — в `docs/project-tree.md`. В миграциях все флаги выключены.
- Новый ключ добавляют в трёх местах: проверка `site_flags_key_check` в новой миграции, `ROLLOUT_FLAGS` в коде, название в словаре админки.
- Долю посетителей проверяет только страница. База для своих функций смотрит лишь на этап.
- База сама проверяет только battle, `xp_claims`, `web_push` и `league_discounts`, остальные флаги прячут раздел лишь на странице.

- **Адреса:** `/admin/switches`
- **Код:** `src/lib/siteFlags.ts`, `src/lib/bucket.ts`, `src/components/admin/SiteSwitches.tsx`, `src/routes/admin.switches.tsx`, `src/components/FlagsProbe.tsx`
- **Таблицы:** `site_flags`
- **Функции базы:** `get_site_flags`, `admin_set_site_flag`, `admin_set_site_flag_rollout`, `admin_set_investors_link`, `staff_set_shop_rent`
- **Подробно:** `docs/flags.md`
- **Тесты:** `e2e/flag-rollout.spec.ts`, `e2e/site-switches.spec.ts`, `supabase/tests/cc_flag_rollout_test.sql`, `supabase/tests/cc_site_switches_test.sql`

### Ошибки страниц и старые вкладки

Каждая выкладка удаляет файлы прошлой версии. Вкладка, открытая раньше, один раз перезагружается сама, а ошибка страницы попадает в журнал.

- При переходе на удалённую страницу перезагружает TanStack Router, набранный текст он не проверяет. Остальные сбои загрузки (событие vite:`preloadError`) ловит `src/lib/staleBuild.ts`: он не перезагружает, если нет сети или есть набранный текст.
- Часть страницы в отдельном файле (окно, QR-код, редкий значок категории) страницу не роняет. Окно, открытое нажатием, и магазин eSIM берут страницу заново, если сайт отвечает, — после выкладки так и бывает; иначе «Форма не загрузилась» и «Повторить». Остальное страница просто не показывает.
- Вторая такая ошибка за 30 секунд показывает «Страница не загрузилась» с кнопкой «Обновить» и, если сеть есть, попадает в журнал: файла нет и в новой версии.
- Пока страница перезагружается, несостоявшаяся загрузка остаётся ошибкой, а не пустым файлом: человек видит обычную загрузку, в журнал ничего не идёт. Не перезагрузилась за 10 секунд — страница ошибки.
- Ошибку, завёрнутую React в свои слова (#520 и похожие), журнал пишет как её причину.
- Отчёт об ошибке уходит в свою базу, а не во внешний сервис. Из адреса убираются параметры, токены заменяются на [token].
- С одной вкладки уходит не больше 10 отчётов.
- Версия сборки — первые 7 знаков коммита (`VITE_RELEASE`), локально — dev.

- **Код:** `src/lib/staleBuild.ts`, `src/hooks/use-page-part.ts`, `src/components/PageError.tsx`, `src/lib/errorReport.ts`, `src/lib/release.ts`, `src/router.tsx`
- **Таблицы:** `app_errors`
- **Функции базы:** `report_client_error`
- **Подробно:** `docs/deploy.md`, `docs/errors.md`
- **Тесты:** `e2e/stale-build.spec.ts`, `e2e/page-parts.spec.ts`, `e2e/error-report.spec.ts`, `supabase/tests/cc_app_errors_test.sql`

### Переменные и секреты

Настройки лежат в четырёх местах: .env репозитория (открытые, для сборки), панель Cloudflare (сервер сайта), секреты Supabase (фоновые функции) и секреты GitHub Actions (выкладка: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `SUPABASE_ACCESS_TOKEN`, ключи Android).

- В .env сейчас восемь имён: адрес, ключ и id Supabase (по два раза), `VITE_GOOGLE_CLIENT_ID` и `VITE_SHOP`=on.
- В .env нет `VITE_POSTHOG_KEY`, `VITE_VAPID_PUBLIC_KEY` и `VITE_WHATSAPP_LOGIN`. Поэтому в сборке из main нет аналитики, подписки на уведомления браузера и входа через WhatsApp.
- Без `SUPABASE_SERVICE_ROLE_KEY` в Cloudflare не пишутся ошибки сервера.
- Без `SUPABASE_SERVICE_ROLE_KEY` в секретах GitHub выкладка не сверяет миграции.
- `ESIM_DATA_KEY` менять нельзя: выданные eSIM перестанут открываться.
- Изменение `VITE_*` действует только после новой сборки, переменные Cloudflare — через несколько секунд.

- **Код:** `wrangler.jsonc`, `vite.config.ts`, `.github/workflows/deploy.yml`, `src/integrations/supabase/client.ts`
- **Приложения:** Открытые адреса и ключи приложений — `ios/Config/Base.xcconfig`, общий для iOS и Android.
- **Подробно:** `docs/deploy.md`

## Сборка, проверки, выкладка

### Сборка сайта

Пакеты ставит Bun, собирает Vite с Rolldown и Nitro. Результат — воркер и статика в .output.

- Команды: bun install, bun run dev (порт 8080), bun run build, bun run lint, bun run format:check.
- Версии из bun.lock: React 19.2.8, TypeScript 5.9.3, Vite 8.1.7, Rolldown 1.2.1, Nitro 3.0.260603-beta, Tailwind 4.3.3, supabase-js 2.117.1.
- Пакеты сборки (@tanstack/react-router, react-start, router-plugin, vite, nitro, rolldown) закреплены и поднимаются только руками, все вместе.
- Bun не ставит пакеты моложе суток (bunfig.toml).
- В bun.lock не должно быть адресов хранилищ: это проверяет «Checks».
- TypeScript строгий: включены `noUncheckedIndexedAccess` и `exactOptionalPropertyTypes`.

- **Код:** `vite.config.ts`, `package.json`, `bun.lock`, `bunfig.toml`, `tsconfig.json`, `eslint.config.js`
- **Подробно:** `docs/deploy.md`

### Хостинг сайта

Сайт работает воркером Cloudflare. База, вход, файлы и фоновые функции — в отдельном проекте Supabase.

- wrangler.jsonc задаёт имя воркера, логи и `keep_vars`: выкладка не стирает переменные из панели Cloudflare.
- Отдельной тестовой копии сайта нет. Превью `*.workers.dev` работает с боевой базой.
- Логи — Cloudflare → Workers → tourricon → Logs.
- Откат руками: npx wrangler rollback --name tourricon.

- **Код:** `wrangler.jsonc`, `vite.config.ts`, `src/server.ts`
- **Подробно:** `docs/deploy.md`
- **Тесты:** `e2e/smoke.spec.ts`

### Проверки перед слиянием

GitHub на каждый pull request проверяет код, формат, типы, сборку, базу и поведение сайта в браузере.

- Задача «Lint, types, build»: lint, формат всех файлов (и документов), tsc, сборка, размер первой загрузки страниц (`scripts/first-load.mjs`).
- Задача «SQL tests»: отметки миграций, все SQL-тесты на чистой базе Postgres 16, сверка `types.ts`.
- Задача E2E: 117 спеков в Chromium, восемь частей, у каждой своя база.
- Если изменены только docs/, `*.md` или Android, части E2E не запускаются, остальное идёт.
- По документам проверки не запрещают слияние: правило для main в GitHub не было включено (`docs/improvement-plan.md`, В-1).
- Отдельный workflow «Nightly WebKit» каждую ночь гоняет 39 спеков из `e2e/webkit-specs.txt` и слияние не останавливает.

- **Код:** `.github/workflows/checks.yml`, `.github/workflows/nightly-webkit.yml`, `eslint.config.js`, `.prettierrc`, `.prettierignore`, `scripts/migration-marks-guard.mjs`
- **Приложения:** Android проверяет свой workflow `android.yml`. Для iOS сборки в GitHub нет.
- **Подробно:** `docs/deploy.md`, `e2e/README.md`
- **Тесты:** `scripts/migration-marks.test.mjs`

### Выкладка

Каждый push в main собирает и выкладывает сайт. После выкладки проверка заходит на tourricon.com и при сбое возвращает прежнюю версию.

- Workflows пять: `checks.yml`, `deploy.yml`, `deploy-functions.yml`, `android.yml`, `nightly-webkit.yml`.
- `deploy.yml` не смотрит, что изменилось: слияние одних документов тоже выкладывает сайт заново.
- Миграции применяют руками до слияния. Выкладка сверяет их, только если в GitHub есть секрет `SUPABASE_SERVICE_ROLE_KEY`.
- Проверка `scripts/smoke.mjs` ждёт новую версию до 90 секунд, затем открывает /, `/tours`, /en, /ky, первый тур, `/api/health` и `/api/rates`.
- `deploy-functions.yml` выкладывает все 11 функций Supabase, если push менял `supabase/functions` или config.toml.
- `android.yml` собирает тестовый APK, а с ключом в секретах — и подписанный выпуск.
- Без секретов GitHub выкладка не идёт: `CLOUDFLARE_API_TOKEN` и `CLOUDFLARE_ACCOUNT_ID` нужны сайту, `SUPABASE_ACCESS_TOKEN` — Edge-функциям.
- Между применением миграции и концом выкладки на новой базе работает прежний код сайта: миграция не должна его ломать.

- **Адреса:** `/api/health`
- **Код:** `.github/workflows/deploy.yml`, `.github/workflows/deploy-functions.yml`, `.github/workflows/android.yml`, `.github/workflows/android-release.yml`, `scripts/smoke.mjs`, `scripts/migrations-applied.mjs`
- **Таблицы:** `cc_migration_marks`
- **Функции базы:** `cc_migration_marks`
- **Edge-функции:** `apple-auth`, `booking-emails`, `contest-emails`, `esim-installation`, `esim-orders`, `push-notify`, `telegram-auth`, `telegram-notify`, `telegram-webhook`, `wallet-pass`, `whatsapp-auth`
- **Приложения:** iOS в App Store выкладывается отдельно, не из GitHub.
- **Подробно:** `docs/deploy.md`
- **Тесты:** `e2e/smoke.spec.ts`

### Миграции и типы базы

База меняется только новыми файлами SQL. Описание базы для TypeScript создаётся из них скриптом.

- В `supabase/migrations` 127 файлов, в `drizzle/migrations` 42 — замороженная копия времён Lovable. Последний файл — `20261223040000_cc_hotels.sql`.
- Каждая новая миграция заканчивается строкой со своим именем в `cc_migration_marks`. Без отметки разрешены только 83 старых файла из закрытого списка, с отметкой сейчас 40.
- Имя новой миграции должно быть позже последней слитой. Если другой PR слили раньше, файл переименовывают вместе с отметкой.
- `types.ts` создаёт `scripts/gen-types.sh`, «Checks» сверяет файл с миграциями.
- Порядок применения с нуля считает `e2e/support/migrations.mjs`: обе папки, без повторов.

- **Код:** `scripts/migration-marks-guard.mjs`, `scripts/migration-marks-unmarked.txt`, `scripts/gen-types.sh`, `src/integrations/supabase/types.ts`, `e2e/support/migrations.mjs`, `src/lib/rpc.ts`
- **Таблицы:** `cc_migration_marks`
- **Функции базы:** `cc_migration_marks`
- **Подробно:** `docs/deploy.md`, `docs/dual-mode.md`
- **Тесты:** `supabase/tests/cc_migration_marks_test.sql`, `scripts/migration-marks.test.mjs`

### Тесты базы

Каждый тест поднимает права, функции и правила на чистой базе из всех миграций.

- Запуск: `PG_ADMIN_URL`=… `scripts/sql-tests.sh`. Скрипт пересоздаёт базу `tourricon_sqltest`.
- `cc_grants_test.sql` держит список прав на таблицы, `cc_guest_functions_test.sql` — список функций, доступных гостю. Новую таблицу или гостевую функцию дописывают туда.
- `cc_update_where_test.sql` находит UPDATE и DELETE без WHERE: рабочая база такие запросы отклоняет.
- Тест не может заново применить миграцию, которую заменила более поздняя: это ловит `sql-tests-guard.mjs`.

- **Код:** `scripts/sql-tests.sh`, `scripts/sql-tests-guard.mjs`, `e2e/db/bootstrap.sql`
- **Подробно:** `docs/deploy.md`
- **Тесты:** `supabase/tests/cc_grants_test.sql`, `supabase/tests/cc_guest_functions_test.sql`, `supabase/tests/cc_update_where_test.sql`

### Тесты в браузере

Тесты проходят по сайту на локальной копии базы, собранной из всех миграций. Рабочий проект Supabase они не трогают.

- Запуск: `e2e/run.sh` с адресом локального PostgreSQL в `E2E_PG_ADMIN_URL`. Нужен Node 22.18 или новее.
- Скрипт поднимает базу `tourricon_e2e`, замену Supabase, замены внешних сервисов и сайт на порту 5188.
- Права, функции и триггеры настоящие. Заменены вход, хранилище, Realtime, Google, Telegram, WhatsApp, TransitPay, Resend, push-сервис, курсы и погода.
- Фоновые функции Supabase запускаются прямо из `supabase/functions`.
- Все спеки делят одну базу и идут по очереди. Новый спек не должен зависеть от соседей.
- Для Telegram и iPhone есть список webkit-specs.txt — 33 спека. Там же запускаются вручную перед слиянием.
- Аккаунты для тестов перечислены в `e2e/README.md`, помощники — в `e2e/support/helpers.ts`.

- **Код:** `e2e/run.sh`, `e2e/playwright.config.ts`, `e2e/support/local-supabase.mjs`, `e2e/support/postgrest-lite.mjs`, `e2e/support/helpers.ts`, `e2e/support/shards.mjs`, `e2e/webkit-specs.txt`, `e2e/db/seed.sql`
- **Приложения:** Спеки проверяют только страницы сайта для приложений (ios-app, android-app). Сами приложения они не собирают.
- **Подробно:** `e2e/README.md`
- **Тесты:** `e2e/support/shards.test.mjs`, `e2e/support/apns.test.mjs`, `e2e/support/fcm.test.mjs`, `e2e/support/push-notify.test.mjs`, `e2e/support/wallet-pass.test.mjs`, `e2e/support/smart-search.test.mjs`, `e2e/support/clean-urls.test.mjs`, `e2e/support/posthog-stub.test.mjs`

### Обновления пакетов

Dependabot по понедельникам предлагает обновления пакетов сайта, тестов, генератора типов и действий GitHub.

- Мелкие обновления одного места приходят одним pull request, крупные — отдельно, не больше пяти открытых сразу.
- Сливают только с зелёными «Checks».
- Пакеты сборки и новая мажорная версия Recharts исключены: их поднимают руками.

- **Код:** `.github/dependabot.yml`, `bunfig.toml`
- **Подробно:** `docs/deploy.md`

### Проверка здоровья репозитория

Агент читает последние слитые pull request вместе и ищет ошибки, которые видны только на их стыке. Код он не меняет.

- Запускается фразой «проверь здоровье репозитория», расписания нет.
- Результаты лежат в отдельной ветке health-audit и в main не попадают.
- У каждой находки постоянный номер HA-0001. На эти номера ссылаются комментарии в коде и документы.

- **Код:** `.claude/skills/health-audit/SKILL.md`, `scripts/health-audit/collect.mjs`, `scripts/health-audit/save.mjs`
- **Подробно:** `docs/health-audit.md`

## Документы

### Документы и карты проекта

Каждый раздел описан в docs на русском. Две карты — стека и продукта — рисует скрипт из файлов данных.

- В docs 75 файлов .md, вместе с вложенными папками — 87. Правила для изменений — `AGENTS.md`, на английском.
- Карта — файл `docs/mindmaps/<имя>.json`. Страницу и картинку создаёт node `scripts/mindmap.mjs`, картинке нужен Playwright с Chromium.
- Скрипт проверяет: id не повторяются, связи и пути существуют, глубина не больше трёх уровней, цвета 1–8, у ветки есть сторона.
- node `scripts/mindmap.mjs` --check проверяет данные карт и то, что страницы им соответствуют. Сейчас проверка проходит.
- В «Checks» эта проверка не включена, поэтому карты могут отстать незаметно.
- `roadmap.md` — список ручных шагов владельца (миграции, секреты, проверки), а не план продукта.

- **Код:** `docs/mindmaps/product.json`, `docs/mindmaps/stack.json`, `docs/mindmaps/template.html`, `scripts/mindmap.mjs`, `README.md`, `AGENTS.md`, `roadmap.md`
- **Подробно:** `docs/mindmaps/README.md`, `docs/improvement-plan.md`, `docs/improvement-status.md`

### План улучшений

План из 20 задач по надёжности, админке, модерации, организаторам и гостям. По таблице статуса все задачи разработки закрыты.

- Закрыты R1–R7, A1–A4, M1–M4, O1–O3, G1, G2.
- Открыты три пункта владельца: обязательные проверки в GitHub, адреса функций в боевой базе, резервные копии.
- Кандидаты на следующий круг: тестовый проект Supabase, общий кэш на краю сети, копия файлов хранилища.
- Общие правила для каждой задачи (одна задача — одна сессия — один PR) полезны и для новых работ.

- **Код:** `docs/improvement-plan.md`, `docs/improvement-status.md`, `roadmap.md`
- **Подробно:** `docs/improvement-plan.md`, `docs/improvement-status.md`

## По шагам

### Запрос главной страницы от посетителя до экрана

1. `src/server.ts` проверяет хост и косую черту (301), режим обслуживания (503) и файл ключа IndexNow, затем передаёт запрос приложению.
2. `src/start.ts` ставит посетителю cookie `tourricon_bucket`, если её нет.
3. Корневой маршрут `src/routes/__root.tsx` проверяет запомненный язык: для en и ky отвечает 307 на /en или `/ky`. Затем читает флаги не дольше 1,5 секунды.
4. `src/routes/index.tsx` вызывает `loadHomePage` и `loadSharePreview`. `loadHomePage` читает `get_home_page` через память сервера (`src/lib/serverCache.ts`), срок 2,5 секунды.
5. Сервер рисует HomePage и кладёт в head предзагрузку фото первого экрана, основной адрес, языковые версии и разметку.
6. `src/server.ts` добавляет заголовки защиты, no-cache и Server-Timing и отдаёт HTML.
7. Браузер оживляет страницу, узнаёт вошедшего человека, через `usePageIdle` запрашивает снаряжение и фото конкурсов, подключает Realtime.

### Администратор меняет фон или вид тура, открытые страницы обновляются

1. Форма в `/admin/home` загружает файл в хранилище site-media и вызывает `admin_upsert_hero_media`, затем `admin_set_active_hero_media`.
2. База проверяет файл через `site_media_check`, меняет активную строку `site_hero_media` и пишет журнал.
3. Триггер обновляет `site_live_signal`: эту строку видят и гости, поэтому они узнают и о скрытой категории.
4. Открытая главная слышит событие (`useLiveHeroUpdates` в `src/lib/livingHome.ts`) и через 500 мс перечитывает `get_hero_data`.
5. HTML для новых посетителей обновится не позже чем через минуту — столько живёт память сервера.

### Нажатие на вид тура под первым экраном

1. HeroCategoryStrip отмечает вид просмотренным в `localStorage` и отправляет событие `hero_category_click`.
2. type-gear ведёт в `/shop`, type-hotels пропускается, остальные — в `/tours?category=<id>`.
3. Каталог разбирает адрес в `parseCatalogSearch` и показывает отфильтрованные туры.

### Как выбирается валюта и считается «≈ 97 000 ₸»

1. `src/server.ts` кладёт страну из Cloudflare в заголовок cf-ipcountry.
2. `src/lib/currency.ts` берёт выбор из cookie `tourricon_currency`, иначе валюту страны, иначе доллары для английского и сомы для остальных.
3. Сервер пишет валюту страны в атрибут html data-country-currency, чтобы первая отрисовка в браузере совпала с серверной.
4. Если валюта не сом, браузер запрашивает `/api/rates`. Сервер читает daily.xml Нацбанка и держит его 6 часов.
5. ApproxPrice округляет сумму и ставит её рядом с ценой в сомах. В заявку идёт цена в сомах.

### Новая публичная страница на трёх языках

1. Создать три файла маршрута: `x.tsx`, en.x.tsx, ky.x.tsx с общим компонентом.
2. Добавить тексты в `ru.ts`, `en.ts` и `ky.ts`. Пропущенный ключ не пройдёт проверку типов. Кыргызский текст — на вычитку носителю.
3. Добавить адрес в `TRANSLATED_PAGES` (`src/i18n/index.ts`), иначе не работают переключатель языка, `routeTo` и запомненный язык.
4. Задать head: `staticHead` для страницы без данных или свой построитель в `src/lib/pageSeo.ts`; для нового ключа — seo.pages в трёх словарях.
5. Добавить адрес в `STATIC_PAGES` (`src/lib/sitemap.ts`), а страницу за флагом — в `FLAG_PAGES`. Новый вид сущности — ещё одна карта в SITEMAPS и файл маршрута `sitemap-<имя>`[.]`xml.ts`.
6. Закрытую страницу пометить noindex() и дописать в `public/robots.txt` для трёх языков.
7. Добавить адрес в `e2e/seo.spec.ts`. Если страница работает в Telegram или на iPhone — спек в `e2e/webkit-specs.txt`.

### От pull request до живого сайта

1. Ветка и pull request. «Checks» запускает lint, формат, типы, сборку, SQL-тесты и восемь частей E2E.
2. Если есть миграция, владелец применяет её в Supabase вручную до слияния.
3. Слияние в main запускает `deploy.yml`: сверка отметок миграций (без секрета — только предупреждение), bun install, сборка с `VITE_RELEASE`.
4. npx wrangler deploy выкладывает воркер tourricon.
5. `scripts/smoke.mjs` ждёт, пока `/api/health` пять раз подряд назовёт новую версию, и проверяет страницы и заголовки.
6. Проверка не прошла — wrangler rollback возвращает прежнюю версию, запуск красный.
7. Если изменились функции Supabase, отдельный workflow выкладывает все функции.

### Вкладка, открытая до выкладки

1. Человек переходит на страницу, код которой уже удалён с сервера.
2. TanStack Router один раз перезагружает страницу сам. Остальные случаи ловит `src/lib/staleBuild.ts` по событию vite:`preloadError`.
3. `src/lib/staleBuild.ts` не перезагружает, если нет сети, есть набранный текст или не пришла часть, без которой страница работает: окно, QR-код, значок (`usePagePart`, `useOwnPart`, `loadOptional`). У перезагрузки самого роутера таких условий нет.
4. Повтор за 30 секунд показывает PageError с кнопкой «Обновить».
5. Отдельно `src/lib/pwa.ts` сравнивает сборку с сервером и показывает «Доступно обновление».

### Выкатка новой функции по частям

1. Новая миграция заново задаёт `site_flags_key_check` со всеми прежними ключами и новым и добавляет строку с audience = off.
2. Ключ добавляют в `ROLLOUT_FLAGS` (`src/lib/siteFlags.ts`), название — в `src/i18n/staffTexts.ts`.
3. Код спрашивает `useFlag`(ключ). Пока ответа нет или миграция не применена, функция выключена.
4. Администратор в `/admin/switches` включает сотрудникам, затем проценту посетителей, затем всем.
5. Скрытая метка flags-probe на странице показывает, какие флаги включены этому браузеру.

## На чём легко ошибиться

- main — это живой сайт. Любое слияние, даже одних документов, собирает и выкладывает его: в `.github/workflows/deploy.yml` нет фильтра по файлам.
- Неприменённая миграция останавливает выкладку целиком: сайт остаётся на прошлой версии, пока её не применят и не запустят Deploy снова (`docs/deploy.md`, «Сверка миграций»). Если секрет `SUPABASE_SERVICE_ROLE_KEY` уберут из GitHub, при `MIGRATIONS_WITHOUT_KEY`: skip такой код уйдёт на сайт с одним предупреждением.
- Код, которому нужны тексты другого языка, чем у страницы, сначала загружает их: `loadDictionary` или `useDictionary`. `dictionary(lang)` до загрузки вернёт тексты языка страницы (`src/i18n/index.ts`).
- Настройки маршрута (`head`, `loader`, `validateSearch`) всех страниц лежат в первом файле, который скачивает каждый. Тексты кабинетов туда не импортируют: заголовок такой страницы — `staffHead` (`src/lib/seo.ts`).
- Страница есть на трёх языках, но без записи в `TRANSLATED_PAGES` переключатель языка уводит на главную, а язык не запоминается. Список с файлами маршрутов сверяет `e2e/seo.spec.ts`.
- Сервер не знает, кто вошёл: сессия хранится в браузере. Всё личное надо дорисовывать в браузере и заранее держать под это место, иначе страница прыгает (`src/lib/siteFlags.ts`, `src/components/home/HomeBattleSection.tsx`).
- Первая отрисовка в браузере должна совпасть с серверной. Время, `localStorage` и размер экрана читают только в эффекте, даты — по Бишкеку через `formatDateIn`. Иначе React выбросит HTML с ошибкой #418 (`src/lib/loaderRead.ts`, `src/i18n/index.ts`).
- В браузерах нет кыргызских форматов Intl. Даты и числа на кыргызском выводят только через `formatDate` и `formatNumberIn` (`src/i18n/index.ts`).
- Опоздавший ответ загрузчика нельзя класть в кэш запросов на сервере. Для этого есть `loaderRead` (`src/lib/loaderRead.ts`).
- После правки в админке HTML с сервера может быть прежним до 60 секунд. В e2e память сервера выключена, поэтому тест этого не покажет (`src/lib/serverCache.ts`).
- Каждая открытая главная держит соединение Realtime. При росте посещаемости `LIVE_MODE` переключают на focus (`src/config/live.ts`).
- Секции «Рядом с Бишкеком» и «Конные» ищутся по началу русского названия или по slug области и вида. Если новая область или новый вид не подходит ни по названию, ни по slug, секция пропадёт без ошибки (функция `get_home_feed`).
- Виды type-gear и type-hotels — не виды туров, а разделы. Триггеры `tour_categories_not_shop` и `tour_categories_not_hotels` не дают поставить в них тур (`src/lib/shopCategory.ts`, `src/lib/hotelsCategory.ts`, `supabase/migrations/20261222130000_cc_hotels_replace_homes.sql`).
- Новая миграция с флагом обязана перечислить все прежние ключи в `site_flags_key_check`. Список копируют из последней миграции, иначе пропадёт чужой ключ (`docs/flags.md`, `supabase/migrations/20261217120000_cc_hike_guides.sql`).
- Применённые миграции, папка `drizzle/migrations` и защищённые функции cc не правят. Изменение — новый файл с именем позже последнего слитого и со своей отметкой в конце (`AGENTS.md`, `scripts/migration-marks-guard.mjs`).
- Историю main нельзя переписывать: никаких force-push и amend опубликованных коммитов (`AGENTS.md`).
- Запрос UPDATE или DELETE без WHERE в функции базы проходит локально, но рабочая база его отклоняет. Для всех строк пишут where true (`supabase/tests/cc_update_where_test.sql`).
- Функция security definer по умолчанию открыта гостю. Нужны revoke и запись в списке `cc_guest_functions_test.sql`, если гость должен её вызывать (`docs/deploy.md`).
- `types.ts` не правят руками: после миграции запускают `scripts/gen-types.sh`, иначе «SQL tests» красные.
- Prettier проверяет все файлы, включая `docs/*.md` и `docs/mindmaps/*.json`. Исключены только template.html и страницы `*-mindmap.html` (.prettierignore, `.github/workflows/checks.yml`).
- Элемент, прибитый к низу экрана без var(--tabbar-offset), окажется под нижней панелью. Полноэкранное окно не из components/ui должно вызвать `useTabBarHidden()` (`docs/app-shell.md`).
- Менять `public/sw.js` без повышения REVISION нельзя: имя кэша оболочки останется прежним (`public/sw.js`).
- Название первого экрана и видов туров на кыргызском из админки не задать: полей нет, берётся текст словаря, а подпись места остаётся русской (`src/lib/hero.ts`, `docs/i18n.md`).
- Страница `/esim` всегда закрыта от поиска, даже при открытых продажах: `extraHead` ставит noindex (`src/lib/pageSeo.ts`).
- Демо-данные из поиска убирает константа `INDEX_DEMO_CONTENT`. Пробных партнёров и магазины сайт узнаёт по адресу demo-, поэтому настоящий адрес так начинать нельзя (`src/lib/pageLangs.ts`, `src/lib/shop.ts`).
- Для Telegram и iPhone мало зелёных «Checks»: они идут только в Chromium. Перед слиянием запускают «Nightly WebKit» на своей ветке (`AGENTS.md`, `.github/workflows/nightly-webkit.yml`).
- Команда wrangler требует Node 22.12 или новее, стенд e2e — 22.18. Версия для всех заданий GitHub и для своего компьютера — в `.nvmrc` (`docs/deploy.md`, `e2e/README.md`).
- Включён ли раздел на сайте, по коду не видно: флаги меняют в админке, состояние хранит боевая база (`src/lib/siteFlags.ts`).
