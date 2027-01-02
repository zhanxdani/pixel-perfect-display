# Приложение для iPhone

Родное приложение на SwiftUI. Часть разделов открывается страницей сайта внутри приложения.

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Основа

### Приложение для iPhone

Родное приложение Tourricon для туристов и организаторов: пять вкладок со своими экранами на Swift. Раздел, у которого своего экрана нет, открывается страницей tourricon.com внутри приложения с тем же аккаунтом. По документам приложение проверялось только в симуляторе, на настоящем iPhone и в TestFlight его ещё не запускали.

- Версия 1.1.0, сборка 1, bundle id com.tourricon.app, только iPhone и только вертикально (`ios/Config/Base.xcconfig`, `ios/Config/Info.plist`).
- В проекте Xcode три цели: приложение Tourricon, расширение TourriconWidgets (виджеты и живая активность) и тесты TourriconTests.
- Одна сторонняя библиотека — supabase-swift, начиная с 2.55.9.
- Правила остаются в базе: приложение вызывает 131 функцию базы теми же именами, что и сайт (протокол RpcFunction и функция rpc в `Backend.swift`). Часть списков читается прямо из таблиц под правилами строк, как на сайте.
- Код разложен по папкам: App (вход, вкладки, маршруты), Core (общие детали), `Features/<Раздел>` (по одной папке на раздел), WalletShared (общее для приложения и расширения).
- При запуске приложение включает сессию, наблюдение за сетью, очередь отправки, уведомления и чтение билетов (`TourriconApp.swift`).
- Экранов администратора и модератора в приложении нет.

- **Код:** `ios/Tourricon/App/TourriconApp.swift`, `ios/Tourricon/App/RootView.swift`, `ios/Tourricon/Core/Backend/Backend.swift`, `ios/Tourricon/Core/Backend/AppConfig.swift`, `ios/Config/Base.xcconfig`, `ios/Config/Info.plist`, `ios/Tourricon.xcodeproj/project.pbxproj`
- **Приложения:** iOS: само приложение. Android: отдельное приложение на Kotlin, берёт у iOS тексты и открытые настройки.
- **Подробно:** `docs/ios-native-plan.md`, `docs/ios-app.md`
- **Тесты:** `ios/TourriconTests/RouteParserTests.swift`, `ios/TourriconTests/OutboxTests.swift`, `e2e/ios-app.spec.ts`

### Вкладки и маршруты iOS

Пять вкладок: «Туры», «Батл», «В походе», «Чаты», «Профиль». Переход между разделами идёт только через маршрут, а адрес сайта превращается в маршрут одной функцией.

- Свои экраны по маршруту: тур, заявка, билет, чат с другом или командой, чат заявки, лента уведомлений, настройки уведомлений, конкурс, кабинет организатора, аккаунт (10 частей), паспорт, тест. Всё остальное — случай .web, то есть страница сайта.
- RouteParser.parse(path:) разбирает ссылки из писем, уведомлений и колокольчика; приставки /en и /ky отбрасываются.
- Ссылка с тем, для чего у экрана нет места, открывает страницу сайта: тур с ?departure= или ?pack=, одна заявка организатора ?id= (как из её уведомления).
- Адрес `/account/bookings` без параметров — это вкладка «В походе», а не список заявок; с ?id= — заявка, с ?chat= — чат заявки, с другими параметрами (?tab=gear) — страница сайта.
- Вкладку, в которой откроется маршрут, выбирает Route.tab: незнакомые страницы открываются поверх «Туров».
- Повторное нажатие на вкладку возвращает её к началу; число на вкладке ставит только «Чаты».
- Экран опыта, «Мои отметки» и список конкурсов маршрута не имеют: на них попадают только из «Батла».

- **Адреса:** `/tours/$slug`, `/account/bookings`, `/account/messages`, `/account/notifications`, `/contests/$slug`, `/organizer`, `/quiz`
- **Код:** `ios/Tourricon/App/Routes.swift`, `ios/Tourricon/App/RootView.swift`, `ios/Tourricon/Features/Chats/PushRoutes.swift`, `ios/Tourricon/Features/Chats/Feed.swift`, `public/.well-known/apple-app-site-association`, `public/_headers`
- **Приложения:** iOS: родное. Ссылки https://tourricon.com начнут открывать приложение только после замены TEAMID в файле домена.
- **Подробно:** `docs/ios-native-plan.md`, `docs/ios-app.md`
- **Тесты:** `ios/TourriconTests/RouteParserTests.swift`, `ios/TourriconTests/ChatsTests.swift`, `e2e/ios-app.spec.ts`

### Страницы сайта внутри iOS

Любой адрес сайта без своего экрана открывается в WebScreen: это окно с tourricon.com без адресной строки. Сайт узнаёт приложение и не рисует свою нижнюю панель.

- Приложение дописывает в user agent «`TourriconApp/<версия>` NativeTabs/1». По этому сайт прячет AppTabBar, карточку установки и настройки браузерных уведомлений (`src/lib/iosApp.ts`).
- Страницы, на которые ведут сами экраны: вход и регистрация (`/login`, `/register`, `/forgot-password`), `/u/<ник>`, `/trips/<код>`, `/account/xp`, `/organizers/<адрес>`, `/battle`, `/tutorials`, `/privacy`, `/terms`, `/organizer/plan`, «Остальные заявки» (`/account/bookings`).
- Для организатора страницами сайта остаются сообщения, чат заявки из списка заявок, анкета «Стать организатором», тур «Вокруг света», переводы тура. Бота Telegram можно подключить и в самом приложении («Профиль» → «Настройки» → «Telegram-бот»), но кабинет при отправке тура ведёт за этим на сайт.
- Адреса tourricon.com остаются в этом же окне, чужие адреса уходят в Safari; исключение — шаги входа через Telegram (AppConfig.`isSignInStep`).
- Страница говорит с приложением через window.webkit.`messageHandlers`.tourricon. Приложение понимает пять сообщений: `googleSignIn`, back, `sessionSync`, `sessionRefresh`, `signedOut`.
- Страница открывается на языке телефона; `/organizer`, `/admin`, `/auth`, `/shop-cabinet`, `/hotel-cabinet` и `/checkin` — без приставки языка.
- Без сети показывается свой экран «Нет соединения» с кнопкой «Повторить».

- **Адреса:** `/login`, `/register`, `/forgot-password`, `/u/$username`, `/trips/$code`, `/account/xp`, `/organizer/messages`, `/organizer/onboarding`
- **Код:** `ios/Tourricon/Core/Web/WebScreen.swift`, `ios/Tourricon/Core/Web/WebModel.swift`, `ios/Tourricon/Core/Backend/AppConfig.swift`, `src/lib/iosApp.ts`, `src/lib/pwa.ts`, `src/components/app-shell/AppTabBar.tsx`, `src/components/app-shell/useGoBack.ts`
- **Приложения:** iOS: страница сайта внутри приложения. Android пользуется тем же способом и теми же файлами сайта.
- **Подробно:** `docs/ios-app.md`, `docs/ios-native-plan.md`
- **Тесты:** `e2e/ios-app.spec.ts`

### Вход и общая сессия iOS

Человек входит один раз, и аккаунт общий у своих экранов и у страниц сайта внутри приложения. Сессию хранит и продлевает только приложение.

- Гость смотрит всё; лист входа открывает SignInGate.require, когда действие требует аккаунта, и после входа само действие выполняется.
- В приложении — почта с паролем, Apple и Google; Telegram, WhatsApp, регистрация и «Забыли пароль» — страницы сайта в листе входа.
- Google открывается в системном окне и возвращает ответ на https://tourricon.com/auth/google. Из-за этого минимальная версия — iOS 17.4.
- Ключ продления лежит в Связке ключей и на страницу не попадает: страница хранит слово tourricon-ios-app.
- Страница сообщает свою сессию (`sessionSync`). Приложение отвечает «та же», «принял», «возьми мою», «выйди» или «позже»; при двух разных аккаунтах остаётся аккаунт приложения.
- «Выйти» в одном месте выходит в обоих. Перед выходом разделы получают до полутора секунд на прощание с сервером (SessionStore.`onSignOut`).
- Когда вошедший человек сменился, личное всех разделов стирается сразу, по одному списку (`PersonalData`, `PhoneOwner`). Остаются неотправленные отметки и черновики туров: их видит только автор.
- «Войти через Apple» — системная кнопка. Имя Apple отдаёт один раз: оно лежит на телефоне, пока его не примет `set_my_name_once`; код Apple уходит в apple-auth, чтобы отозвать токен при удалении аккаунта. Ждёт аккаунта Apple Developer, провайдера в Supabase и секретов.

- **Адреса:** `/login`, `/register`, `/auth/google`
- **Код:** `ios/Tourricon/Core/Backend/SessionStore.swift`, `ios/Tourricon/Core/Backend/PhoneOwner.swift`, `ios/Tourricon/App/PersonalData.swift`, `ios/Tourricon/Core/Backend/SignInGate.swift`, `ios/Tourricon/Core/Backend/AppleSignIn.swift`, `ios/Tourricon/Core/Backend/GoogleSignIn.swift`, `ios/Tourricon/Core/Web/WebSessionBridge.swift`, `src/lib/iosAppSession.ts`, `src/lib/oauth.ts`, `src/integrations/supabase/client.ts`, `ios/Config/Tourricon.entitlements`
- **Таблицы:** `apple_tokens`
- **Функции базы:** `set_my_name_once`
- **Edge-функции:** `telegram-auth`, `whatsapp-auth`, `apple-auth`
- **Приложения:** iOS: лист входа родной, Telegram и WhatsApp — страница сайта.
- **Подробно:** `docs/ios-app.md`, `docs/apple-sign-in.md`
- **Тесты:** `e2e/ios-app.spec.ts`, `e2e/apple.spec.ts`, `supabase/tests/cc_apple_sign_in_test.sql`

### Работа без сети на iPhone

Приложение хранит на телефоне копии нужных данных, а отправляет через одну общую очередь. Очередь переживает перезапуск и повторяет попытки сама.

- Хранилища SwiftData лежат в Application Support/Offline: Tours, Hike, Chats, Organizer, wallet и отдельное для очереди Outbox. «Батл» держит там же простые файлы JSON (места и правила отметки), а паспорт, список поездок, черновики отзывов и черновик нового тура лежат в UserDefaults.
- Очередь обслуживает три вида работы: xp.claim (отметка похода), chat.message (сообщение), organizer.tour.photo (фото тура). Больше ничего без сети не отправляется.
- Пауза между попытками растёт от 5 секунд до 15 минут; ошибка OutboxError.rejected завершает работу без повтора.
- Все три вида работы очередь знает с запуска приложения (`OutboxKinds`): сохранённое до перезапуска уходит, даже если вкладку не открывали. Работа одного аккаунта от имени другого не отправляется, она ждёт автора.
- Сбой хранилища фото тура не теряет: попытки повторяются, затем на фото «Отправить ещё раз». Окончательны только отказы по размеру, виду файла и правам.
- Без сети открываются сохранённые туры (до 4 фото), «В походе», прочитанные переписки, билеты, списки участников 12 ближайших выездов, паспорт и список поездок.
- Заявка на тур, список заявок, друзья, конкурсы и отзывы без сети не работают.

- **Код:** `ios/Tourricon/App/OutboxKinds.swift`, `ios/Tourricon/Core/Offline/Outbox.swift`, `ios/Tourricon/Core/Offline/OfflineStore.swift`, `ios/Tourricon/Core/Offline/Reachability.swift`, `ios/Tourricon/Features/Tours/SavedTours.swift`, `ios/Tourricon/Features/Hike/HikeStore.swift`, `ios/Tourricon/Features/Chats/ChatOutbox.swift`, `ios/Tourricon/Features/Battle/Claim/ClaimQueue.swift`, `ios/Tourricon/Features/Organizer/TourPhotoShelf.swift`
- **Приложения:** iOS: родное.
- **Подробно:** `docs/ios-native-plan.md`
- **Тесты:** `ios/TourriconTests/OutboxTests.swift`, `ios/TourriconTests/Battle/ClaimQueueTests.swift`, `ios/TourriconTests/Organizer/ParticipantsStoreTests.swift`, `ios/TourriconTests/Organizer/TourPhotoShelfTests.swift`, `scripts/ios-app.test.mjs`

### Уведомления на iPhone

События сайта приходят на iPhone через Apple, а напоминания о поездке телефон ставит сам. Всем управляет раздел «Чаты»; остальные разделы только просят спросить разрешение.

- Телефон записывается функцией `register_push_device`, при выходе снимается `unregister_push_device`. База ставит событие в `push_notifications`, отправляет функция push-notify.
- Сразу включены заявки, чат и поездки; опыт, батл, конкурсы и новые туры выключены. Для конкурсов и новых туров событий на сервере пока нет.
- Нажатие открывает экран из поля route. Исключения открывают страницу сайта: новая заявка организатору (`organizer_booking`) — `/organizer/bookings?id=…`, опыт (xp) — `/account/xp`, тур с выездом — страницу тура с ?departure=. Незнакомое имя маршрута разбирается по полю path через RouteParser, и экран может оказаться своим.
- Телефон сам ставит напоминания: накануне в 19:00 и в день тура в 7:00 по Бишкеку, за 2 часа до встречи (если человек сам ввёл время) и «Как прошёл тур?» в 18:00 на следующий день после тура.
- Число на значке приложения ставит само приложение: непрочитанные сообщения плюс колокольчик.
- Нужны секреты `APNS_KEY_P8`, `APNS_KEY_ID`, `APNS_TEAM_ID`. Настоящая доставка на iPhone не проверена.
- Разрешение спрашивается после первого отправленного сообщения или когда человек указал время встречи; после отправки заявки код его не спрашивает.
- Новая заявка организатору открывает страницу сайта `/organizer/bookings?id=<id>`, хотя свой экран заявок на iPhone есть.

- **Код:** `ios/Tourricon/Features/Chats/ChatsPush.swift`, `ios/Tourricon/Features/Chats/PushRoutes.swift`, `ios/Tourricon/Features/Chats/NotificationSettingsView.swift`, `ios/Tourricon/Core/Push/PushBridge.swift`, `ios/Tourricon/App/AppDelegate.swift`, `ios/Tourricon/Features/Hike/HikeReminders.swift`, `ios/Tourricon/Features/Reviews/ReviewReminders.swift`, `supabase/functions/_shared/apns.ts`
- **Таблицы:** `push_devices`, `push_notifications`, `push_settings`, `profiles`
- **Функции базы:** `register_push_device`, `unregister_push_device`, `my_app_push_status`, `set_app_push_prefs`, `send_test_push`, `my_trip_reminders`
- **Edge-функции:** `push-notify`
- **Приложения:** iOS: экран настроек и приём родные. Android получает те же события через Firebase. Флаг `web_push` на приложения не действует.
- **Подробно:** `docs/push.md`, `docs/ios-app.md`
- **Тесты:** `ios/TourriconTests/ChatsTests.swift`, `supabase/tests/cc_push_devices_test.sql`, `e2e/support/apns.test.mjs`, `e2e/push-notify.spec.ts`

### Вид и анимации iOS

Общий вид всех экранов: стекло iOS 26 и матовая замена на iOS 17.4–18, светлая и тёмная тема, системный шрифт, бирюзовый акцент.

- Общие детали лежат в Core/Design: GlassCard, `capsuleButton`, RowGroup с ListRow, StatusPill, EmptyState, LoadingState, ErrorState.
- Текст на заливке акцентом — Theme.`onAccent`, карточка — Theme.surface; белый цвет напрямую не ставят.
- Тема выбирается в «Профиль» → «Оформление» и хранится на телефоне. «Батл» тёмный всегда, страницы сайта всегда светлые.
- При «Уменьшении движения» анимации отключаются.
- Горы, штампы и медали рисует код, а не картинки.

- **Код:** `ios/Tourricon/Core/Design/Theme.swift`, `ios/Tourricon/Core/Design/Glass.swift`, `ios/Tourricon/Core/Design/Lists.swift`, `ios/Tourricon/Core/Design/States.swift`, `ios/Tourricon/Core/Design/Motion.swift`, `ios/Tourricon/Core/Design/AppAppearance.swift`, `ios/Tourricon/Core/Design/CapsuleButton.swift`
- **Приложения:** iOS: родное.
- **Подробно:** `docs/ios-native-plan.md`, `docs/ios-living-look.md`
- **Тесты:** `ios/TourriconTests/AppearanceTests.swift`, `ios/TourriconTests/LivingLookTests.swift`

### Языки и тексты iOS

Тексты лежат в таблицах .strings на трёх языках, у каждого раздела своя таблица. Часть таблиц — общий источник текстов для Android.

- 16 таблиц приложения и таблица Widgets у расширения; язык берётся из настроек iPhone.
- Число ключей в трёх языках совпадает везде, кроме Battle: в русском нет 49 ключей ошибок, потому что текст сервера и так русский, в кыргызском не хватает 10.
- Android собирает свои тексты скриптом `scripts/android-strings.mjs` из таблиц Localizable, Auth, Profile, Tours, Hike, Wallet и Chats.
- Код отказа базы ищется ключом в таблице раздела, и вид ключа разный: `error.<код>` в Account, Friends, Reviews и Battle, `error.<область>.<код>` в кабинете организатора (например, `error.tour.category_is_shop`), `booking.errors.<код>` и `booking.statusErrors.<код>` в «Турах»; в «Чатах» код переводит switch в `ChatSafety.swift`. Если ключа нет, человек видит общий текст «не получилось», а в «Батле», шаблонах ответов и профиле организатора может увидеть текст сервера.
- Кыргызские тексты, написанные для приложения, носитель языка не вычитывал.

- **Код:** `ios/Tourricon/ru.lproj/Tours.strings`, `ios/Tourricon/ru.lproj/Account.strings`, `ios/Tourricon/ru.lproj/Organizer.strings`, `ios/Tourricon/ru.lproj/Battle.strings`, `ios/TourriconWidgets/ru.lproj/Widgets.strings`, `scripts/android-strings.mjs`, `android/strings.json`
- **Приложения:** iOS: источник текстов для обоих приложений.
- **Подробно:** `docs/ios-native-plan.md`, `docs/android-app.md`
- **Тесты:** `ios/TourriconTests/ProfileTests.swift`, `ios/TourriconTests/QuizTests.swift`

### Сборка и выпуск iOS

Приложение собирают и загружают вручную на Mac владельца. В GitHub Actions сборки iOS нет: код на Swift и его тесты там не проверяются.

- Нужны Xcode 16.3 или новее и файл `ios/Config/Local.xcconfig` с Team ID, которого нет в репозитории.
- Перед загрузкой в App Store Connect увеличивают `CURRENT_PROJECT_VERSION`; дальше Product → Archive → Distribute App.
- Тестов 423 в 28 файлах, запускаются в Xcode (Product → Test) или командой xcodebuild test.
- В `public/.well-known/apple-app-site-association` вместо Team ID стоит слово TEAMID: без замены не работают вход через Google и открытие ссылок в приложении.
- В Apple Developer нужно включить Associated Domains, Sign in with Apple, WeatherKit, App Groups, Push Notifications, а для билета — Pass Type ID.
- Сторона сайта проверяется в Checks спеком `e2e/ios-app.spec.ts`, где приложение заменяет заглушка.

- **Код:** `ios/Config/Base.xcconfig`, `ios/Config/Local.xcconfig.example`, `ios/Config/Tourricon.entitlements`, `ios/Tourricon.xcodeproj/xcshareddata/xcschemes/Tourricon.xcscheme`, `ios/Tourricon/PrivacyInfo.xcprivacy`, `scripts/ios-assets.mjs`, `scripts/ios-battle-map.mjs`, `scripts/app-store-assets.mjs`, `ios/store/listing.md`
- **Приложения:** iOS: ручной выпуск.
- **Подробно:** `docs/ios-app.md`, `docs/ios-app-store.md`, `roadmap.md`
- **Тесты:** `e2e/ios-app.spec.ts`

## Экраны

### Туры в iOS

Вкладка «Туры»: каталог с поиском и фильтрами, карта областей, страница тура, заявка и «Мои заявки». Всё это свои экраны.

- Каталог целиком приходит функцией `get_tour_cards` и сужается на телефоне; на английском и кыргызском текст ищет `search_tours`.
- Карта рисуется самим приложением, без сервиса карт: семь областей, число туров и цены на местах. Точка есть только у места с координатами.
- Страница тура: фото, выезды, программа, что включено, отзывы, 👍, лист ожидания, «Поделиться», WhatsApp организатора.
- Заявку отправляет `book_departure` (на выезд) или `create_booking` (на свою дату). Нужен полный профиль и подтверждённая почта.
- «Сохранить» кладёт тур на телефон, аккаунт не нужен; без сети страница тура показывает сохранённую копию.
- Категория «Снаряжение» (type-gear) из типов туров убрана: магазина в приложении нет.
- Нет погоды на странице тура, фильтров поездок за рубеж, порядка «Сначала популярные» и событий PostHog. Просмотр тура и нажатие WhatsApp приложение считает, как сайт, через `track_tour`.

- **Адреса:** `/tours`, `/tours/$slug`, `/account/bookings`
- **Код:** `ios/Tourricon/Features/Tours/ToursRoot.swift`, `ios/Tourricon/Features/Tours/CatalogModel.swift`, `ios/Tourricon/Features/Tours/ToursBackend.swift`, `ios/Tourricon/Features/Tours/TourPageScreen.swift`, `ios/Tourricon/Features/Tours/TourPageModel.swift`, `ios/Tourricon/Features/Tours/BookingSheet.swift`, `ios/Tourricon/Features/Tours/MyBookings.swift`, `ios/Tourricon/Features/Tours/Map/TourMapView.swift`
- **Таблицы:** `categories`, `regions`, `bookings`, `tour_locations`, `battle_regions`
- **Функции базы:** `get_tour_cards`, `search_tours`, `get_tour_page`, `get_tour_departures`, `book_departure`, `create_booking`, `set_tour_like`, `set_departure_waitlist`, `change_booking_status`
- **Приложения:** iOS: родной экран. Android: родной экран.
- **Подробно:** `docs/ios-native-plan.md`, `docs/ios-tour-map.md`, `docs/catalog.md`
- **Тесты:** `ios/TourriconTests/ToursTests.swift`, `ios/TourriconTests/TourMapTests.swift`

### «В походе» в iOS

Вкладка для дороги: ближайшая подтверждённая поездка, остальные заявки, сохранённые туры и полезные статьи. Она показывает копию с телефона и обновляет её, когда есть сеть.

- Карточка ближайшего тура: дата, место встречи, гид, «Написать гиду», «Билет», «Открыть заявку», список «Программа и что взять» с отметками (если организатор её написал).
- Время встречи человек вводит сам, оно хранится только на этом телефоне. По нему ставится напоминание за два часа.
- Статьи приходят функцией `get_hike_guides`: одежда, снаряжение, безопасность, здоровье, советы. Блок незнакомого вида пропускается. Пока ни одна статья не опубликована, раздела и поиска на вкладке нет.
- В статьях о безопасности есть кнопка вызова 112; номер и слова ждут подтверждения владельца.
- Сверху нарисованы горы: время суток, сезон и погода Бишкека из Apple WeatherKit; подпись Apple обязательна.
- Над поездкой появляется вопрос «Как прошёл тур?», если есть закончившийся тур без отзыва.
- Фонового обновления нет: данные обновляются, только когда приложение открыто.

- **Адреса:** `/account/bookings`
- **Код:** `ios/Tourricon/Features/Hike/HikeRoot.swift`, `ios/Tourricon/Features/Hike/HikeModel.swift`, `ios/Tourricon/Features/Hike/HikeStore.swift`, `ios/Tourricon/Features/Hike/HikeTripCard.swift`, `ios/Tourricon/Features/Hike/HikeGuides.swift`, `ios/Tourricon/Features/Hike/HikeReminders.swift`, `ios/Tourricon/Features/Hike/HikeWeather.swift`, `ios/Tourricon/Features/Hike/MountainScene.swift`
- **Таблицы:** `hike_guides`, `bookings`
- **Функции базы:** `get_hike_guides`, `my_trip_reminders`, `get_tour_page`
- **Приложения:** iOS: родной экран. Android: родной экран.
- **Подробно:** `docs/ios-native-plan.md`, `docs/hike-guides.md`, `docs/ios-living-look.md`
- **Тесты:** `ios/TourriconTests/Hike/HikeGuidesTests.swift`, `ios/TourriconTests/Hike/HikeTripsTests.swift`, `ios/TourriconTests/Hike/HikeWeatherTests.swift`, `supabase/tests/cc_hike_guides_test.sql`

### Чаты в iOS

Вкладка с переписками (команда, заявки, друзья) и лентой уведомлений. Приложение опрашивает сервер, как сайт, а не держит постоянное соединение.

- Опрос: открытая переписка — раз в 5 секунд, список и лента — раз в 15, счётчик — раз в минуту; в фоне приложение ничего не спрашивает.
- Прочитанная переписка открывается без сети, новое сообщение ждёт в очереди и уходит один раз по номеру отправки (функции с окончанием _once).
- Сообщения только текстом, до 2000 знаков; фото в чате друзей пока нет.
- Есть предупреждения о риске, жалоба и блокировка, те же правила, что на сайте.
- Отказанное базой сообщение остаётся на экране с причиной, «Повторить» и «Удалить».
- После сообщения приложение само запускает telegram-notify и push-notify.
- В настройках уведомлений «Опыт» и «Батл областей» недоступны, пока на сайте выключен «Батл и опыт» («Профиль»): сервер тогда не шлёт ни то, ни другое.
- Кнопки «Собрать поездку» и вставки шаблона ответа в чат нет.

- **Адреса:** `/account/messages`, `/account/notifications`
- **Код:** `ios/Tourricon/Features/Chats/ChatsRoot.swift`, `ios/Tourricon/Features/Chats/ConversationModel.swift`, `ios/Tourricon/Features/Chats/ConversationView.swift`, `ios/Tourricon/Features/Chats/ChatOutbox.swift`, `ios/Tourricon/Features/Chats/ChatPolling.swift`, `ios/Tourricon/Features/Chats/Feed.swift`, `ios/Tourricon/Features/Chats/ChatsAPI.swift`, `ios/Tourricon/Features/Chats/ChatsCounters.swift`
- **Функции базы:** `my_booking_chats`, `booking_chat`, `send_booking_message_once`, `send_friend_message_once`, `send_team_message_once`, `my_notifications`, `my_chat_safety`, `report_chat`
- **Edge-функции:** `telegram-notify`, `push-notify`
- **Приложения:** iOS: родной экран. Android: родной экран.
- **Подробно:** `docs/ios-app.md`, `docs/booking-chat.md`, `docs/chat-safety.md`
- **Тесты:** `ios/TourriconTests/ChatsTests.swift`, `supabase/tests/cc_app_chats_test.sql`

### Батл, опыт и конкурсы в iOS

Вкладка «Батл»: сезон, гонка областей, опыт и лиги, отметка похода камерой, фотоконкурсы. Всегда тёмная.

- Лента обновляется раз в 45 секунд, пока экран открыт.
- Отметка похода: снимок только камерой приложения, к нему координаты, высота и время; из галереи выбрать нельзя. Дальше обычная заявка на опыт с проверкой модератора.
- «Отметить поход» видно и без связи: открыт ли приём, телефон помнит с последнего ответа сервера (`ClaimsOpen`), выход из аккаунта это стирает.
- Отметка всегда идёт через очередь xp.claim: фото в закрытую корзину xp-claim-photos, затем `submit_xp_claim`. Путь фото строится из номера операции, поэтому повтор не создаёт второе.
- Отказ на время (лимит, заявки закрыты, сбой) не теряет отметку: в «Моих отметках» есть «Отправить ещё раз». Окончательный отказ можно только убрать.
- Измеренные камерой точность и высота и пометка «Tourricon iOS» передаются внутри exif.camera: для точности и пометки отдельных полей в базе нет. Высота ещё подставляется в поле формы и уходит как `p_altitude`, его человек может поправить.
- Конкурсы: список, страница, галерея, голос, комментарии, жалоба, подача фото с камеры или из галереи (корзина contest-entries, до 15 МБ). На экране сказано, что Apple в конкурсе не участвует: этого требует App Store.
- Скидок и eSIM за лиги нет. Смена области и выход из батла — страница сайта. Карты на экране «Батла» нет, туда ведёт ссылка на `/battle`; свою карту мест областей в сезоне показывает «Паспорт», режим «Сезон».
- Пока сезона нет или он уже закончился, вкладка показывает «сезон сейчас не идёт», опыт и конкурсы и никого не зовёт участвовать (`Battle.running`). Пока батл закрыт флагом, нет и опыта (`Battle.open`).

- **Адреса:** `/battle`, `/contests`, `/contests/$slug`, `/account/xp`
- **Код:** `ios/Tourricon/Features/Battle/BattleRoot.swift`, `ios/Tourricon/Features/Battle/Data/BattleAPI.swift`, `ios/Tourricon/Features/Battle/Claim/CaptureScreen.swift`, `ios/Tourricon/Features/Battle/Claim/ClaimQueue.swift`, `ios/Tourricon/Features/Battle/Claim/HikeLocation.swift`, `ios/Tourricon/Features/Battle/Contests/ContestAPI.swift`, `ios/Tourricon/Features/Battle/Contests/ContestScreen.swift`, `ios/Tourricon/Features/Battle/Xp/XpScreen.swift`
- **Таблицы:** `xp_claims`, `locations`
- **Функции базы:** `get_battle`, `get_battle_feed`, `battle_join`, `get_my_xp`, `mark_xp_events_seen`, `get_xp_catalog`, `submit_xp_claim`, `my_xp_claims`, `get_contest_page`, `submit_contest_entry`
- **Флаг:** xp_claims
- **Приложения:** iOS: родной экран. Android: свои экраны.
- **Подробно:** `docs/ios-battle.md`, `docs/battle.md`, `docs/xp-claims.md`, `docs/contests.md`, `docs/ios-living-look.md`
- **Тесты:** `ios/TourriconTests/Battle/ClaimFormTests.swift`, `ios/TourriconTests/Battle/ClaimQueueTests.swift`, `ios/TourriconTests/Battle/ClaimsOpenTests.swift`, `ios/TourriconTests/Battle/LeagueUpTests.swift`, `ios/TourriconTests/Battle/SeasonTests.swift`, `supabase/tests/cc_xp_claims_test.sql`

### Профиль и настройки в iOS

Вкладка «Профиль»: гость видит «Войти» и оформление, вошедший — свою карточку, поездки, кабинет организатора, уведомления и настройки. Личные данные, пароль, приватность, Telegram и удаление аккаунта — свои экраны.

- `save_my_profile` стирает «О себе» и телефон, если их не прислать (фото и непереданная обложка остаются), поэтому форма сначала читает профиль с сервера.
- Фото профиля сохраняется отдельно и сразу: квадрат в корзину avatars, потом адрес в профиль, потом удаляются старые файлы.
- Текущий пароль проверяется входом через отдельный клиент, который ничего не хранит.
- Удаление аккаунта: приложение только вызывает `delete_own_account`, файлы фото удаляет база. Если она отказала, фото на месте, а на экране причина.
- Строка «Остальные заявки» в «Моих заявках» открывает страницу сайта: там поездки компанией, отели и магазины.
- Почта и телефон поддержки есть у гостя в «Профиле» и в «Настройках». Ссылки на тарифы нет. В «Настройках» также конкурсы, видеоуроки, политика и соглашение — всё страницы сайта.
- Язык меняется в «Настройках» iPhone, тема — в строке «Оформление».

- **Адреса:** `/account`, `/account/profile`, `/account/settings`, `/account/complete`
- **Код:** `ios/Tourricon/Features/Profile/ProfileRoot.swift`, `ios/Tourricon/Features/Profile/ProfileModel.swift`, `ios/Tourricon/Features/Profile/AccountScreens.swift`, `ios/Tourricon/Features/Profile/SupportRows.swift`, `ios/Tourricon/Features/Profile/AccountAPI.swift`, `ios/Tourricon/Features/Profile/AccountRules.swift`, `ios/Tourricon/Features/Profile/TravellerDetails.swift`, `ios/Tourricon/Features/Profile/Messengers.swift`, `ios/Tourricon/ru.lproj/Account.strings`
- **Таблицы:** `profiles`, `profile_privacy`
- **Функции базы:** `save_my_profile`, `username_available`, `save_profile_privacy`, `current_organizer_id`, `create_telegram_link_token`, `my_whatsapp_status`, `delete_own_account`
- **Edge-функции:** `telegram-notify`
- **Приложения:** iOS: родной экран. Android: своя вкладка «Профиль», её части — страницы сайта.
- **Подробно:** `docs/ios-profile.md`, `docs/account-deletion.md`
- **Тесты:** `ios/TourriconTests/ProfileTests.swift`, `ios/TourriconTests/AppearanceTests.swift`

### Друзья в iOS

Экран «Профиль» → «Друзья»: лента друзей, заявки, поиск, список, свой QR-код и заблокированные. Правила те же, что на сайте.

- Первой открывается часть «Друзья», если ждут заявки или друзей нет, иначе «Лента».
- QR-код со ссылкой-приглашением `/u/<ник>?ref=1` рисуется на телефоне.
- Удалить и заблокировать можно прямо в списке, с вопросом.
- Без никнейма или выбора приватности сверху стоит карточка с этим шагом.
- Страница человека и страница поездки компанией — страницы сайта.
- Без сети экран не открывается: копии на телефоне нет.

- **Адреса:** `/account/friends`, `/u/$username`, `/trips/$code`
- **Код:** `ios/Tourricon/Features/Friends/FriendsScreen.swift`, `ios/Tourricon/Features/Friends/FriendsModel.swift`, `ios/Tourricon/Features/Friends/FriendsFeed.swift`, `ios/Tourricon/Features/Friends/FriendsAPI.swift`, `ios/Tourricon/Features/Friends/FriendsRules.swift`, `ios/Tourricon/Features/Friends/MyCard.swift`
- **Функции базы:** `my_friends`, `my_friend_requests`, `search_travellers`, `send_friend_request`, `respond_friend_request`, `friends_feed`, `toggle_go_with`, `trip_link_join`
- **Edge-функции:** `telegram-notify`, `push-notify`
- **Приложения:** iOS: родной экран. Android: страница сайта.
- **Подробно:** `docs/ios-friends.md`, `docs/social.md`
- **Тесты:** `ios/TourriconTests/FriendsTests.swift`

### Паспорт и итоги года в iOS

Есть только в приложении: штамп за каждое место из туров и походов, карта девяти участков батла (семь областей, Бишкек и Ош), карточки поездок для сторис и «Итоги года».

- Штампы отдаёт функция `my_passport`: завершённые туры и одобренные отметки походов, одно место — один штамп.
- О новом штампе приложение сообщает листом при открытии, сервер спрашивает не чаще раза в час; какие штампы уже показаны, помнит телефон.
- Карточка поездки — картинка PNG 1080 × 1920 в трёх стилях; рисуется на телефоне и никуда не отправляется сама.
- «Итоги года» видны с 20 декабря по 31 января, если в году была поездка или штамп; последний экран ведёт на карту туров.
- Контуры областей создаёт `scripts/ios-battle-map.mjs` из `src/lib/battleMap.ts`; файл `KyrgyzstanMapData.swift` руками не правят.
- Паспорт и список поездок хранятся в UserDefaults отдельно для каждого аккаунта и видны без сети.

- **Код:** `ios/Tourricon/Features/Passport/PassportScreen.swift`, `ios/Tourricon/Features/Passport/PassportModel.swift`, `ios/Tourricon/Features/Passport/StampArrivalSheet.swift`, `ios/Tourricon/Features/Passport/KyrgyzstanMapData.swift`, `ios/Tourricon/Features/Story/Trip.swift`, `ios/Tourricon/Features/Story/YearReview.swift`, `ios/Tourricon/Features/Story/StoryCard.swift`, `supabase/migrations/20261221100000_cc_passport.sql`
- **Таблицы:** `bookings`, `tour_locations`, `locations`, `xp_claims`
- **Функции базы:** `my_passport`, `my_xp_claims`, `get_battle`
- **Приложения:** iOS: родной экран. Android: свой паспорт, без карточек поездок и «Итогов года». На сайте такого экрана нет.
- **Подробно:** `docs/ios-passport.md`, `docs/ios-trip-story.md`, `docs/ios-living-look.md`
- **Тесты:** `ios/TourriconTests/Passport/PassportTests.swift`, `ios/TourriconTests/StoryTests.swift`, `ios/TourriconTests/LivingLookTests.swift`, `supabase/tests/cc_passport_test.sql`

### Тест путешественника в iOS

Тест сайта «Какой вы путешественник?» карточками, которые смахивают. Вход не нужен, результат остаётся на телефоне.

- Пять вопросов по четыре ответа; порядок ответов и правило победителя те же, что в `src/lib/quiz.ts`.
- Четыре типа: nomad, peak, lake, culture. Слово nomad здесь — тип путешественника «Кочевник».
- С VoiceOver и самым крупным текстом вместо колоды показывается список ответов.
- Плашка теста видна в «Турах», пока человек ничего не ищет; ссылка `/quiz` открывает этот экран.

- **Адреса:** `/quiz`
- **Код:** `ios/Tourricon/Features/Quiz/Quiz.swift`, `ios/Tourricon/Features/Quiz/QuizScreen.swift`, `ios/Tourricon/Features/Quiz/QuizDeck.swift`, `ios/Tourricon/Features/Quiz/QuizPicture.swift`, `src/lib/quiz.ts`
- **Таблицы:** `categories`
- **Функции базы:** `get_tour_cards`
- **Приложения:** iOS: родной экран. Android: страница сайта.
- **Подробно:** `docs/ios-quiz.md`, `docs/quiz.md`
- **Тесты:** `ios/TourriconTests/QuizTests.swift`

### Отзывы о турах в iOS

После тура приложение само предлагает поставить звёзды и написать отзыв. Функции и сроки те же, что на сайте.

- Спрашивает на вкладке «В походе», на странице заявки и уведомлением в 18:00 на следующий день после тура.
- Отзыв о состоявшемся туре принимается 60 дней, правка — 7 дней; длина текста от 20 до 2000 знаков.
- Если тур закончился, но никто не отметил это, отзыв сначала ставит заявке статус completed, и форма об этом предупреждает.
- «Не сейчас» откладывает этот и все более старые туры.
- Черновик лежит на телефоне и стирается после публикации или выхода.
- На чужой отзыв на странице тура можно пожаловаться: причина и комментарий уходят модераторам (`report_review`).

- **Адреса:** `/account/reviews`
- **Код:** `ios/Tourricon/Features/Reviews/Reviews.swift`, `ios/Tourricon/Features/Reviews/ReviewSheet.swift`, `ios/Tourricon/Features/Reviews/ReviewViews.swift`, `ios/Tourricon/Features/Reviews/ReviewReportSheet.swift`, `ios/Tourricon/Features/Reviews/ReviewReminders.swift`, `ios/Tourricon/Features/Reviews/MyReviewsScreen.swift`
- **Таблицы:** `bookings`, `reviews`
- **Функции базы:** `create_review`, `update_review`, `change_booking_status`, `report_review`, `my_group_trips`
- **Приложения:** iOS: родной экран. Android: страница сайта.
- **Подробно:** `docs/ios-reviews.md`
- **Тесты:** `ios/TourriconTests/ReviewsTests.swift`

### Кабинет организатора в iOS

Открывается из «Профиля», если у человека есть профиль организатора. Свои экраны: обзор, заявки, туры и редактор, выезды, участники, статистика, отзывы, шаблоны ответов, профиль организатора.

- Редактор тура: шесть шагов, автосохранение (новый тур — на телефоне, черновик — в базе через 2 секунды), до 10 фото в корзину tour-media через общую очередь.
- Правки статуса заявки запускают booking-emails, telegram-notify и push-notify.
- Список участников — за флагом `participants_list`, статистика — `organizer_analytics`, шаблоны — `reply_templates`.
- Режим флага «Части посетителей» здесь работает только при 100 процентах, иначе — только для сотрудников.
- Списки участников с именами и телефонами скачиваются заранее для 12 ближайших выездов и хранятся до 30 дней после выезда.
- Без подключённого Telegram тур не отправляется на проверку: приложение предлагает открыть «Мои туры» на сайте.
- Раздела «Мой магазин» в кабинете приложения нет; скидок тоже нет.

- **Адреса:** `/organizer`, `/organizer/tours`, `/organizer/bookings`, `/organizer/reviews`, `/organizer/profile`, `/organizer/messages`
- **Код:** `ios/Tourricon/Features/Organizer/OrganizerRoot.swift`, `ios/Tourricon/Features/Organizer/OrganizerAPI.swift`, `ios/Tourricon/Features/Organizer/OrganizerBookings.swift`, `ios/Tourricon/Features/Organizer/TourEditorModel.swift`, `ios/Tourricon/Features/Organizer/TourEditorAPI.swift`, `ios/Tourricon/Features/Organizer/TourAutosave.swift`, `ios/Tourricon/Features/Organizer/OrganizerDepartures.swift`, `ios/Tourricon/Features/Organizer/ParticipantsStore.swift`
- **Таблицы:** `tours`, `bookings`, `booking_status_history`, `organizer_profiles`, `organizer_translations`
- **Функции базы:** `get_my_organizer_profile`, `organizer_dashboard_stats`, `change_booking_status`, `save_tour`, `submit_tour_for_review`, `organizer_add_departures`, `organizer_mark_attendance`, `my_tour_stats`
- **Edge-функции:** `booking-emails`, `telegram-notify`, `push-notify`
- **Флаг:** participants_list
- **Приложения:** iOS: родной экран. Android: страница сайта.
- **Подробно:** `docs/ios-organizer.md`, `docs/tour-wizard.md`, `docs/departures.md`
- **Тесты:** `ios/TourriconTests/Organizer/OrganizerRulesTests.swift`, `ios/TourriconTests/Organizer/OrganizerMoreRulesTests.swift`, `ios/TourriconTests/Organizer/TourEditorRulesTests.swift`, `ios/TourriconTests/Organizer/TourAutosaveTests.swift`, `ios/TourriconTests/Organizer/ParticipantsStoreTests.swift`

### Билет в Apple Wallet

У подтверждённой заявки есть билет: его кладут в Apple Wallet, а в день тура на экране блокировки виден отсчёт до сбора. Без сертификата на сервере кнопки Wallet нет, но экран билета и живая активность работают.

- Данные билета отдаёт `my_tour_tickets`: только свои подтверждённые заявки, начиная со вчерашнего дня, не больше 20.
- Подписывает функция wallet-pass. Она спрашивает базу сессией самого человека, а не служебным ключом. Секреты: `WALLET_PASS_CERT` и `WALLET_PASS_KEY`.
- Служба обновления билетов Apple не сделана: билет заменяется и убирается, только когда человек открывает приложение.
- Час и координаты сбора лежат в `tour_meeting`, но задать их негде: функцию `set_tour_meeting` не вызывает ни сайт, ни приложения. Поэтому обычно живая активность показывает «Сегодня тур» без отсчёта.
- Живую активность запускает само приложение из сохранённого билета; на экране билета её можно выключить.
- Настоящий билет на iPhone не проверен: нужен сертификат Pass Type ID.

- **Код:** `ios/Tourricon/Features/Wallet/WalletLaunch.swift`, `ios/Tourricon/Features/Wallet/WalletPass.swift`, `ios/Tourricon/Features/Wallet/WalletStore.swift`, `ios/Tourricon/Features/Wallet/TourDayActivity.swift`, `ios/Tourricon/Features/Wallet/TicketScreen.swift`, `ios/TourriconWidgets/TourLiveActivity.swift`, `supabase/functions/wallet-pass/handler.ts`, `supabase/functions/_shared/pkpass.ts`
- **Таблицы:** `tour_meeting`, `bookings`
- **Функции базы:** `my_tour_tickets`, `get_tour_meeting`, `set_tour_meeting`
- **Edge-функции:** `wallet-pass`
- **Приложения:** iOS: родной экран и системный Wallet. Android: свой билет с QR-кодом, без Wallet.
- **Подробно:** `docs/ios-wallet.md`
- **Тесты:** `ios/TourriconTests/WalletTests.swift`, `supabase/tests/cc_wallet_tickets_test.sql`, `e2e/support/wallet-pass.test.mjs`

### Виджеты iPhone

Два виджета экрана «Домой» и экрана блокировки: сколько осталось до поездки и место своей области в сезоне батла. Сами виджеты в сеть не ходят.

- Данные им оставляет приложение в общей папке group.com.tourricon.app (UserDefaults, ключ home.widgets).
- Поездка обновляется при каждом открытии приложения, место области — ещё и при загрузке вкладки «Батл».
- Виджеты перерисовываются в полночь по Бишкеку, в час сбора и в конце тура.
- Нажатие открывает заявку или «Батл» обычной ссылкой tourricon.com.
- Общую папку нужно один раз зарегистрировать в Apple Developer у обоих идентификаторов, иначе на телефоне виджеты пустые.

- **Код:** `ios/TourriconWidgets/TourriconWidgetsBundle.swift`, `ios/TourriconWidgets/NextTripWidget.swift`, `ios/TourriconWidgets/SeasonRegionWidget.swift`, `ios/TourriconWidgets/HomeWidgetsShared.swift`, `ios/WalletShared/HomeWidgetData.swift`, `ios/Tourricon/Features/Widgets/HomeWidgets.swift`, `ios/Config/Widgets.entitlements`
- **Функции базы:** `get_battle`, `my_tour_tickets`
- **Приложения:** iOS: родное.
- **Подробно:** `docs/ios-widgets.md`
- **Тесты:** `ios/TourriconTests/Widgets/HomeWidgetsTests.swift`

## Чего нет и что впереди

### Магазин и отели в iOS

Решение владельца: eSIM, магазина и скидок в приложении нет. Своих экранов магазина «Снаряжение» и любого жилья в iOS нет; магазин и eSIM открываются только страницами сайта, а на страницах сайта внутри приложения ссылки на `/shop` и `/esim` спрятаны.

- «Отели» не спрятаны: ссылка в меню сайта есть и внутри приложения, `/hotels` открывается в WebScreen.
- Блоки, которые продают, внутри приложения не рисуются: eSIM на странице тура за границу и в заявке, «Снаряжение» на главной (`isIphoneApp()`). Кабинет продавца остаётся.
- Ссылки `/shop` и `/esim` разбираются в .web и открываются в WebScreen поверх вкладки «Туры».
- Из экранов приложения к магазину и отелям ведёт одна строка: «Мои заявки» → «Остальные заявки» (`MyBookings.swift`, текст «Компанией, отели и магазины — на сайте»). Ссылка `/account/bookings?tab=hotels` из письма и уведомления открывается страницей сайта.
- Магазин и «Отели» убраны из типов туров по слагам type-gear и type-hotels в `ToursBackend.swift` и `TourEditorAPI.swift`.
- «Снаряжение» во вкладке «В походе» — раздел статей (category.gear), а не магазин.
- Юрты в рисунках, штампах и тексте теста к жилью отношения не имеют.

- **Адреса:** `/shop`, `/esim`
- **Код:** `ios/Tourricon/Features/Tours/MyBookings.swift`, `ios/Tourricon/Features/Tours/ToursBackend.swift`, `ios/Tourricon/Features/Organizer/TourEditorAPI.swift`, `ios/Tourricon/Features/Organizer/TourDraft.swift`, `ios/Tourricon/Features/Quiz/Quiz.swift`, `ios/Tourricon/ru.lproj/Tours.strings`, `ios/Tourricon/ru.lproj/Account.strings` и те же таблицы в `en.lproj` и `ky.lproj`
- **Таблицы:** `categories`
- **Функции базы:** `delete_own_account`
- **Приложения:** iOS: только страница сайта внутри приложения.
- **Подробно:** `docs/ios-native-plan.md`, `docs/ios-profile.md`, `docs/shop.md`
- **Тесты:** `ios/TourriconTests/RouteParserTests.swift`

### Что осталось сделать в iOS

Все шаги плана 0–6 написаны, тексты карточки App Store готовы. До первой проверки остаются действия владельца; порядок — в `docs/ios-app-store.md`.

- Владелец: аккаунт Apple Developer, Team ID в файле домена, ключ APNs, сертификат Pass Type ID, App Group и WeatherKit в Apple Developer, номер спасателей в статьях.
- Вход через Apple: кнопка есть, нужны ключ Apple в секретах и провайдер в Supabase. На настоящем iPhone не проверен.
- Карточка App Store: тексты и ответы о данных — `ios/store/listing.md`; скриншоты делает `scripts/app-store-assets.mjs`. Нужны снимки экрана и аккаунты для проверяющего.
- Не сделаны: фоновое обновление «В походе», регистрация очередей отметок и фото при запуске, время встречи от организатора, служба обновления билетов.
- Свои страницы ждут: профиль путешественника `/u/<ник>`, поездка компанией, сообщения организатора, переводы тура, тур «Вокруг света», анкета организатора.
- Большая часть экранов, где нужен вход, по документам не открывалась даже в симуляторе; на настоящем iPhone не проверено ничего.

- **Код:** `ios/Config/Tourricon.entitlements`, `public/.well-known/apple-app-site-association`, `supabase/functions/apple-auth/index.ts`, `ios/Tourricon/Features/Battle/Claim/ClaimQueue.swift`, `ios/Tourricon/Features/Organizer/TourPhotoShelf.swift`
- **Таблицы:** `apple_tokens`
- **Функции базы:** `set_my_name_once`
- **Edge-функции:** `apple-auth`
- **Приложения:** iOS: список работ.
- **Подробно:** `docs/ios-app-store.md`, `docs/ios-native-plan.md`, `docs/ios-app.md`, `docs/apple-sign-in.md`, `roadmap.md`

## По шагам

### Ссылка или уведомление открывает экран

1. Ссылка https://tourricon.com/… приходит в `TourriconApp.swift` (`onOpenURL` или `onContinueUserActivity`) и передаётся в Navigator.open(url:).
2. Нажатие на уведомление идёт через AppDelegate → PushBridge.tapped → ChatsPush.tapped → PushRoutes.target: сначала по полю route, для незнакомого имени — по полю path.
3. RouteParser.parse(path:) в App/Routes.swift отбрасывает /en и /ky и возвращает вкладку или маршрут; незнакомый адрес становится .web(path:).
4. Navigator.open кладёт маршрут поверх вкладки, которую называет Route.tab.
5. RouteDestination в App/RootView.swift показывает экран раздела или WebScreen.

### Вход на странице сайта становится входом в приложение

1. Гость нажимает «Войти через Telegram» в SignInSheet, открывается WebScreen с `/login?telegram=1`.
2. Сайт входит, и `startAppSession` в `src/lib/iosAppSession.ts` шлёт приложению `sessionSync` со своей сессией.
3. WebModel.receive → WebSessionBridge.sync → SessionStore.sync: если в приложении никого нет, оно принимает сессию (`setSession`) и отвечает adopted.
4. SessionStore.apply меняет сессию и событием tourricon:session просит все открытые страницы спросить ещё раз.
5. Дальше страница не продлевает сессию сама: `appSessionFetch` перехватывает запрос и спрашивает приложение (`sessionRefresh`).
6. SignInSheet закрывается, и выполняется действие, ради которого просили войти.

### Заявка на тур

1. TourPageScreen: «Оставить заявку» → SignInGate, если гость → BookingSheet.
2. TourPageModel.`loadBooker` решает, можно ли: свой тур, неподтверждённая почта, заявка уже есть, неполный профиль.
3. BookingForm проверяет поля и собирает вызов.
4. rpc `book_departure` (выезд) или `create_booking` (своя дата); если язык приложения не русский, он передаётся раньше через `set_preferred_language`.
5. Письма, Telegram и push подбирает расписание базы в течение минуты: сам экран заявки отправку не запускает.
6. «Моя заявка» → BookingDetailScreen: статус, контакты организатора, чат, билет, отмена, «Тур состоялся».

### Отметка похода без сети

1. BattleRoot → «Отметить поход» → CaptureScreen: камера, HikeLocation добавляет координаты, высоту и время.
2. ClaimFormScreen проверяет форму и кладёт работу xp.claim с файлом фото в Outbox.
3. Когда есть сеть, ClaimQueue.send загружает фото в xp-claim-photos по пути из номера операции.
4. Затем вызывается `submit_xp_claim`. Повтор после потерянного ответа узнаёт своё фото через `my_xp_claims`.
5. Отказ остаётся в «Моих отметках» с причиной, фото удаляется из корзины, но не из телефона. Если отказ на время, ту же отметку можно отправить ещё раз.
6. Модератор решает на сайте; одобренная отметка даёт опыт и штамп в паспорте.

### Уведомление от события в базе до iPhone

1. Триггер ставит строку в `push_notifications` с получателем ios, если у аккаунта есть устройство и вид включён.
2. `pg_cron` раз в минуту или приложение (ChatKicks, OrganizerNotifications) запускает push-notify.
3. Функция подписывает запрос ключом APNs (`supabase/functions/_shared/apns.ts`) и шлёт на api.push.apple.com или api.sandbox.push.apple.com — по полю environment устройства.
4. Ответ Apple пишет `push_device_report`: мёртвый токен удаляется, отказ по ключу виден на `/admin/health`.
5. На телефоне ChatsPush.arrived обновляет экраны; если этот чат уже открыт, плашка не показывается.

### Билет и день тура

1. При каждом открытии приложения WalletLaunch.refresh читает `my_tour_tickets` и сохраняет билеты на телефон.
2. HomeWidgets пишет ближайшую поездку в общую папку и просит перерисовать виджеты.
3. TourDayActivity.sync запускает живую активность, если тур сегодня.
4. TicketScreen спрашивает wallet-pass/status; если сертификат есть, кнопка просит .pkpass у wallet-pass с сессией человека.
5. wallet-pass проверяет заявку через `my_tour_tickets`, собирает и подписывает файл (_shared/pkpass.ts).
6. Если версия билета в базе новее, WalletPasses.reconcile заменяет его; билет отменённой заявки убирается.

### Создание тура организатором

1. Кабинет → «Создать тур» → TourEditorScreen; OrganizerGate проверяет профиль организатора и читает флаги.
2. TourEditorReads читает виды туров (categories), места и регионы прямо из таблиц.
3. До первого сохранения копия лежит на телефоне (TourAutosave, TourLocalStore), фото — в TourPhotoShelf и очереди.
4. Сохранение: `save_tour`, затем `set_tour_whatsapp` и `set_tour_season`, если они изменились.
5. «Опубликовать» → `submit_tour_for_review`; без Telegram предлагается сайт.
6. Дальше тур проверяет модератор на сайте.

### Добавить в iOS новый раздел

1. Создать папку `ios/Tourricon/Features/<Имя>/`: Xcode сам подхватит файлы, project.pbxproj не трогать.
2. Описать вызовы базы структурами RpcFunction; имена полей — как у аргументов функции в базе.
3. Добавить случаи в Route (`webPath`, tab) и в RouteParser.parse в App/Routes.swift, экран — в RouteDestination в App/RootView.swift, проверку — в `RouteParserTests.swift`.
4. Если раздел не готов, оставить WebScreen(path:): страница сайта откроется с той же сессией.
5. Тексты — новая таблица `<Имя>.strings` в ru, en и ky.lproj; если они нужны Android — добавить таблицу в `android/strings.json` и запустить node `scripts/android-strings.mjs`.
6. Новую вкладку не заводить без решения владельца: пять вкладок заданы в AppTab и в `docs/ios-native-plan.md`.
7. Проверить решение о коммерции: по плану магазин, скидки и eSIM в приложение не входят.

### Выпуск сборки

1. Увеличить `CURRENT_PROJECT_VERSION` в `ios/Config/Base.xcconfig`.
2. На Mac создать `Local.xcconfig` с Team ID из примера.
3. Собрать и прогнать тесты в Xcode: на GitHub этого никто не делает.
4. Product → Archive → Distribute App → TestFlight & App Store.
5. В App Store Connect добавить сборку в группу внутренних тестировщиков.

## На чём легко ошибиться

- GitHub Actions не собирает iOS и не запускает тесты Swift: ошибка в ios/ пройдёт все проверки зелёной. Сборку и тесты делает владелец в Xcode (`.github/workflows/checks.yml`, `docs/ios-native-plan.md`, правило 7).
- Правка `ios/Tourricon/*.lproj` или `ios/Config/Base.xcconfig` запускает сборку Android: Gradle читает `Base.xcconfig`, а тексты Android создаются из таблиц iOS. После правки общих таблиц нужен node `scripts/android-strings.mjs`, иначе проверка упадёт (`.github/workflows/android.yml`, `android/app/build.gradle.kts`, `android/strings.json`).
- В apple-app-site-association стоит слово TEAMID. Пока владелец не заменит его, ссылки не открывают приложение, а окно Google не возвращает ответ (`public/.well-known/apple-app-site-association`).
- Кнопка «Войти через Apple» в приложении есть, но без аккаунта Apple Developer, провайдера в Supabase и секретов apple-auth вход не сработает. Без него App Store приложение не примет: рядом со входом через Google он обязателен (`docs/apple-sign-in.md`, `docs/ios-app-store.md`).
- Сессию продлевает только приложение. Если страница сайта внутри приложения начнёт продлевать её сама, Supabase закроет сессию обоим (`src/lib/iosAppSession.ts`, `ios/Tourricon/Core/Web/WebSessionBridge.swift`).
- Нельзя менять строку «`TourriconApp/<версия>` NativeTabs/1» в user agent и имена сообщений моста только с одной стороны: их читают и сайт, и оба приложения (`src/lib/iosApp.ts`, `ios/Tourricon/Core/Backend/AppConfig.swift`).
- Ссылка внутри страницы сайта не открывает родной экран: WebModel оставляет все адреса tourricon.com в том же окне. Со страницы `/u/<ник>` тур откроется страницей сайта (`ios/Tourricon/Core/Web/WebModel.swift`).
- Сайт внутри приложения iPhone прячет все ссылки в `/shop` и `/esim`, с параметрами тоже (класс is-iphone-app в `src/components/app-shell/glass.css`), но сами страницы открываются. Новый блок с товарами или eSIM надо ещё и не рисовать там: `isIphoneApp()` из `src/lib/iosApp.ts`, проверка — `goodsLinks` в `e2e/support/helpers.ts`.
- RouteParser отбрасывает параметры у `/organizer/bookings` (кроме chat и id) и `/organizer/reviews`: ссылка на вкладку нового раздела откроет в приложении обычные заявки на туры (`ios/Tourricon/App/Routes.swift`).
- Адрес `/account/bookings` в приложении — вкладка «В походе», а не список заявок. Чтобы открыть список, нужен маршрут .account(.bookings), а страницу сайта — .web(path:) (`ios/Tourricon/App/Routes.swift`).
- Флаг «Части посетителей» читается в приложении двумя способами: в «Батле» он значит «всем», в кабинете организатора — «никому, кроме сотрудников», пока не 100 процентов (BattleFlags в `ios/Tourricon/Features/Battle/Data/BattleAPI.swift` и FlagRules в `ios/Tourricon/Features/Organizer/OrganizerRules.swift`).
- Новый вид работы в очереди добавляют в `ios/Tourricon/App/OutboxKinds.swift`, новое место хранения — в `ios/Tourricon/App/PersonalData.swift`: иначе работа не уйдёт после перезапуска, а личное останется на телефоне после выхода. Забытое находит `scripts/ios-app.test.mjs`.
- Обработчик очереди обязан переносить повтор: приложение могут закрыть после ответа сервера. Для этого нужен номер операции, как у `send_booking_message_once` и у пути фото в ClaimQueue.`photoPath`.
- После отправки заявки приложение не спрашивает разрешение на уведомления, хотя документы это обещают: `suggestPermission`(after: .booking) вызывает только HikeReminders. Человек, который только подал заявку, об ответе по push не узнает (`ios/Tourricon/Features/Tours/BookingSheet.swift`, `ios/Tourricon/Features/Hike/HikeReminders.swift`).
- Ответ сервера может прийти уже после выхода, когда список `PersonalData` пройден: всё, что кладут на телефон после `await` (напоминания, карточка тура, виджет, копии чатов), сначала сверяют с `PhoneOwner().person`. Новое такое место дописывают в `AFTER_AN_ANSWER` в `scripts/ios-app.test.mjs`.
- Система хранит 64 отложенных уведомления на приложение. Сейчас они поделены: 40 у «Чатов», 10 у «В походе», 5 у отзывов. Новому разделу нужно уложиться в остаток (`PushRoutes.swift`, `HikeReminders.swift`, `ReviewReminders.swift`).
- Час и координаты сбора в базе есть (`tour_meeting`), но задать их можно только вызовом `set_tour_meeting`: ни сайт, ни приложения этого не делают. Без них нет отсчёта в живой активности и виджете (`supabase/migrations/20261218150000_cc_wallet_tickets.sql`, `docs/ios-wallet.md`).
- `TourTemplatesData.swift` и `KyrgyzstanMapData.swift` — копии файлов сайта. При правке `src/lib/tourTemplates.ts` и `src/lib/battleMap.ts` их надо обновлять; проверка карты (node `scripts/ios-battle-map.mjs` --check) в CI не включена.
- Число на значке приложения считает само приложение. Сервер его не присылает, поэтому на закрытом приложении число не растёт (`ios/Tourricon/Features/Chats/ChatsCounters.swift`, `docs/push.md`).
- Не выбирайте команду в Xcode на вкладке Signing & Capabilities: Team ID попадёт в project.pbxproj и в коммит. Он должен лежать в `Local.xcconfig` (`docs/ios-app.md`, `ios/.gitignore`).
- Экран опыта есть в приложении, но без маршрута: уведомление об опыте открывает страницу `/account/xp` сайта (`ios/Tourricon/App/Routes.swift`, `ios/Tourricon/Features/Chats/PushRoutes.swift`).
- Pull request только с файлами ios/ запускает все восемь частей e2e: в списке исключений Checks есть docs/ и android/, но нет ios/ (`.github/workflows/checks.yml`).
