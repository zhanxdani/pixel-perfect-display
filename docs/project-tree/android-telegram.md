# Android, Telegram, push и WhatsApp

Родное приложение Android, Mini App и бот в Telegram, уведомления на телефоны и ссылки WhatsApp.

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Приложение Android

### Приложение Android

Родное приложение com.tourricon.app для туриста: пять вкладок, свои экраны туров, батла, поездок и чатов, виджеты. Готовы шаги 1–6 плана. Для людей оно ещё не выпущено: первый выпуск ждёт ключ владельца. Экран, которого нет на Kotlin, открывается страницей сайта внутри приложения.

- Вкладки: «Туры», «Батл», «В походе», «Чаты», «Профиль». Их список и адреса сайта, которым они отвечают, — в app/Routes.kt.
- Какой экран свой, а какой — страница сайта, решает одна функция Screen() в app/Screens.kt. Свои: каталог, страница тура, заявка, «Мои заявки», сохранённые туры, «Батл» с опытом, отметками и конкурсами, паспорт, «В походе», билет, статья, список чатов, переписка, колокольчик, настройки уведомлений, «Профиль». Всё остальное попадает в ветку else и открывается через WebScreen.
- Страницей сайта открываются: весь кабинет организатора (`/organizer`…), отзывы, друзья, личные данные, настройки, поездки вместе, страница организатора.
- Магазина, жилья и eSIM среди своих экранов нет. Ссылки на них открываются только как страницы сайта внутри приложения.
- Своих функций базы у Android нет: он вызывает те же RPC, что сайт и iPhone. Его миграций две: `20261222100000_cc_push_android.sql` для уведомлений и `20261224130000_cc_android_app.sql` для страницы `/app` и хранилища выпусков.
- На планшете и раскрытом складном список остаётся слева, а открытое из него встаёт справа. Какой экран — список, говорит `Screen.pane` в `Panes.kt`.
- От Android 8.0 (`minSdk` 26), целевая версия — Android 16 (`targetSdk` 36), `versionCode` 1, `versionName` 1.0.0.
- Адрес базы, публичный ключ и Google Client ID сборка берёт из `ios/Config/Base.xcconfig`, общего с iPhone.

- **Код:** `android/app/src/main/java/com/tourricon/app/app/Routes.kt`, `android/app/src/main/java/com/tourricon/app/app/Screens.kt`, `android/app/src/main/java/com/tourricon/app/app/Navigator.kt`, `android/app/src/main/java/com/tourricon/app/app/Panes.kt`, `android/app/src/main/java/com/tourricon/app/app/RootView.kt`, `android/app/src/main/java/com/tourricon/app/app/TourriconApplication.kt`, `android/app/src/main/java/com/tourricon/app/core/AppConfig.kt`, `android/app/build.gradle.kts`
- **Приложения:** Это и есть приложение Android. Приложение iPhone — отдельный код в ios/.
- **Подробно:** `docs/android-app.md`, `docs/android-native-plan.md`
- **Тесты:** `android/app/src/test/java/com/tourricon/app/app/RouteParserTest.kt`, `android/app/src/test/java/com/tourricon/app/app/NavigatorTest.kt`, `android/app/src/test/java/com/tourricon/app/app/PanesTest.kt`, `android/app/src/test/java/com/tourricon/app/AppStartTest.kt`, `android/app/src/test/java/com/tourricon/app/ScreenshotTest.kt`, `e2e/android-app.spec.ts`

### Android: «Туры» и заявка

Весь путь туриста от поиска до заявки сделан своими экранами: каталог с фильтрами, страница тура, заявка, «Мои заявки», сохранённые туры без сети.

- Каталог приходит одним запросом `get_tour_cards`, фильтры работают на телефоне. На английском и кыргызском текст дополнительно ищет `search_tours`.
- Виды «Снаряжение» (slug type-gear) и «Отели» (type-hotels) из каталога убраны прямо в ToursApi.categories(): этих разделов в приложении нет.
- Поездок компанией, заявок на жильё и в магазины здесь нет: строка «Остальные заявки» в «Моих заявках» открывает страницу сайта.
- Заявка уходит через `book_departure` (выезд) или `create_booking` (своя дата). Без заполненного профиля приложение ведёт на страницу сайта `/account/complete`.
- Приложение после заявки и смены её статуса не запускает рассылки само. Письмо, Telegram и push отправляет расписание базы, в течение минуты.
- Статусы заявок меняет только `change_booking_status`: отмена с причиной и «Тур состоялся».
- Сохранённые туры лежат в базе телефона tours.db вместе с фото (до четырёх), вход не нужен. Из сохранённой копии заявку отправить нельзя.
- Карты туров, которая есть на iPhone, на Android нет.

- **Адреса:** `/tours`, `/tours/$slug`, `/account/bookings`
- **Код:** `android/app/src/main/java/com/tourricon/app/features/tours/ToursApi.kt`, `android/app/src/main/java/com/tourricon/app/features/tours/ToursRoot.kt`, `android/app/src/main/java/com/tourricon/app/features/tours/TourPageScreen.kt`, `android/app/src/main/java/com/tourricon/app/features/tours/TourPageModel.kt`, `android/app/src/main/java/com/tourricon/app/features/tours/BookingSheet.kt`, `android/app/src/main/java/com/tourricon/app/features/tours/BookingForm.kt`, `android/app/src/main/java/com/tourricon/app/features/tours/MyBookings.kt`, `android/app/src/main/java/com/tourricon/app/features/tours/SavedTours.kt`
- **Таблицы:** `bookings`, `categories`, `regions`, `profiles`
- **Функции базы:** `get_tour_cards`, `search_tours`, `get_tour_page`, `get_tour_departures`, `book_departure`, `create_booking`, `change_booking_status`, `my_booking_organizer_contacts`, `track_tour`, `set_departure_waitlist`
- **Приложения:** Android: свои экраны.
- **Подробно:** `docs/android-app.md`, `docs/catalog.md`, `docs/departures.md`
- **Тесты:** `android/app/src/test/java/com/tourricon/app/features/tours/CatalogTest.kt`, `android/app/src/test/java/com/tourricon/app/features/tours/BookingFormTest.kt`, `android/app/src/test/java/com/tourricon/app/features/tours/ToursScreensTest.kt`

### Android: «В походе» и билет

Вкладка показывает ближайшую подтверждённую поездку, список «что взять», небо, погоду и статьи из памяти телефона. Там же билет с QR-кодом, карточка дня тура и напоминания. Работает в авиарежиме, если приложение хоть раз открыли с сетью.

- Поездки приходят из `my_tour_tickets`, статьи — из `get_hike_guides`, погода — с `/api/weather/bishkek`. Всё хранится в базе телефона hike.db.
- Поездки и отметки принадлежат аккаунту и стираются при выходе. Статьи общие и остаются. Отметки и своё время встречи на сервер не уходят.
- В QR-коде билета — адрес `https://tourricon.com/checkin/<id заявки>`, без имени и телефона. Гид отмечает приход на этой странице сайта.
- Карточка дня тура ставится самим телефоном: с 6 утра или за три часа до ранней встречи. На Android 16 она просит показать её «живым обновлением».
- Напоминания тоже ставит телефон: накануне в 19:00 по Бишкеку и за два часа до встречи. Поэтому сервер не шлёт `trip_reminder` в приложения.
- Точных будильников приложение не просит. На Android 12 и новее, если телефон лежит без движения, напоминание может опоздать, обычно в пределах часа.
- Сканера билетов в приложении нет, он в шаге 7 плана.

- **Адреса:** `/checkin/$bookingId`, `/api/weather/$place`
- **Код:** `android/app/src/main/java/com/tourricon/app/features/hike/HikeRoot.kt`, `android/app/src/main/java/com/tourricon/app/features/hike/HikeSection.kt`, `android/app/src/main/java/com/tourricon/app/features/hike/HikeRules.kt`, `android/app/src/main/java/com/tourricon/app/features/hike/TourDay.kt`, `android/app/src/main/java/com/tourricon/app/features/hike/TicketScreen.kt`, `android/app/src/main/java/com/tourricon/app/features/hike/HikeArticles.kt`, `android/app/src/main/java/com/tourricon/app/features/hike/HikeStore.kt`, `src/routes/checkin.$bookingId.tsx`
- **Таблицы:** `bookings`, `tour_meeting`, `hike_guides`
- **Функции базы:** `my_tour_tickets`, `get_hike_guides`, `get_tour_page`, `organizer_mark_attendance`
- **Приложения:** Android: свои экраны. Страница отметки `/checkin` — страница сайта.
- **Подробно:** `docs/android-app.md`, `docs/departures.md`, `docs/hike-guides.md`, `docs/weather.md`
- **Тесты:** `android/app/src/test/java/com/tourricon/app/features/hike/HikeRulesTest.kt`, `android/app/src/test/java/com/tourricon/app/features/hike/HikeScreensTest.kt`, `android/app/src/test/java/com/tourricon/app/features/hike/TourDayTest.kt`, `e2e/checkin.spec.ts`

### Android: «Батл», опыт и конкурсы

Вкладка «Батл» своими экранами: сезон и гонка областей, опыт, лиги и достижения, отметка похода камерой, фотоконкурсы. Тёмная в обеих темах. Прочитанное видно без сети.

- Пока сезона нет, вкладка показывает «сезон сейчас не идёт», опыт и конкурсы и никого не зовёт участвовать. Пока батл закрыт флагом, нет и опыта.
- «Отметить поход»: снимок только камерой приложения, к нему координаты, высота и время. Из галереи выбрать нельзя. Место читается, только пока открыт этот экран, без сервисов Google.
- Отметка ждёт сеть в телефоне вместе со снимком и уходит сама (ClaimQueue.kt). Повтор не создаёт вторую; отметка другого аккаунта ждёт своего автора.
- Отказ на время (лимит, заявки закрыты, сбой) не теряет отметку: есть «Отправить ещё раз».
- «Отметить поход» открывается ещё с плитки в шторке и долгим нажатием на значок приложения (CheckinShortcuts.kt).
- Конкурсы: список, страница, галерея, голос, комментарии, жалоба, подача фото с камеры или из галереи, «Мои работы».
- Отказ базы человек видит на языке телефона: русский текст пишет сама база, английский и кыргызский лежат в приложении.
- Скидок за лиги в приложении нет. Карта батла, смена области и выход — страница сайта.

- **Адреса:** `/battle`, `/contests`, `/contests/$slug`, `/account/xp`
- **Код:** `android/app/src/main/java/com/tourricon/app/features/battle/BattleRoot.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/BattleApi.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/BattleSection.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/XpScreen.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/CaptureScreen.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/CheckinScreen.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/ClaimQueue.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/HikeLocation.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/ContestScreens.kt`, `android/app/src/main/java/com/tourricon/app/features/battle/SubmitEntryScreen.kt`, `android/app/src/main/java/com/tourricon/app/features/widgets/CheckinShortcuts.kt`
- **Таблицы:** `xp_claims`, `contests`, `contest_entries`
- **Функции базы:** `get_battle`, `get_battle_feed`, `battle_join`, `get_my_xp`, `mark_xp_events_seen`, `get_xp_catalog`, `submit_xp_claim`, `my_xp_claims`, `add_xp_claim_info`, `get_contests`, `get_contest_page`, `submit_contest_entry`
- **Флаг:** xp_claims
- **Приложения:** Android: свои экраны.
- **Подробно:** `docs/android-app.md`, `docs/battle.md`, `docs/xp-claims.md`, `docs/contests.md`
- **Тесты:** `android/app/src/test/java/com/tourricon/app/features/battle/BattleRulesTest.kt`, `android/app/src/test/java/com/tourricon/app/features/battle/BattleScreensTest.kt`, `android/app/src/test/java/com/tourricon/app/features/battle/CheckinTest.kt`, `android/app/src/test/java/com/tourricon/app/features/battle/ContestsTest.kt`

### Android: паспорт и виджеты

Паспорт путешественника со штампами и картой областей и два виджета: «Следующий тур» и «Моя область». Всё показывает прочитанное последним и работает без сети.

- Паспорт открывается из «Профиля». Штампы отдаёт `my_passport`, карта умеет показать и места областей в сезоне. О новом штампе приложение сообщает окном один раз.
- Рассказа о поездке и «Итогов года», которые есть на iPhone, на Android нет.
- Контуры областей создаёт `scripts/ios-battle-map.mjs` вместе с файлом для iPhone, руками их не правят.
- Виджеты в сеть не ходят. Перерисовываются, когда на телефоне меняются поездки или батл, в полночь по Бишкеку, в час сбора и в конце тура или сезона.
- После выхода из аккаунта на виджетах не остаётся ничего личного.
- До Android 12 на виджетах нет гор, а в списке виджетов вместо картинки значок приложения.

- **Код:** `android/app/src/main/java/com/tourricon/app/features/passport/PassportScreen.kt`, `android/app/src/main/java/com/tourricon/app/features/passport/PassportSection.kt`, `android/app/src/main/java/com/tourricon/app/features/passport/KyrgyzstanMap.kt`, `android/app/src/main/java/com/tourricon/app/features/passport/KyrgyzstanMapData.kt`, `android/app/src/main/java/com/tourricon/app/features/widgets/HomeWidgets.kt`, `android/app/src/main/java/com/tourricon/app/features/widgets/WidgetRules.kt`, `android/app/src/main/java/com/tourricon/app/features/widgets/WidgetViews.kt`
- **Функции базы:** `my_passport`, `get_battle`, `my_tour_tickets`
- **Приложения:** Android: свои экраны и виджеты.
- **Подробно:** `docs/android-app.md`, `docs/ios-passport.md`, `docs/ios-widgets.md`
- **Тесты:** `android/app/src/test/java/com/tourricon/app/features/passport/PassportTest.kt`, `android/app/src/test/java/com/tourricon/app/features/widgets/WidgetsTest.kt`

### Android: «Чаты» и колокольчик

Своими экранами сделаны список переписок, сама переписка, колокольчик, жалоба и блокировка. Переписки читаются без сети, ответ ждёт связи в очереди и уходит даже при закрытом приложении.

- Три вида переписок: по заявке, с другом и с командой Tourricon. Организатор отвечает туристам на этом же экране.
- У каждого сообщения свой номер `p_client_id`. Функции `send_booking_message_once`, `send_friend_message_once` и `send_team_message_once` не отправят повтор дважды.
- Обновление — опросом, пока экран открыт: переписка раз в 5 секунд, список раз в 15, счётчики раз в минуту.
- Копии переписок лежат в chats.db, очередь отправки — в outbox.db. При выходе из аккаунта и то и другое стирается.
- Правила безопасности решает база: предупреждения по flags сообщения, отказ фильтра, пауза, жалоба `report_chat`. Приложение только подбирает слова.
- Колокольчик ведёт на свои экраны или на страницы сайта: поездка вместе, друзья, профиль человека — это страницы сайта, опыт и батл — свои экраны.

- **Адреса:** `/account/messages`, `/account/notifications`
- **Код:** `android/app/src/main/java/com/tourricon/app/features/chats/ChatsRoot.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/ConversationScreen.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/ChatsApi.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/ChatOutbox.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/Feed.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/ChatsRules.kt`, `android/app/src/main/java/com/tourricon/app/core/offline/Outbox.kt`, `android/app/src/main/java/com/tourricon/app/core/offline/OutboxWorker.kt`
- **Таблицы:** `booking_messages`, `friend_messages`, `team_messages`, `chat_sends`, `social_notifications`
- **Функции базы:** `my_booking_chats`, `my_friend_chats`, `my_team_unread`, `booking_chat`, `friend_chat`, `my_team_chat`, `send_booking_message_once`, `my_notifications`, `report_chat`, `block_user`
- **Приложения:** Android: свои экраны.
- **Подробно:** `docs/android-app.md`, `docs/booking-chat.md`, `docs/friend-chat.md`, `docs/team-chat.md`, `docs/chat-safety.md`
- **Тесты:** `android/app/src/test/java/com/tourricon/app/features/chats/ChatsRulesTest.kt`, `android/app/src/test/java/com/tourricon/app/features/chats/ChatsScreensTest.kt`, `android/app/src/test/java/com/tourricon/app/core/OutboxTest.kt`, `supabase/tests/cc_app_chats_test.sql`

### Android: уведомления

Телефон получает новости одним из двух путей. С сервисами Google они приходят сразу через Firebase. Без них приложение само спрашивает сервер примерно раз в 15 минут.

- Путь выбирает `PhonePush.kt`. Мгновенным он становится, только если телефон зарегистрирован и `my_app_push_status` отдаёт `android_ready` = true.
- `android_ready` означает: секрет `FCM_SERVICE_ACCOUNT` задан и последняя отправка не закончилась отказом ключа. Если в Google ещё ничего не отправляли, это тоже true. Пока там false, работает `NewsWorker.kt`.
- Опрос сообщает о сообщениях в чатах заявок, ответах на заявку и на заявку на жильё, свободном месте, опыте и батле. Новая заявка организатору приходит в приложение только через Google.
- О сообщениях друзей и команды телефон не уведомляет ни одним путём, видно только счётчик на вкладке.
- Сервер шлёт только data, без готового уведомления. Рисует его приложение: `Notices.kt` выбирает вид, текст и экран, core/Notifier.kt показывает.
- Виды уведомлений общие с iPhone: bookings, chat, trips, xp, battle, contests, `new_tours`. Для contests и `new_tours` событий на сервере пока нет.
- Пока на сайте выключен «Батл и опыт» («Профиль»), «Опыт» и «Батл областей» в настройках недоступны: ни то, ни другое не приходит.
- Доставка на настоящий телефон не проверена: для неё нужен проект Firebase владельца.

- **Код:** `android/app/src/main/java/com/tourricon/app/features/chats/PhonePush.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/Notices.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/NewsWorker.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/GoogleMessages.kt`, `android/app/src/main/java/com/tourricon/app/features/chats/NotificationSettingsScreen.kt`, `android/app/src/main/java/com/tourricon/app/core/Notifier.kt`, `supabase/functions/_shared/fcm.ts`, `supabase/migrations/20261222100000_cc_push_android.sql`
- **Таблицы:** `push_devices`, `push_notifications`, `push_settings`, `booking_status_history`
- **Функции базы:** `register_push_device`, `unregister_push_device`, `my_app_push_status`, `set_app_push_prefs`, `send_test_push`, `push_fcm_report`, `my_hotel_requests`
- **Edge-функции:** `push-notify`
- **Приложения:** Android: свой экран настроек. Нужны секреты `ANDROID_GOOGLE_SERVICES` (GitHub) и `FCM_SERVICE_ACCOUNT` (Supabase).
- **Подробно:** `docs/android-app.md`, `docs/push.md`, `docs/health.md`
- **Тесты:** `android/app/src/test/java/com/tourricon/app/features/chats/PhonePushTest.kt`, `android/app/src/test/java/com/tourricon/app/features/chats/NoticesTest.kt`, `supabase/tests/cc_push_android_test.sql`, `e2e/support/fcm.test.mjs`, `e2e/support/push-notify.test.mjs`, `e2e/push-notify.spec.ts`

### Android: вход и «Профиль»

Экран входа и вкладка «Профиль» — свои. Почта с паролем и Google работают в самом приложении. Telegram, WhatsApp, регистрация и забытый пароль открываются страницами сайта поверх экрана входа.

- После выхода на телефоне не остаётся ничего личного, кроме неотправленных отметок: их видит только автор. Проверяет SignOutTest.
- Гость смотрит всё, вход просят только в момент действия: SignInGate открывает экран входа и после него продолжает начатое.
- Сессия лежит в телефоне зашифрованной ключом Android Keystore и в резервную копию не попадает. Без сети человек остаётся в аккаунте.
- Вход через Google открывается во вкладке браузера и возвращается на https://tourricon.com/auth/google. Он работает, только если отпечаток ключа сборки есть в `assetlinks.json`.
- Кнопка «Войти через WhatsApp» ведёт на `/login` сайта. Там этот вход сейчас закрыт: `VITE_WHATSAPP_LOGIN` в репозитории не задан, кнопка говорит «в разработке».
- Из своих разделов в «Профиле» «Мои заявки», «Паспорт», «Уведомления» и «Оформление». Отзывы, друзья, личные данные, настройки и кабинет организатора — страницы сайта.
- Раздел «Мой бизнес» виден, если `current_organizer_id()` вернул номер.

- **Адреса:** `/login`, `/register`, `/forgot-password`, `/account/profile`, `/account/settings`
- **Код:** `android/app/src/main/java/com/tourricon/app/features/profile/ProfileRoot.kt`, `android/app/src/main/java/com/tourricon/app/features/profile/ProfileModel.kt`, `android/app/src/main/java/com/tourricon/app/core/backend/SignInScreen.kt`, `android/app/src/main/java/com/tourricon/app/core/backend/SignInGate.kt`, `android/app/src/main/java/com/tourricon/app/core/backend/SessionStore.kt`, `android/app/src/main/java/com/tourricon/app/core/backend/SessionVault.kt`, `android/app/src/main/java/com/tourricon/app/core/backend/GoogleSignIn.kt`, `public/.well-known/assetlinks.json`
- **Таблицы:** `profiles`
- **Функции базы:** `current_organizer_id`
- **Приложения:** Android: экран входа и «Профиль» свои, разделы кабинета — страницы сайта.
- **Подробно:** `docs/android-app.md`, `docs/whatsapp.md`
- **Тесты:** `android/app/src/test/java/com/tourricon/app/core/SessionStoreTest.kt`, `android/app/src/test/java/com/tourricon/app/app/SignOutTest.kt`, `android/app/src/test/java/com/tourricon/app/ScreenshotTest.kt`

### Android: страницы сайта внутри

Экран, которого нет на Kotlin, показывает страницу tourricon.com в окне приложения. Человек уже вошёл в аккаунт, потому что страница берёт сессию у приложения.

- Приложение называет себя в user agent «`TourriconApp/<версия>` NativeTabs/1». По этой строке сайт прячет свою нижнюю панель и спрашивает о сессии у приложения.
- Мост тот же, что у iPhone: `WebBridge.kt` отвечает на вопросы `src/lib/iosApp.ts` и `src/lib/iosAppSession.ts` (back, `googleSignIn`, `sessionSync`, `sessionRefresh`, `signedOut`). Шестой вопрос, share, есть только на Android: его задаёт не сайт, а внедрённый скрипт моста вместо navigator.share.
- Странице достаётся только короткоживущий access token. Вместо refresh token она получает заглушку.
- Любой адрес tourricon.com остаётся в том же окне: ссылка на тур внутри такой страницы не переводит на свой экран тура. Чужие адреса открываются в браузере.
- Сайт в приложении не прячет меню. Через него человек попадает в магазин и eSIM, если эти разделы открыты.
- Нужен Android System WebView 2021 года или новее, иначе показывается просьба обновить его.
- Карта батла, смена области и выход из него — тоже страница сайта `/battle`. Пока батл закрыт флагом, приложение на неё не ведёт.

- **Код:** `android/app/src/main/java/com/tourricon/app/core/web/WebScreen.kt`, `android/app/src/main/java/com/tourricon/app/core/web/WebModel.kt`, `android/app/src/main/java/com/tourricon/app/core/web/WebBridge.kt`, `src/lib/iosApp.ts`, `src/lib/iosAppSession.ts`, `src/components/app-shell/useGoBack.ts`, `src/integrations/supabase/client.ts`
- **Приложения:** Android и iPhone: страница сайта внутри приложения, один и тот же мост.
- **Подробно:** `docs/android-app.md`, `docs/ios-app.md`
- **Тесты:** `e2e/ios-app.spec.ts`

### Android: сборка и выпуск

GitHub Actions сверяет тексты, гоняет тесты и собирает «Tourricon тест». Сборку для людей делает отдельный «Android release»: вручную, с ветки `main` и только с ключом владельца в секретах GitHub. Карточка для Google Play подготовлена, приложение не опубликовано.

- Четыре вида сборки: release (com.tourricon.app, для сайта), play (она же для Google Play, без обновлений с сайта), preview и debug (оба com.tourricon.app.preview, «Tourricon тест»).
- APK и снимки экранов лежат в Artifacts запуска 30 дней. В репозиторий APK и ключи не кладут.
- Тексты берутся из таблиц iPhone (`ios/Tourricon/*.lproj`) и `android/strings.json` скриптом `android-strings.mjs`. Файлы `strings_shared`.xml руками не правят.
- Ключ создаёт владелец на своём компьютере: `scripts/android-key.sh`. Без секрета `ANDROID_UPLOAD_KEYSTORE_BASE64` выпуск останавливается.
- `scripts/android-release.mjs` кладёт файл и `android.json` в открытое хранилище `app`. До этого он сверяет подпись с `assetlinks.json`, номер версии и «Что нового» на трёх языках.
- В `assetlinks.json` сейчас одна запись — пробная сборка com.tourricon.app.preview. Записи для com.tourricon.app нет.
- Pull request, который трогает только android/, не запускает e2e сайта в `checks.yml`.

- **Адреса:** `/delete-account`
- **Код:** `.github/workflows/android.yml`, `.github/workflows/android-release.yml`, `scripts/android-release.mjs`, `scripts/android-key.sh`, `android/whats-new.json`, `android/app/build.gradle.kts`, `android/gradle/libs.versions.toml`, `android/strings.json`, `scripts/android-strings.mjs`, `android/store/listing.md`, `scripts/play-store-assets.mjs`, `public/.well-known/assetlinks.json`
- **Приложения:** Пробный APK из GitHub Actions. В Google Play приложения нет.
- **Подробно:** `docs/android-app.md`, `docs/android-native-plan.md`
- **Тесты:** `scripts/android-strings.test.mjs`, `scripts/android-release.test.mjs`, `e2e/android-app.spec.ts`

### Android: страница /app и обновления

Отсюда люди скачивают приложение, и отсюда же установленное приложение узнаёт о новой версии. Страница закрыта флагом `android_app`.

- И страница, и приложение читают один файл `android.json` в хранилище `app`: номер, размер, контрольная сумма, что нового. Без него страница говорит «скоро».
- На компьютере рядом с кнопкой QR-код, на iPhone — «Файл для Android», внутри приложения — «Вы уже в приложении».
- Ведут на страницу подвал сайта, «Настройки» и карточка «Установить» на телефонах с Android. В приложении для iPhone эти ссылки спрятаны стилями.
- Приложение спрашивает о новой версии раз в день, сверяет скачанный файл с суммой и открывает системную установку.
- Картинки экранов на странице рисуют тесты `SitePicturesTest`, на трёх языках.

- **Адреса:** `/app`
- **Код:** `src/components/androidApp/AndroidAppPage.tsx`, `src/lib/androidApp.ts`, `src/routes/app.tsx`, `src/components/app-shell/InstallPrompt.tsx`, `android/app/src/main/java/com/tourricon/app/features/updates/Updates.kt`, `android/app/src/main/java/com/tourricon/app/features/updates/UpdateViews.kt`, `supabase/migrations/20261224130000_cc_android_app.sql`
- **Флаг:** android_app
- **Приложения:** Android: обновления. iPhone: ссылок на страницу нет.
- **Подробно:** `docs/android-app.md`, `docs/flags.md`
- **Тесты:** `e2e/android-app.spec.ts`, `android/app/src/test/java/com/tourricon/app/features/updates/UpdatesTest.kt`, `android/app/src/test/java/com/tourricon/app/SitePicturesTest.kt`, `supabase/tests/cc_android_app_test.sql`

### Android: что осталось

План состоит из семи шагов, готовы шесть. Дальше — первый выпуск для людей и кабинет организатора.

- Первый выпуск ждёт владельца: ключ, миграция шага 6, запуск «Android release», флаг `android_app`. По порядку — в `docs/android-app.md`.
- Шаг 7: кабинет организатора и сканер билетов без сети. До него кабинет открывается страницей сайта.
- Решение владельца: в приложении нет eSIM, магазина, скидок и тарифов. Жильё в плане не упомянуто.
- У iPhone уже есть квиз, друзья, отзывы, рассказ о поездке и карта туров. Среди работ Android квиз, друзья, отзывы и рассказ отдельно не названы, а карта названа «в шаги не вошла».
- От владельца нужны проект Firebase, ключ подписи в секретах GitHub и до 2027 года — проверенный аккаунт разработчика Google.

- **Код:** `android/app/src/main/java/com/tourricon/app/app/Screens.kt`, `android/app/src/main/java/com/tourricon/app/app/Routes.kt`
- **Приложения:** План для Android; iPhone впереди по экранам.
- **Подробно:** `docs/android-native-plan.md`, `docs/ios-native-plan.md`, `docs/push.md`

## Telegram

### Telegram Mini App

Тот же tourricon.com, открытый кнопкой бота внутри Telegram. Знакомый Telegram входит в аккаунт сам, новому предлагают одно нажатие «Продолжить как …». Отдельного кода экранов нет, поэтому все разделы сайта там есть.

- Всё решает `src/lib/tma.ts`: читает данные запуска из адреса, убирает их оттуда, грузит скрипт Telegram и входит через telegram-auth/miniapp.
- Подпись `initData` проверяется токеном бота, данные годны сутки (_shared/telegram-webapp.ts).
- Режимы входа: login, link и touch. Новый аккаунт создаётся только по нажатию человека, молча — никогда.
- Стартовый параметр ведёт на страницу: `tour_<slug>`, `contest_<slug>`, `org_<slug>`, `partner_<slug>`; впереди можно поставить en_ или ky_. Для магазина параметра нет.
- Внутри Telegram нет кнопки Google, карточки «Установите», раздела push, баннера входа и барашка-помощника.
- «Назад» — кнопка самого Telegram. Всё, что прибито к низу, использует --safe-bottom.
- Сайт разрешено показывать во фрейме web.telegram.org, админку — никому (`src/server.ts`).

- **Код:** `src/lib/tma.ts`, `src/components/telegram/TelegramMiniApp.tsx`, `src/components/telegram/useMiniAppEntry.ts`, `src/components/app-shell/useGoBack.ts`, `supabase/functions/_shared/telegram-webapp.ts`, `supabase/functions/telegram-auth/index.ts`, `src/server.ts`, `src/components/app-shell/glass.css`
- **Таблицы:** `telegram_accounts`
- **Функции базы:** `telegram_sign_in`, `telegram_chat_state`
- **Edge-функции:** `telegram-auth`, `telegram-webhook`
- **Приложения:** К приложениям не относится: работает внутри Telegram.
- **Подробно:** `docs/telegram-mini-app.md`, `docs/telegram.md`
- **Тесты:** `e2e/telegram-miniapp.spec.ts`, `e2e/kochkor-telegram.spec.ts`, `e2e/webkit-specs.txt`

### Telegram-бот

Один бот присылает уведомления, даёт организатору ответить на заявку прямо в чате и открывает Mini App. Его обслуживает функция telegram-webhook.

- Команды: `/start`, `/stop`, `/help`. `/start` с одноразовым кодом привязывает чат к аккаунту сайта, код живёт 30 минут.
- Под новой заявкой кнопки «Подтвердить» и «Отклонить» (callback b:a:`<id>` и b:r:`<id>)`. После «Отклонить» бот просит причину, следующий текст человека — ответ.
- Права те же, что на сайте: `telegram_change_booking_status` выполняет смену статуса от имени этого человека.
- Кнопок ответа у заявок на снаряжение нет: они открывают сайт.
- `/stop` выключает заявки, друзей и поездки. Включить снова можно в профиле на сайте или в приложении iPhone («Профиль» → «Настройки» → «Telegram-бот»), командой бота — нельзя.
- Бота настраивают кнопкой «Настроить бота» в `/admin`: вебхук, команды на трёх языках, кнопка меню Mini App.
- Без подключённого бота организатор не может отправить тур на модерацию.

- **Код:** `supabase/functions/telegram-webhook/index.ts`, `supabase/functions/telegram-webhook/texts.ts`, `supabase/functions/_shared/telegram-api.ts`, `src/lib/telegram.ts`, `src/components/account/TelegramSection.tsx`, `src/components/telegram/TelegramConnect.tsx`, `src/components/admin/TelegramSetupCard.tsx`
- **Таблицы:** `telegram_accounts`, `telegram_link_tokens`, `telegram_pending_actions`, `telegram_settings`
- **Функции базы:** `telegram_link_chat`, `telegram_chat_user`, `telegram_chat_state`, `telegram_change_booking_status`, `telegram_booking_brief`, `create_telegram_link_token`, `my_telegram_status`, `telegram_set_notify`
- **Edge-функции:** `telegram-webhook`
- **Подробно:** `docs/telegram.md`, `docs/telegram-mini-app.md`
- **Тесты:** `e2e/telegram.spec.ts`, `supabase/tests/cc_telegram_test.sql`

### Отправка в Telegram

Все сообщения бота сначала попадают в очередь в базе, затем их отправляет функция telegram-notify. Очередей четыре: заявки, друзья и опыт, магазин, переписка с оповещениями команды.

- Функция берёт из каждой очереди до 20 сообщений за раз и отмечает каждое отправленным или неудачным, всего до 5 попыток.
- Запускают её сайт и оба приложения (не чаще раза в 10 секунд на всех), вебхук бота и задание telegram-notify-kick каждую минуту.
- Предел — одно сообщение в секунду в чат и 25 в секунду всего. Если человек заблокировал бота, чат помечается и попыток больше нет.
- Кнопка на страницу сайта в личном чате открывает Mini App, в групповом чате магазина это обычная ссылка.
- Незнакомые виды функция не получает только из очередей магазина и переписки: у них есть список `p_kinds`. У очереди друзей и опыта такого отбора нет, а в очереди заявок новый вид выдаётся любой версии функции, пока для него не добавят отдельный параметр p_… в `telegram_notifications_claim`.
- Эта же функция удаляет файлы стёртых туров и товаров (`trash.ts`).

- **Код:** `supabase/functions/telegram-notify/index.ts`, `supabase/functions/telegram-notify/templates.ts`, `supabase/functions/telegram-notify/social.ts`, `supabase/functions/telegram-notify/shop.ts`, `supabase/functions/telegram-notify/chat.ts`, `supabase/functions/telegram-notify/trash.ts`, `supabase/migrations/20261129180000_cc_worker_schedule.sql`
- **Таблицы:** `telegram_notifications`, `telegram_social_notifications`, `telegram_shop_notifications`, `telegram_chat_notifications`, `telegram_settings`, `storage_purge`
- **Функции базы:** `telegram_notifications_claim`, `telegram_social_claim`, `telegram_shop_claim`, `telegram_chat_claim`, `telegram_notifications_mark`, `telegram_notify_kick`, `telegram_notifications_ping`
- **Edge-функции:** `telegram-notify`
- **Подробно:** `docs/telegram.md`, `docs/deploy.md`, `docs/errors.md`
- **Тесты:** `supabase/tests/cc_worker_schedule_test.sql`, `supabase/tests/cc_telegram_test.sql`

### Telegram: заявки и туры

Сообщения о заявках на туры, о модерации тура и о входе. Все тексты на трёх языках лежат в `templates.ts`, очередь — `telegram_notifications`.

- Организатору о заявке: `booking_new`, `booking_reminder` (через 12 и 36 часов без ответа), `booking_cancelled_by_tourist`, `xp_tourist_completed` (можно оспорить).
- Туристу о заявке: `booking_accepted`, `booking_rejected`, `booking_cancelled_by_organizer`, `booking_completed` (оставить отзыв), `trip_reminder` (накануне в 19:00), `seat_free` (освободилось место).
- Организатору о туре: `tour_edited`, `tour_published`, `tour_rejected`, `tour_purge_soon`.
- Прочее: `whatsapp_login` (новый вход через WhatsApp) и test (проверка из профиля).
- Большинство приходит, если включено «Заявки в Telegram» (`notify_bookings`), бот подключён и не заблокирован.
- Заявки на снаряжение сюда не входят, у них свои виды.

- **Код:** `supabase/functions/telegram-notify/templates.ts`, `supabase/functions/_shared/tour-rejection.ts`, `supabase/functions/_shared/league-discount.ts`, `drizzle/migrations/0027_cc_telegram.sql`, `supabase/migrations/20261207130000_cc_xp_auto.sql`, `supabase/migrations/20261201163000_cc_booking_nudges_active.sql`, `supabase/migrations/20261118120000_cc_telegram_trip_reminder.sql`
- **Таблицы:** `telegram_notifications`
- **Функции базы:** `booking_notify`, `booking_nudges`, `telegram_trip_reminders_enqueue`, `telegram_notifications_claim`
- **Edge-функции:** `telegram-notify`
- **Подробно:** `docs/telegram.md`, `docs/booking-emails.md`, `docs/moderators.md`, `docs/kochkor-helper.md`, `docs/departures.md`
- **Тесты:** `supabase/tests/cc_booking_nudges_test.sql`, `supabase/tests/cc_telegram_trip_reminder_test.sql`, `supabase/tests/cc_tour_rejection_test.sql`, `e2e/booking-nudges.spec.ts`, `e2e/tour-rejection.spec.ts`

### Telegram: друзья и опыт

Сообщения о друзьях, поездках вместе и событиях опыта. Очередь — `telegram_social_notifications`, переключатель в профиле свой (`notify_social`).

- Виды: `friend_request`, `trip_invite`, `trip_join_request`, `trip_member_joined`, `trip_status`, xp.
- `trip_status` бывает accepted, rejected, completed, cancelled, approved и dropped.
- xp несёт событие: `achievement_unlocked`, `league_up`, `league_down`, `claim_decided`, `battle_region_place`, `battle_season_ending`, `season_result`. Тексты общие с push — _shared/xp-texts.ts.
- События опыта раз в 5 минут раскладывает `xp_events_deliver()`: в колокольчик, Telegram и push. Общий выключатель — `profiles.notify_xp`.
- Кнопки открывают друзей, поездку `/trips/<код>`, `/account/xp` или `/battle`.

- **Код:** `supabase/functions/telegram-notify/social.ts`, `supabase/functions/_shared/xp-texts.ts`, `supabase/migrations/20261106120000_cc_social.sql`, `supabase/migrations/20261207190000_cc_xp_invites_notify.sql`
- **Таблицы:** `telegram_social_notifications`, `social_notifications`, `xp_events`
- **Функции базы:** `telegram_social_claim`, `telegram_social_mark`, `xp_events_deliver`, `set_telegram_social_notifications`
- **Edge-функции:** `telegram-notify`
- **Подробно:** `docs/telegram.md`, `docs/social.md`, `docs/xp.md`
- **Тесты:** `supabase/tests/cc_social_test.sql`, `supabase/tests/cc_xp_invites_notify_test.sql`, `e2e/social.spec.ts`

### Telegram: снаряжение

Сообщения магазина «Снаряжение»: очередь `telegram_shop_notifications`. Через неё же идут сообщения [«Отелей»](#telegram-отели).

- Виды (`shop.ts`): `shop_request_new`, `shop_request_status`, `shop_application_new`, `shop_application_result`, `shop_item_reviewed`, `shop_review_new`, `shop_item_purge_soon`, `shop_deleted`, `shop_purge_soon`.
- Сообщения ставит `shop_account_notify()`. Если у человека нет подключённого бота, сообщение не создаётся.
- Владельцу магазина и персоналу пишут по-русски, покупателю — на языке заявки.

- **Код:** `supabase/functions/telegram-notify/shop.ts`, `supabase/migrations/20261120100000_cc_shop_sellers.sql`, `supabase/migrations/20261223040000_cc_hotels.sql`
- **Таблицы:** `telegram_shop_notifications`, `shop_sellers`
- **Функции базы:** `telegram_shop_claim`, `telegram_shop_mark`, `shop_account_notify`
- **Edge-функции:** `telegram-notify`
- **Приложения:** В приложениях уведомлений о магазине нет.
- **Подробно:** `docs/shop.md`, `docs/telegram.md`, `docs/trash.md`
- **Тесты:** `supabase/tests/cc_shop_sellers_test.sql`, `e2e/shop.spec.ts`

### Telegram: отели

Девять видов сообщений раздела «Отели». Идут через очередь магазина `telegram_shop_notifications`, тексты и кнопки — в своём файле `hotels.ts`.

- Команде: `hotel_application_new` (новая анкета), `hotel_submitted` (объект на проверку), `hotel_request_new`, `hotel_request_reminder` и `hotel_request_cancelled`, если владелец сам заявку не увидит.
- Владельцу по-русски: `hotel_reviewed`, `hotel_request_new`, `hotel_request_reminder` (сутки без ответа), `hotel_request_cancelled`, `hotel_review_new`. Ответ на анкету, `hotel_application_result`, — на языке анкеты.
- Гостю на языке заявки: `hotel_request_status` — приняли (с адресом и WhatsApp владельца), отказали, отменили или не ответили до заезда.
- Кнопки гостя ведут на `/account/bookings?tab=hotels` и `/hotels/<адрес>`.
- О заявках те же люди получают и письмо, а гость — ещё и уведомление на телефон: [кто и как узнаёт](../hotels.md#кто-и-как-узнаёт). Слова общие, `_shared/stay-texts.ts`.

- **Код:** `supabase/functions/telegram-notify/hotels.ts`, `supabase/functions/_shared/stay-texts.ts`, `supabase/functions/_shared/message-format.ts`, `supabase/functions/telegram-notify/shop.ts`, `supabase/migrations/20261223040000_cc_hotels.sql`, `supabase/migrations/20261224100000_cc_hotels_answers.sql`
- **Таблицы:** `telegram_shop_notifications`
- **Функции базы:** `telegram_shop_claim`, `telegram_shop_mark`, `shop_account_notify`, `_hotel_host_notify`, `_hotel_guest_notify`, `_hotel_staff_notify`, `hotels_remind`
- **Edge-функции:** `telegram-notify`
- **Флаг:** hotels
- **Приложения:** Гостю приходит уведомление об ответе (`hotel_request_status`); оно открывает страницу сайта.
- **Подробно:** `docs/hotels.md`, `docs/telegram.md`
- **Тесты:** `e2e/hotels-admin.spec.ts`, `e2e/hotels-answers.spec.ts`, `supabase/tests/cc_hotels_test.sql`, `supabase/tests/cc_hotels_answers_test.sql`

### Telegram: переписка и сбои

Сообщения из чатов сайта, решения модераторов и оповещения о сбоях. Очередь — `telegram_chat_notifications`.

- Людям: `chat_message` (по заявке), `friend_message` (от друга), `team_message` (от команды), `chat_warned` и `chat_restricted` (решения модератора), `legal_update` (новая редакция Политики).
- Команде по-русски: `chat_report_new` (жалоба), `chat_signal` (сигнал фильтра), `team_inbox` (написали команде), `ops_alert` (сбой сайта, только администраторам).
- О чате заявки и о друге приходит одно сообщение на пачку: пока человек не прочитал прошлое, новые 15 минут не шлются.
- Если в тексте ссылка, карта или просьба о деньгах, бот присылает уведомление без текста. В остальных ссылки заменяются на «[ссылка]».
- `ops_alert` ставит `ops_check()` раз в 5 минут, кнопка ведёт на `/admin/health`.

- **Код:** `supabase/functions/telegram-notify/chat.ts`, `supabase/migrations/20261127200000_cc_booking_chat.sql`, `supabase/migrations/20261127230000_cc_friend_chat.sql`, `supabase/migrations/20261128000000_cc_chat_reports.sql`, `supabase/migrations/20261128160000_cc_team_chat.sql`, `supabase/migrations/20261130120000_cc_ops_alerts.sql`
- **Таблицы:** `telegram_chat_notifications`, `booking_messages`, `chat_reports`
- **Функции базы:** `telegram_chat_claim`, `telegram_chat_mark`, `ops_check`
- **Edge-функции:** `telegram-notify`
- **Подробно:** `docs/telegram.md`, `docs/booking-chat.md`, `docs/friend-chat.md`, `docs/team-chat.md`, `docs/chat-safety.md`, `docs/errors.md`
- **Тесты:** `supabase/tests/cc_booking_chat_test.sql`, `supabase/tests/cc_ops_alerts_test.sql`, `e2e/booking-chat.spec.ts`, `e2e/ops-alerts.spec.ts`, `e2e/team-chat.spec.ts`

## Push, PWA и WhatsApp

### Push-уведомления

Одна очередь `push_notifications` и одна функция push-notify для трёх получателей: браузеров, приложения iPhone и приложения Android. Видов событий девять.

- Виды: `booking_new`, `booking_accepted`, `booking_rejected`, `booking_cancelled`, `chat_message`, `trip_reminder`, `seat_free`, xp, test. Тексты — push-notify/templates.ts, для xp — _shared/xp-texts.ts.
- Получателей решает `_push_enqueue()` при постановке и пишет в `push_notifications`.targets: web, ios, android.
- В браузеры пускает флаг `web_push`. На приложения он не действует: им достаточно зарегистрированного телефона.
- `trip_reminder` идёт только в браузер, приложения напоминают сами. Опыт и батл в приложениях выключены, пока человек не включит.
- Сбой у Google оставляет уведомления Android в очереди до следующего запуска; отказ ключу завершает их и виден на пульте.
- Без VAPID, ключа Apple и ключа Firebase функция ничего не отправляет, очередь ждёт. Состояние ключей Apple и Firebase видно на `/admin/health`.
- Отправку запускает `pg_cron` каждую минуту (push-notify-kick), а сразу после события — сайт и приложения (не чаще раза в 10 секунд на всех).
- О магазине, друзьях, команде и модерации туров push нет.

- **Код:** `supabase/functions/push-notify/index.ts`, `supabase/functions/push-notify/templates.ts`, `supabase/functions/_shared/apns.ts`, `supabase/functions/_shared/fcm.ts`, `supabase/migrations/20261202110000_cc_web_push.sql`, `supabase/migrations/20261218130000_cc_push_devices.sql`, `supabase/migrations/20261222100000_cc_push_android.sql`
- **Таблицы:** `push_notifications`, `push_devices`, `push_subscriptions`, `push_settings`
- **Функции базы:** `_push_enqueue`, `push_notifications_claim`, `push_notifications_mark`, `push_device_report`, `push_subscription_report`, `push_notify_kick`, `push_trip_reminders_enqueue`
- **Edge-функции:** `push-notify`
- **Флаг:** web_push
- **Приложения:** iPhone через Apple, Android через Firebase. Настоящая доставка на телефоны не проверена.
- **Подробно:** `docs/push.md`, `docs/health.md`, `docs/deploy.md`
- **Тесты:** `supabase/tests/cc_web_push_test.sql`, `supabase/tests/cc_push_devices_test.sql`, `supabase/tests/cc_push_android_test.sql`, `e2e/push-notify.spec.ts`, `e2e/support/apns.test.mjs`, `e2e/support/fcm.test.mjs`, `e2e/support/push-notify.test.mjs`

### Уведомления в браузере

Человек включает уведомления в профиле или после первой заявки, и браузер показывает их при закрытом сайте. Сейчас включить их нельзя: публичный ключ `VITE_VAPID_PUBLIC_KEY` в .env репозитория не задан.

- Без публичного ключа подписаться нельзя, даже если флаг `web_push` включён: `pushSupport()` отвечает unsupported. Исключение — iPhone вне экрана «Домой»: там ответ ios-install приходит раньше проверки ключа, и после заявки человеку всё равно предлагают добавить сайт на экран «Домой».
- Подписку хранит `push_subscriptions`: до 10 браузеров на аккаунт, адрес только из списка push-сервисов.
- Показывает и открывает уведомление `public/sw.js`. Внутри уведомления только путь страницы, текста сообщения чата нет.
- Три категории общие с приложениями: заявки, чат, поездки.
- На iPhone работает только у сайта, добавленного на экран «Домой». Внутри Telegram и в приложениях раздела нет.
- Предложение включить показывается один раз на браузер, после отправленной заявки.

- **Адреса:** `/account/profile`, `/account/settings`
- **Код:** `src/lib/push.ts`, `public/sw.js`, `src/components/account/PushSection.tsx`, `src/components/booking/PushOffer.tsx`, `src/components/account/pages/SettingsPage.tsx`, `supabase/migrations/20261202110000_cc_web_push.sql`
- **Таблицы:** `push_subscriptions`
- **Функции базы:** `save_push_subscription`, `delete_push_subscription`, `my_push_status`, `set_push_prefs`, `send_test_push`
- **Edge-функции:** `push-notify`
- **Флаг:** web_push
- **Приложения:** В приложениях отсутствует: у них свои уведомления.
- **Подробно:** `docs/push.md`, `docs/flags.md`
- **Тесты:** `e2e/push-subscribe.spec.ts`, `e2e/push-worker.spec.ts`, `e2e/push-notify.spec.ts`, `supabase/tests/cc_web_push_test.sql`

### Сайт как приложение (PWA)

На телефоне вошедший человек видит нижнюю панель из пяти вкладок. Сайт можно добавить на экран «Домой», без сети он показывает экран «Нет соединения».

- Вкладки задаёт `tabs.ts`. Турист: «Главная», «Поиск», «Поездки», «Конкурсы», «Профиль». Организатор: «Сводка», «Туры», «Заявки», «Отзывы», «Профиль».
- У магазина своей вкладки нет: в него ведут «Профиль», меню и каталог.
- Сервис-воркер хранит только оболочку и файлы `/assets`. Страницы и запросы к базе всегда идут из сети. В приложении Android он страницы не трогает: экран «Нет соединения» там свой.
- После новой сборки сайт сам замечает её и показывает сверху «Доступно обновление».
- Карточка «Установите» показывается сразу после регистрации или с третьего визита и прячется на 14 дней. На Android с включённым флагом `android_app` она ведёт на страницу приложения `/app`.
- Гостю на экране уже 768 px внизу показывается карточка «Войти / Регистрация» вместо панели. Её нет в каталоге и на страницах туров, на страницах входа, в кабинетах и внутри Telegram.
- Всё, что прибито к низу, ставится на bottom: var(--tabbar-offset).

- **Код:** `src/lib/pwa.ts`, `public/manifest.webmanifest`, `public/sw.js`, `public/offline.html`, `src/components/app-shell/tabs.ts`, `src/components/app-shell/AppTabBar.tsx`, `src/components/app-shell/InstallPrompt.tsx`, `src/components/app-shell/GuestAuthBar.tsx`
- **Приложения:** В приложениях панель сайта скрыта, вкладки рисует приложение.
- **Подробно:** `docs/app-shell.md`
- **Тесты:** `e2e/app-shell.spec.ts`, `e2e/app-mode.spec.ts`, `e2e/auth-bar.spec.ts`, `e2e/profile-hub.spec.ts`

### «Написать в WhatsApp»

На странице тура и организатора турист одним нажатием открывает чат с организатором, где уже написано, про какой тур он спрашивает. Сообщение отправляет сам человек, Tourricon ничего не шлёт и не платит.

- Номер берётся из tours.whatsapp, а если он пуст — из `organizer_profiles.public_whatsapp`.
- `public_whatsapp` заполняет триггер, только когда организатор включил «Показывать кнопку всем» (`whatsapp_public`).
- Номер из профиля без этого переключателя турист видит лишь после подтверждения заявки.
- Нажатие на странице тура считает `track_tour`('whatsapp'), организатор видит число в «Мои туры».
- В приложениях iPhone и Android кнопка своя, на странице тура, и тоже считает нажатие.

- **Адреса:** `/tours/$slug`, `/organizers/$slug`
- **Код:** `src/components/tours/WhatsAppButton.tsx`, `src/components/booking/BookingCard.tsx`, `src/components/organizer/OrganizerPageView.tsx`, `src/components/organizer/OrganizerProfileForm.tsx`, `src/lib/contactLinks.ts`, `supabase/migrations/20261119120000_cc_whatsapp_links.sql`, `android/app/src/main/java/com/tourricon/app/features/tours/TourSections.kt`
- **Таблицы:** `tours`, `organizer_profiles`, `tour_daily_stats`
- **Функции базы:** `set_tour_whatsapp`, `my_tour_whatsapp_stats`, `track_tour`, `wa_digits`
- **Приложения:** iOS и Android: своя кнопка на странице тура.
- **Подробно:** `docs/whatsapp-button.md`, `docs/top-picks.md`
- **Тесты:** `e2e/whatsapp-button.spec.ts`

### WhatsApp: вход

Человек отправляет нам в WhatsApp готовое сообщение с кодом, и сайт входит в аккаунт. Уведомлений о заявках в WhatsApp нет. Сейчас вход закрыт: кнопка пишет «в разработке».

- Вход открывает переменная сборки `VITE_WHATSAPP_LOGIN`=on. В .env и в деплое она не задана.
- Наружу уходит один вид сообщения — платный шаблон с кодом (запасной способ, `/start`). На входящие сообщения мы не отвечаем: любой ответ Meta считает платным.
- О новом входе через WhatsApp владельцу аккаунта пишет Telegram-бот (вид `whatsapp_login`).
- Администраторы и модераторы войти сообщением не могут.
- Шаги настройки и состояние — на странице `/admin/whatsapp`.

- **Адреса:** `/admin/whatsapp`, `/login`
- **Код:** `supabase/functions/whatsapp-auth/index.ts`, `supabase/functions/whatsapp-auth/message.ts`, `supabase/functions/whatsapp-auth/code.ts`, `supabase/functions/whatsapp-auth/common.ts`, `src/lib/whatsapp.ts`, `src/components/auth/WhatsAppSignIn.tsx`, `src/components/account/WhatsAppSection.tsx`, `src/components/admin/WhatsAppSetup.tsx`
- **Таблицы:** `whatsapp_accounts`, `whatsapp_login_requests`
- **Функции базы:** `whatsapp_request_issue`, `whatsapp_request_confirm`, `whatsapp_request_poll`
- **Edge-функции:** `whatsapp-auth`
- **Флаг:** VITE_WHATSAPP_LOGIN (переменная сборки)
- **Приложения:** На Android кнопка ведёт на `/login` сайта, где вход закрыт.
- **Подробно:** `docs/whatsapp.md`, `docs/deploy.md`
- **Тесты:** `e2e/whatsapp-message.spec.ts`, `e2e/whatsapp.spec.ts`, `supabase/tests/cc_whatsapp_message_test.sql`, `supabase/tests/cc_whatsapp_test.sql`

## По шагам

### Заявка на тур из приложения Android

1. `ToursRoot.kt` показывает каталог из `get_tour_cards`, нажатие открывает `TourPageScreen.kt` (`get_tour_page`, `get_tour_departures`).
2. «Оставить заявку» идёт через SignInGate: гость сначала входит.
3. TourPageModel.meet() проверяет, не свой ли это тур, нет ли открытой заявки и заполнен ли профиль. Незаполненный профиль ведёт на страницу сайта `/account/complete`.
4. `BookingForm.kt` проверяет поля, ToursApi.book() вызывает `book_departure` или `create_booking`.
5. Триггеры базы ставят письмо, сообщение Telegram (`booking_new`) и push (`booking_new`) организатору.
6. Приложение рассылку не запускает: её отправляют задания `pg_cron` booking-emails-kick, telegram-notify-kick и push-notify-kick в течение минуты.
7. Ответ организатора приходит уведомлением, экран BookingScreen в `MyBookings.kt` показывает контакты и билет.

### Уведомление на Android через Google

1. PhonePush.sync() просит имя телефона у Firebase и вызывает `register_push_device` с `p_platform` = 'android'.
2. Триггер события вызывает `_push_enqueue()`: он проверяет переключатели человека и пишет строку в `push_notifications` с targets.
3. `push_notify_kick()` или сайт запускает функцию push-notify.
4. `push_notifications_claim` отдаёт строку вместе с телефонами в поле android, _shared/fcm.ts отправляет data в Google.
5. Ответ Google записывают `push_device_report` и `push_fcm_report`. Мёртвый телефон удаляется.
6. GoogleMessagesService передаёт data в PhonePush.received(), `Notices.kt` строит текст и экран, `Notifier.kt` показывает.
7. Нажатие открывает адрес сайта, RouteParser в `Routes.kt` переводит его в экран.

### Новости на Android без сервисов Google

1. `my_app_push_status` вернул `android_ready` = false, либо в сборке нет `google-services.json`, либо телефон без сервисов Google.
2. PhonePush.sync() включает NewsWorker: примерно раз в 15 минут при наличии сети.
3. `lookForNews()` читает `my_booking_chats`, `booking_status_history`, `my_hotel_requests` и `my_notifications`.
4. Новое определяется только по времени сервера. Первый запуск ничего не показывает, а запоминает точку отсчёта.
5. Показывается не больше шести уведомлений за раз. Как только заработает Google, опрос выключается.

### Страница сайта внутри приложения и общая сессия

1. `Screens.kt` не нашёл своего экрана и открыл WebScreen с адресом route.`webPath`.
2. AppConfig.`siteUrl()` добавляет язык, WebModel ставит user agent TourriconApp/… NativeTabs/1.
3. До скриптов страницы внедряется мост WebBridge.SCRIPT, сайт видит window.webkit.`messageHandlers`.tourricon.
4. `src/lib/iosAppSession.ts` спрашивает `sessionSync`, приложение отвечает своей сессией или берёт сессию страницы.
5. Обновляет токен только приложение (`sessionRefresh`). «Выйти» на странице выходит и в приложении.
6. «Назад» без истории вызывает `iosAppBack()`, приложение закрывает экран.

### Как заменить страницу сайта своим экраном Android

1. Добавить или найти маршрут в app/Routes.kt: `webPath`, вкладка, разбор адреса в RouteParser.
2. Написать экран в `features/<раздел>/`, запросы — через Backend.rpc, работу без сети — через Outbox и Kept.
3. Заменить ветку в Screen() или TabRoot() файла app/Screens.kt.
4. Тексты взять из таблиц `ios/Tourricon/*.lproj` через `android/strings.json` и node `scripts/android-strings.mjs`, свои слова — в res/values*`/strings.xml`.
5. Поправить `RouteParserTest.kt` и добавить тест экрана поверх `ScreenTest.kt`.
6. Обновить `docs/android-app.md` и таблицу шагов в `docs/android-native-plan.md`.

### Запуск Telegram Mini App

1. Человек нажимает кнопку меню бота, «Открыть Tourricon» или кнопку в сообщении.
2. `tma.ts` читает данные запуска из фрагмента адреса, кладёт в `sessionStorage` и убирает из адреса.
3. AuthProvider ждёт `miniAppSession()` не дольше 7 секунд.
4. telegram-auth/miniapp проверяет подпись и находит аккаунт по `telegram_accounts.telegram_id`.
5. Аккаунт есть — сайт получает `token_hash` и входит. Аккаунта нет — показывается шторка «Продолжить как …».
6. Главная страница переводит на нужный адрес по стартовому параметру или языку (`useMiniAppEntry`).

### Сообщение бота от события до кнопки

1. Триггер или функция базы ставит строку в одну из четырёх очередей с уникальным `dedupe_key`.
2. telegram-notify забирает строки функцией claim. Старая версия функции не получает незнакомые виды магазина и переписки; в очередях заявок и друзей отбора по новому виду нет.
3. Текст строит файл вида: `templates.ts`, `social.ts`, `shop.ts` или `chat.ts`.
4. Сообщение уходит через _shared/telegram-api.ts, результат пишет функция mark.
5. Кнопка-ссылка открывает Mini App. Кнопка b:a или b:r приходит в telegram-webhook и меняет статус заявки через `telegram_change_booking_status`.

### Как добавить новый вид сообщения или push

1. Новой миграцией расширить проверку видов: `telegram_shop_notifications_kind_check` для магазина и «Отелей», `push_notifications_kind_check` для push.
2. Поставить строку в очередь: `shop_account_notify()` для Telegram, `_push_enqueue()` для push.
3. Telegram: добавить вид в список видов своего файла и шаблон на трёх языках. У магазина это `shop.ts`, у «Отелей» — `hotels.ts`, общее у них — `_shared/message-format.ts`.
4. Push: добавить вид в PushKind и тексты в push-notify/templates.ts, срок жизни в TTL в push-notify/index.ts, маршрут в `apnsRoute()` в _shared/apns.ts.
5. Android: незнакомый вид покажется как «Заявки» и откроет path. Для своего вида правят `Notices.kt`.
6. Добавить SQL-тест и e2e, выложить миграцию раньше функции.

### Обновление установленного сайта

1. Сайт при возвращении на экран, при появлении сети и раз в полчаса сравнивает свой файл `/assets/index-`….js с серверным (`src/lib/pwa.ts`).
2. Файлы разные — `UpdateToast.tsx` показывает сверху «Доступно обновление».
3. «Обновить» перезагружает страницу, она регистрирует `/sw.js?v=<`новая сборка>.
4. Новый воркер сразу берёт управление и удаляет старый кеш оболочки.

## На чём легко ошибиться

- Экран Android включается только в app/Screens.kt. Маршрут без своей ветки молча откроется страницей сайта (`android/app/src/main/java/com/tourricon/app/app/Screens.kt`).
- «Магазина в приложении нет» верно только для своих экранов. Страницы сайта внутри приложения показывают обычное меню со снаряжением и eSIM: SiteHeader не проверяет, что открыт в приложении (`src/components/SiteHeader.tsx`, `src/lib/iosApp.ts`).
- `isIosApp()` и `hasNativeTabs()` относятся и к Android: приложение Android называет себя так же. Правка «только для iPhone» по этим функциям изменит и Android (`src/lib/iosApp.ts`).
- Ссылка на тур внутри страницы сайта не откроет свой экран тура: WebModel оставляет любой адрес tourricon.com в том же окне (`android/app/src/main/java/com/tourricon/app/core/web/WebModel.kt`).
- Тесты Android читают фото из `public/demo/homes` (son-kul-1, son-kul-2, karakol-winter-1, arslanbob-1). Если удалить эти файлы, тесты сломаются, а workflow Android на такой PR не запустится: public/ нет среди его путей (`android/app/src/test/java/com/tourricon/app/features/hike/HikeScreensTest.kt`, `.github/workflows/android.yml`).
- После правки `ios/Tourricon/*.lproj` нужно запустить node `scripts/android-strings.mjs`, иначе проверка «Android» в GitHub упадёт (`scripts/android-strings.mjs`).
- Текст со словами iPhone, Apple, Wallet или App Store скрипт в Android не пропустит. Ему нужна своя версия в `android/strings.json` (`scripts/android-strings.mjs`).
- Сборка Android берёт адрес базы и ключи из `ios/Config/Base.xcconfig`. Переименовали поле там — сломалась сборка Android (`android/app/build.gradle.kts`).
- Вход через Google и открытие ссылок в приложении работают, только если отпечаток ключа сборки есть в `assetlinks.json` на живом сайте. Для com.tourricon.app записи ещё нет (`public/.well-known/assetlinks.json`).
- `/app` на сайте — страница приложения для Android, а не «сайт как приложение»: тот живёт в `src/lib/pwa.ts` (`src/routes/app.tsx`).
- Обновление Android ставится, только если подписано тем же ключом. Потерянный ключ означает переустановку у всех (`docs/android-native-plan.md`).
- `push_notifications_ping()` отвечает «нет», пока флаг `web_push` выключен. Тогда сайт и приложения не могут запустить push-notify сразу, «Проверить» и сообщения чата ждут задания раз в минуту (`supabase/migrations/20261202110000_cc_web_push.sql`).
- Флаг `web_push` не выключает push в приложениях: телефону достаточно регистрации (`supabase/migrations/20261222100000_cc_push_android.sql`, `_push_enqueue`).
- Новый вид push нужно добавить сразу в нескольких местах: `push_notifications_kind_check`, PushKind, TTL, `apnsRoute`. Иначе строка не вставится или не соберётся текст (`supabase/functions/push-notify/index.ts`, `supabase/migrations/20261218130000_cc_push_devices.sql`).
- Новый вид сообщения Telegram сначала добавляют в проверку kind очереди миграцией, потом в функцию. Полный список видов магазина и отелей сейчас держит `20261224100000_cc_hotels_answers.sql`.
- Старая проверка видов магазина повторена в нескольких миграциях. Новая миграция должна перечислить все виды, иначе пропадут чужие (`supabase/migrations/20261224100000_cc_hotels_answers.sql`).
- Человек без подключённого бота не узнаёт о заявке в магазин вообще: `shop_account_notify()` молча выходит, писем и push о них нет (`supabase/migrations/20261120100000_cc_shop_sellers.sql`).
- Данные запуска Mini App — это вход в аккаунт на сутки. Их нельзя оставлять в адресе и отдавать аналитике (`src/lib/tma.ts`).
- Переход на нужную страницу при запуске Mini App делает главная страница через роутер. Полная загрузка на iPhone отменяется (`src/components/telegram/useMiniAppEntry.ts`, `src/lib/tma.ts`).
- Прибитое к низу экрана берёт var(--safe-bottom) или var(--tabbar-offset), а не env(safe-area-inset-bottom): иначе ломается вид внутри Telegram (`src/components/app-shell/glass.css`).
- После изменения поведения `public/sw.js` нужно поднять REVISION в начале файла (`public/sw.js`).
- Ключи VAPID менять нельзя без причины: все подписки браузеров перестанут работать (`docs/push.md`).
- Проект Firebase менять незаметно нельзя: телефоны начнут получать уведомления только после новой версии приложения (`docs/push.md`).
- Блок статьи с незнакомым type приложение пропускает, а не падает. Новый вид блока старые версии не покажут (`android/app/src/main/java/com/tourricon/app/features/hike/HikeData.kt`).
- Ответ организатора кнопкой бота приходит в базу от его имени: `telegram_change_booking_status` подставляет его аккаунт в auth.uid(), поэтому push туристу уходит так же, как с сайта. Отменить уже подтверждённую заявку из бота нельзя: там только «Подтвердить» и «Отклонить» (`supabase/functions/telegram-webhook/index.ts`, `_bookings_push`).
- Код telegram-notify, push-notify и других функций e2e-стенд запускает в Node без Deno. Зависимости npm: разрешены только с закреплённой версией, одинаковой в `package.json` (`docs/push.md`, «Библиотека»).
