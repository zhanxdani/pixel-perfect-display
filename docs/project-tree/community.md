# Сообщество и игра

Друзья, поездки вместе, переписка, конкурсы, опыт, лиги и «Батл областей».

Часть [дерева проекта](../project-tree.md). Проверено по коду 22 декабря 2026.

## Люди и переписка

### Кабинет путешественника

Личный раздел вошедшего человека: заявки, пройденные туры, отзывы, друзья, сообщения, конкурсы, опыт, eSIM, настройки. На телефоне меню кабинета — страница «Профиль».

- Адреса на трёх языках собраны в `src/components/account/paths.ts`; у кабинета организатора адресов /en и /ky нет: новый тур, правка тура, профиль и анкета показываются на запомненном языке, остальные страницы — по-русски (`src/i18n/cabinet.ts`).
- «Друзья» и «Уведомления» появляются, когда отвечает `social_badge_counts`; «Опыт» — с флагом battle, «Заявки на походы» — с флагом `xp_claims`.
- ProfileHub общий для путешественника и организатора: в нём переключатель режима, строки бизнеса и магазина.
- Страница «Профиль» держит фото, данные, Telegram, push, «Батл и опыт», WhatsApp, Instagram для конкурсов, пароль и удаление аккаунта.
- «Мои заявки» показывают и заявки в магазины вкладкой ?tab=gear.

- **Адреса:** `/account`, `/account/profile`, `/account/settings`, `/account/bookings`, `/account/completed`, `/account/reviews`
- **Код:** `src/routes/account.tsx`, `src/components/account/pages/AccountLayout.tsx`, `src/components/account/ProfileHub.tsx`, `src/components/account/paths.ts`, `src/components/account/pages/ProfilePage.tsx`, `src/components/account/pages/BookingsPage.tsx`
- **Функции базы:** `save_my_profile`, `social_badge_counts`
- **Приложения:** iOS: вкладка «Профиль» и её страницы — свои экраны. Android: корень «Профиля» свой; «Мои заявки», паспорт и настройки уведомлений — тоже свои экраны, отзывы, друзья, личные данные, настройки и кабинет организатора ведут на страницы сайта.
- **Подробно:** `docs/app-shell.md`, `docs/ios-profile.md`, `docs/account-deletion.md`
- **Тесты:** `e2e/profile-hub.spec.ts`, `e2e/account-profile.spec.ts`

### Друзья и лента

Взаимная дружба путешественников: заявка и согласие, поиск, подсказки «Вы были вместе в туре», лента событий друзей, блокировка и жалоба. Работает без флага, появляется у вошедшего человека, когда база отвечает на `social_badge_counts`.

- Дружба хранится одной строкой на пару (`user_low` < `user_high`). Встречная заявка сразу считается согласием. Заявка живёт 60 дней.
- Лимиты в базе: 30 заявок за сутки и 50 ожидающих ответа (`friend_limit`). Без ника дружить нельзя (`username_required`).
- Заблокированный человек при заявке получает тот же ответ, что и при «Никто не может добавить»: он не узнаёт о блокировке.
- 👍 на туре — это и есть «Хочу поехать» (таблица `tour_likes`); триггер `tour_likes_social` добавляет его в ленту и ищет совпадения. Если 👍 поставили оба друга и видят «Хочу поехать» друг друга, каждый получает уведомление о совпадении: один раз на пару и тур, не больше трёх совпадений в день на человека.
- События ленты пишет только база, лента показывает их 90 дней (сами строки `social_events` по сроку не удаляются) и проверяет видимость при чтении. Поэтому смена приватности действует и на старые события.
- Лица друзей на карточках туров приходят одним запросом `friends_wanting`: хук собирает карточки экрана за 30 мс.
- Ссылка-приглашение `/u/<ник>?ref=1` спрашивает «Добавить в друзья?» и запоминает пригласившего для опыта (страница достижения с `?ref=1` тоже запоминает); ?add=1 только спрашивает.
- На главной есть блок друзей: функция `home_social_strip`, запрос через 1,2 секунды после загрузки.

- **Адреса:** `/account/friends`, `/en/account/friends`, `/ky/account/friends`
- **Код:** `src/lib/social.ts`, `src/components/social/FriendsPage.tsx`, `src/components/social/FeedList.tsx`, `src/components/social/WishMatchSheet.tsx`, `src/routes/account.friends.tsx`, `supabase/migrations/20261106120000_cc_social.sql`, `supabase/functions/telegram-notify/social.ts`
- **Таблицы:** `friendships`, `user_blocks`, `social_events`, `social_rate_log`, `wish_intents`, `wish_match_log`, `tour_likes`
- **Функции базы:** `send_friend_request`, `respond_friend_request`, `my_friends`, `my_friend_requests`, `friend_suggestions`, `search_travellers`, `friends_feed`, `friends_wanting`, `my_wish_matches`, `toggle_go_with`, `block_user`
- **Edge-функции:** `telegram-notify`
- **Приложения:** iOS: свой экран (лента, друзья, поиск, QR-код, заблокированные). Android: страница сайта внутри приложения.
- **Подробно:** `docs/social.md`, `docs/ios-friends.md`
- **Тесты:** `supabase/tests/cc_social_test.sql`, `supabase/tests/cc_organizer_mark_test.sql`, `e2e/social.spec.ts`, `e2e/organizer-mark.spec.ts`

### Профиль путешественника

Страница человека: пройденные туры, «Хочу поехать», «Скоро еду», отзывы, друзья, а с флагом battle ещё лига, XP и достижения. Владелец выбирает, кто видит каждый раздел; гость видит только открытое всем.

- Одно правило видимости на всё — функция `can_see`(зритель, владелец, видимость). Её вызывают профиль, разделы, счётчики, лента, поиск, опыт и батл.
- По умолчанию друзьям видны «Пройденные», «Хочу поехать», «Скоро еду» и список друзей; всем видны «Отзывы» и «Достижения». Города и «О себе» посторонние не видят никогда.
- У отдельного тура в «Пройденных» и «Скоро еду» видимость можно сделать только строже, чем у раздела, или скрыть тур.
- До окна первого входа (`complete_social_onboarding`) 👍 человека видит только он сам.
- Сервер рисует страницу как для гостя, вошедший читает её ещё раз своей сессией. Поисковики допускаются, только если «Пройденные» открыты всем; в sitemap профилей нет.
- Человек отдаётся функцией _person: ник, имя, фото и значок «Организатор». Телефон, email и мессенджеры не отдаются никому.

- **Адреса:** `/u/$username`, `/en/u/$username`, `/ky/u/$username`
- **Код:** `src/routes/u.$username.tsx`, `src/components/social/TravellerProfilePage.tsx`, `src/components/social/PrivacyControls.tsx`, `src/components/social/ProfileActions.tsx`, `src/lib/social.ts`, `src/lib/socialSeo.ts`, `supabase/migrations/20261106120000_cc_social.sql`
- **Таблицы:** `profile_privacy`, `profile_item_visibility`, `profile_reports`
- **Функции базы:** `get_traveller_profile`, `get_traveller_section`, `save_profile_privacy`, `complete_social_onboarding`, `set_item_visibility`, `report_profile`, `can_see`, `save_my_profile`
- **Приложения:** iOS: сама страница `/u/<ник>` открывается страницей сайта; личные данные и «Кто видит мой профиль» — свои экраны. Android: страница сайта.
- **Подробно:** `docs/social.md`, `docs/ios-profile.md`
- **Тесты:** `supabase/tests/cc_social_test.sql`, `e2e/social.spec.ts`, `e2e/xp-traveller.spec.ts`

### Поездки вместе

Путешественник собирает друзей на тур и отправляет организатору одну обычную заявку на всех. Участники попадают в поездку по приглашению или по ссылке, статус поездки повторяет статус заявки.

- Код поездки — 20 случайных шестнадцатеричных знаков. Друг по ссылке входит сразу, остальные просятся, и решает собирающий.
- Гость и человек, который не друг собирающего и не приглашён, видят только тур и имя собирающего: без даты, мест и участников. Друг собирающего и приглашённый видят всё ещё до согласия. Страница закрыта от поисковиков.
- Мест — от двух (или минимума тура) до максимума тура; если максимума нет, до 50. Дата новой поездки не раньше завтрашней, у поездки из своей заявки — дата заявки. Открытых поездок у человека не больше 20. Участник берёт с собой до трёх человек без аккаунта, собирающий — сколько позволяют места.
- Главная заявка — `group_trips.booking_id`. Кого какая заявка везёт, записано в `group_trip_members.covered_by`.
- Пока заявка новая, она обновляется числом мест. После подтверждения новые люди уходят отдельной заявкой «Дополнение к группе».
- Тур в «Пройденных», отзыв и опыт получают только те, кого везла принятая или проведённая заявка (`_member_went`).
- На групповой тур без «Другой даты» поездку собрать нельзя: триггер `group_trips_custom_date` отвечает `custom_date_off`.
- Дату, места и заметку меняют только в статусе gathering, а дату — пока нет заявки (`update_group_trip`, `set_trip_seats`).

- **Адреса:** `/trips/$code`, `/en/trips/$code`, `/ky/trips/$code`, `/account/bookings`
- **Код:** `src/routes/trips.$code.tsx`, `src/components/social/GroupTripPage.tsx`, `src/components/social/CreateTripSheet.tsx`, `src/components/social/TripsTogether.tsx`, `src/components/account/pages/BookingsPage.tsx`, `src/lib/social.ts`, `supabase/migrations/20261106120000_cc_social.sql`
- **Таблицы:** `group_trips`, `group_trip_members`, `bookings`
- **Функции базы:** `create_group_trip`, `invite_to_trip`, `trip_link_join`, `want_to_join`, `approve_trip_member`, `send_trip_booking`, `cancel_group_trip`, `get_group_trip`, `my_group_trips`, `organizer_group_bookings`
- **Edge-функции:** `telegram-notify`, `booking-emails`
- **Приложения:** iOS и Android: страница сайта внутри приложения, своего экрана нет.
- **Подробно:** `docs/social.md`
- **Тесты:** `supabase/tests/cc_social_test.sql`, `e2e/social.spec.ts`

### Колокольчик и уведомления

Лента уведомлений вошедшего человека: друзья, поездки, свободное место на выезд, события опыта и батла. Часть видов дополнительно уходит в Telegram, единицы — на телефон.

- Таблица `social_notifications` общая: в неё пишут друзья, поездки, выезды (`seat_free`) и опыт (xp).
- `_social_notify` не повторяет одинаковое уведомление 24 часа и молчит при блокировке и неактивном аккаунте.
- В Telegram уходят только заявка в друзья, приглашение, просьба присоединиться, «в деле», статус поездки, опыт и свободное место на выезд (`seat_free` идёт через общую очередь `telegram_notifications` и переключатель заявок `notify_bookings`). Совпадение 👍, «Поеду с тобой» и «заявка принята» остаются в колокольчике.
- На телефон и в браузер (push) из этой области идут только `seat_free` и xp. Заявки в друзья, приглашения в поездку, сообщения друзей и команды push не дают.
- Очередь Telegram своя: `telegram_social_notifications`. Переключатель «Друзья и поездки в Telegram» — `telegram_accounts.notify_social`, команда `/stop` в боте его выключает.

- **Адреса:** `/account/notifications`, `/en/account/notifications`, `/ky/account/notifications`
- **Код:** `src/components/social/Notifications.tsx`, `src/lib/social.ts`, `src/lib/xpSocial.ts`, `supabase/functions/telegram-notify/social.ts`, `supabase/functions/_shared/xp-texts.ts`, `supabase/migrations/20261202110000_cc_web_push.sql`
- **Таблицы:** `social_notifications`, `telegram_social_notifications`, `push_notifications`, `telegram_accounts`
- **Функции базы:** `my_notifications`, `mark_notifications_read`, `social_badge_counts`, `_social_notify`
- **Edge-функции:** `telegram-notify`, `push-notify`
- **Приложения:** iOS и Android: свой экран — раздел «Уведомления» во вкладке «Чаты».
- **Подробно:** `docs/social.md`, `docs/xp.md`, `docs/push.md`, `docs/telegram.md`
- **Тесты:** `supabase/tests/cc_social_test.sql`, `e2e/social.spec.ts`, `e2e/xp-notify.spec.ts`

### Сообщения друзей

Взаимные друзья переписываются в разделе «Сообщения». Дружба кончилась — переписку можно только читать; блокировка прячет её у обоих.

- Только текст от 1 до 2000 знаков. Не больше 30 сообщений за 10 минут в одной переписке. Показываются последние 200.
- Аккаунт моложе суток начинает не больше трёх переписок в день (`chat_new_account_limit`).
- Прямой связи с сервером нет: открытая переписка спрашивает раз в 5 секунд, список — раз в 15, счётчик — раз в минуту.
- В Telegram уходит одно сообщение на пачку: пока друг не прочитал, 15 минут новых нет.
- Приложения отправляют через `send_friend_message_once` со своим номером: повтор после обрыва не создаёт второе сообщение (таблица `chat_sends`).
- Удаление аккаунта удаляет переписку целиком, вместе с сообщениями друга.

- **Адреса:** `/account/messages`, `/en/account/messages`, `/ky/account/messages`
- **Код:** `src/lib/friendChat.ts`, `src/components/social/MessagesPage.tsx`, `src/components/chat/ChatThread.tsx`, `src/routes/account.messages.tsx`, `supabase/migrations/20261127230000_cc_friend_chat.sql`, `supabase/migrations/20261218140000_cc_app_chats.sql`, `supabase/functions/telegram-notify/chat.ts`
- **Таблицы:** `friend_chats`, `friend_messages`, `friend_chat_reads`, `chat_sends`, `telegram_chat_notifications`
- **Функции базы:** `friend_chat`, `send_friend_message`, `friend_chat_read`, `my_friend_chats`, `my_friend_unread`, `send_friend_message_once`
- **Edge-функции:** `telegram-notify`
- **Приложения:** iOS и Android: свой экран во вкладке «Чаты», с чтением без сети и очередью отправки.
- **Подробно:** `docs/friend-chat.md`, `docs/chat-safety.md`
- **Тесты:** `supabase/tests/cc_friend_chat_test.sql`, `supabase/tests/cc_app_chats_test.sql`, `e2e/friend-chat.spec.ts`

### Переписка с командой

У каждого аккаунта одна переписка с модераторами и администраторами Tourricon. Начать может и человек, и команда; дружба не нужна.

- Открывается адресом ?with=team. Пункт «Сообщения» в кабинете есть всегда, даже без раздела друзей.
- Запрет писать, фильтр слов и предупреждения сюда не действуют: здесь запрет и оспаривают.
- Команда видит переписки в `/admin/chat`, вкладка «Чаты». «Прочитано» общее на всю команду.
- Человек видит подпись «Команда Tourricon», а команда — имя сотрудника, который ответил.
- Организатор видит ту же переписку на `/organizer/messages`: один аккаунт — одна переписка.
- Сообщение команды приходит в Telegram независимо от переключателей уведомлений; команде о новом сообщении бот пишет один раз, пока его не прочли.

- **Адреса:** `/account/messages`, `/organizer/messages`, `/admin/chat`
- **Код:** `src/lib/teamChat.ts`, `src/components/social/MessagesPage.tsx`, `src/components/admin/TeamChats.tsx`, `src/routes/admin.chat.tsx`, `src/routes/organizer._cabinet.messages.tsx`, `supabase/migrations/20261128160000_cc_team_chat.sql`
- **Таблицы:** `team_chats`, `team_messages`, `telegram_chat_notifications`
- **Функции базы:** `my_team_chat`, `send_team_message`, `send_team_message_once`, `staff_team_chats`, `staff_team_find_people`, `staff_send_team_message`, `staff_team_unread`
- **Edge-функции:** `telegram-notify`
- **Приложения:** iOS и Android: первая строка в «Чатах», свой экран. Сторона команды есть только на сайте.
- **Подробно:** `docs/team-chat.md`
- **Тесты:** `supabase/tests/cc_team_chat_test.sql`, `e2e/team-chat.spec.ts`

### Безопасность переписки

Три слоя защиты чата заявки и чата друзей: предупреждения под рискованным сообщением, жалоба с решением модератора, автоматический фильтр слов и рассылок. Команда читает переписку только по жалобе.

- Признаки риска (ссылка, карта, криптовалюта, код, деньги, другой мессенджер, «поддержка») считает база при чтении; получатель видит не больше двух предупреждений.
- Сообщение с признаком риска уходит в Telegram без текста.
- Жалоба открыта с 5 декабря 2026 года. База сама прикладывает последние 50 сообщений.
- Три человека пожаловались за неделю или три попытки отправить запрещённое за сутки — отправка приостанавливается до решения команды.
- У запрета три независимые причины: `manual_until`, `auto_reports`, `auto_filter`. Решение по жалобе не снимает приостановку фильтра, и наоборот.
- Запрещённое сообщение не даёт ошибку: функция отвечает {blocked: категория}, чтобы попытка осталась в счётчике. Один и тот же текст от 20 знаков не уходит пятому собеседнику за сутки.
- Решения: нарушения нет, предупредить, запретить писать на 7 или 30 дней, заблокировать аккаунт. Предупредить, ограничить или заблокировать сотрудника может только администратор; закрыть жалобу на него как «нарушения нет» может и модератор. О себе не решает никто.

- **Адреса:** `/admin/chat`
- **Код:** `src/lib/chatSafety.ts`, `src/lib/chatReports.ts`, `src/components/chat/ChatReportDialog.tsx`, `src/routes/admin.chat.tsx`, `src/components/admin/ChatReports.tsx`, `src/components/admin/ChatSignals.tsx`, `src/components/admin/ChatFilterTerms.tsx`, `supabase/migrations/20261128140000_cc_chat_moderation_fixes.sql`
- **Таблицы:** `chat_reports`, `chat_restrictions`, `chat_filter_terms`, `chat_filter_hits`, `chat_signals`, `profile_reports`
- **Функции базы:** `_chat_flags`, `_chat_screen`, `report_chat`, `my_chat_safety`, `staff_chat_reports`, `staff_resolve_chat_report`, `staff_chat_signals`, `staff_resolve_chat_signal`, `staff_save_chat_filter_term`, `chat_reports_from`
- **Edge-функции:** `telegram-notify`
- **Приложения:** iOS и Android: предупреждения, запрет на отправку и жалоба есть в своих экранах чата. Решения команды — только на сайте.
- **Подробно:** `docs/chat-safety.md`, `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_chat_safety_test.sql`, `supabase/tests/cc_chat_reports_test.sql`, `supabase/tests/cc_chat_filter_test.sql`, `supabase/tests/cc_chat_moderation_fixes_test.sql`, `e2e/chat-safety.spec.ts`, `e2e/chat-reports.spec.ts`, `e2e/chat-filter.spec.ts`

## Конкурсы

### Фотоконкурсы

Администратор создаёт конкурс, участники загружают фото, остальные ставят лайки и комментируют, администратор публикует победителей. Гость видит всё, для действий нужен вход.

- Этапы: draft, announced, accepting, voting, judging, finished, cancelled. Из черновика в анонс переводит администратор, дальше до judging этапы меняет `pg_cron` раз в 5 минут по датам конкурса, в finished переводит только публикация итогов администратором.
- Лайк требует подтверждённой почты и аккаунта не моложе срока конкурса (по умолчанию 3 дня); за свою работу голосовать нельзя, не больше 20 лайков в минуту.
- Баллы — лайки, засчитанные комментарии и оценка жюри с весами конкурса. Пересчитывают триггеры в той же транзакции.
- Счётчики нельзя прочитать из таблицы: на эти колонки нет прав, только через функции. Так скрытые счётчики не утекают.
- Фото лежит в открытом бакете contest-entries по пути {конкурс}/{человек}/{uuid}. Файл поданной работы удалить нельзя (`contest_photo_used`). Из Instagram ничего не загружается, пост встраивается по нажатию.
- Модератор проверяет работы, комментарии и жалобы. Запретить человеку участвовать в конкурсах (`admin_ban_from_contests`) база тоже разрешает модератору, но кнопка есть только во вкладке администратора. Остальное управление — у администратора.
- Уведомления о конкурсах идут только письмом (функция contest-emails), на русском или английском. Колокольчика, Telegram и push нет.

- **Адреса:** `/contests`, `/contests/$slug`, `/contests/$slug/submit`, `/contests/$slug/entries/$entryId`, `/account/contests`, `/admin/contests`, `/unsubscribe/contests`
- **Код:** `src/lib/contests.ts`, `src/components/contests/ContestPageView.tsx`, `src/components/contests/SubmitEntryPage.tsx`, `src/components/contests/EntryPageView.tsx`, `src/lib/contestsAdmin.ts`, `src/components/admin/contests/ContestAdminScreen.tsx`, `drizzle/migrations/0007_cc_contests.sql`, `supabase/functions/contest-emails/templates.ts`
- **Таблицы:** `contests`, `contest_translations`, `contest_entries`, `contest_votes`, `contest_comments`, `contest_reports`, `contest_events`, `contest_emails`, `contest_news_tokens`, `contest_email_settings`
- **Функции базы:** `get_contests`, `get_contest_page`, `get_contest_entries`, `submit_contest_entry`, `toggle_contest_like`, `add_contest_comment`, `report_contest_content`, `admin_upsert_contest`, `admin_moderate_entry`, `admin_publish_results`, `contest_advance_stages`, `contest_emails_kick`
- **Edge-функции:** `contest-emails`
- **Приложения:** iOS: свои экраны внутри вкладки «Батл» (список, конкурс, работа, подача фото). Android: те же свои экраны.
- **Подробно:** `docs/contests.md`, `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_contests_test.sql`, `supabase/tests/cc_contests_admin_emails_test.sql`, `e2e/contests-ui.spec.ts`, `e2e/contests-admin.spec.ts`

## Опыт, лиги и батл

### Опыт и лиги

Опыт путешественника за туры, отзывы, конкурсы, походы и приглашения. По сумме опыта человек получает одну из шести лиг. Всё видимое закрыто флагом battle, но база начисляет опыт и при выключенном флаге.

- Лиги и пороги: Бронза 0, Серебро 300, Золото 1000, Платина 2500, Алмаз 5000, Легенда 10000. Пороги и суммы меняет администратор.
- Начальные суммы: тур 100, многодневный +50, высота от 3000 м +50 и от 4000 м +100, новая область +50, отзыв 30, работа конкурса 20, места 300, 150, 75, собирающему группу 30, первый тур приглашённого 100.
- Все изменения идут через `xp_award` и `xp_reverse` под блокировкой строки `traveller_xp`. Опыт не опускается ниже нуля.
- За туры, отзывы и конкурсы опыт не прибавляют по событию, а сверяют: `_xp_sync_user` приводит журнал к тому, что положено сейчас.
- Организатор и администратор отметили «Состоялся» — опыт сразу. Отметил сам турист — через 7 дней, организатор может оспорить.
- Журнал `xp_ledger` видят только сотрудники. Путешественник видит сумму, лигу и достижения.
- Лига видна рамкой вокруг фото в отзывах, у друзей, в чатах и в заявках у организатора.

- **Адреса:** `/account/xp`, `/en/account/xp`, `/ky/account/xp`
- **Код:** `src/lib/xp.ts`, `src/lib/leagues.ts`, `src/components/account/pages/XpPage.tsx`, `src/components/xp/HomeXpCard.tsx`, `src/components/xp/XpCongrats.tsx`, `src/lib/xpMarks.ts`, `supabase/migrations/20261206100000_cc_xp_core.sql`, `supabase/migrations/20261207130000_cc_xp_auto.sql`
- **Таблицы:** `traveller_xp`, `xp_ledger`, `xp_rules`, `xp_leagues`, `xp_booking_completions`, `xp_restrictions`, `xp_place_tags`
- **Функции базы:** `xp_award`, `xp_reverse`, `_xp_sync_user`, `xp_award_due`, `xp_backfill`, `get_my_xp`, `get_traveller_xp`, `get_xp_catalog`, `get_xp_leagues`, `get_review_leagues`, `organizer_booking_leagues`, `organizer_xp_marks`, `organizer_xp_dispute`
- **Edge-функции:** `booking-emails`, `telegram-notify`
- **Флаг:** battle
- **Приложения:** iOS: свой экран «Опыт и награды» во вкладке «Батл». Android: такой же свой экран. В обоих опыт, лига и поздравления скрыты, пока батл не открыт человеку, как на сайте.
- **Подробно:** `docs/xp.md`, `docs/xp-components.md`, `docs/flags.md`
- **Тесты:** `supabase/tests/cc_xp_core_test.sql`, `supabase/tests/cc_xp_auto_test.sql`, `supabase/tests/cc_xp_profile_test.sql`, `supabase/tests/cc_xp_audit_fixes_test.sql`, `e2e/xp-traveller.spec.ts`, `e2e/xp-auto.spec.ts`, `e2e/xp-components.spec.ts`

### Достижения

Значки за туры, области, высоту, места, конкурсы, походы и батл. Каждый выдаётся один раз и может дать бонус опыта. У полученного достижения есть своя страница для ссылки.

- Условие получения записано в коде базы. Администратор меняет только включение, бонус и тексты.
- Страница достижения отвечает 404 без объяснений, если раздел «Достижения» открыт не всем, значок не получен или флаг battle не пускает зрителя.
- Картинки превью нарисованы заранее: по одной на достижение и язык в `public/og/achievements`, плюс общая _default.jpg.
- Достижения, выданные сверкой, сверка может забрать; если тот же значок подтвердила заявка на поход, он остаётся.
- «Поделиться» на сайте ведёт на страницу достижения, пока её может открыть любой, иначе на профиль. Приложения ведут на профиль.
- Поздравление показывается при следующем визите, а не в момент получения. Визит — сессия вкладки; он кончается и после 4 часов без касаний. Тихие начисления поздравлений не дают.
- Кто скрыл себя в рейтинге батла, у того другие не видят и значков батла; страница такого достижения — 404.
- Значки сезона батла тоже выдаются один раз за всё время: второй раз чемпион сезона бонуса не получит.

- **Адреса:** `/u/$username/a/$code`, `/en/u/$username/a/$code`, `/ky/u/$username/a/$code`
- **Код:** `src/routes/u.$username_.a.$code.tsx`, `src/components/xp/AchievementPageView.tsx`, `src/components/xp/AchievementBadge.tsx`, `src/components/xp/LeagueUpDialog.tsx`, `src/lib/xpSocial.ts`, `src/lib/leagues.ts`, `scripts/og-achievements.mjs`
- **Таблицы:** `xp_achievements`, `xp_user_achievements`, `xp_auto_achievements`, `xp_events`
- **Функции базы:** `xp_unlock_achievement`, `get_achievement_page`, `mark_xp_events_seen`
- **Флаг:** battle
- **Приложения:** iOS: список и медаль крупно есть в своём экране опыта; страница достижения — страница сайта. Android: так же.
- **Подробно:** `docs/xp.md`, `docs/xp-components.md`
- **Тесты:** `supabase/tests/cc_xp_invites_notify_test.sql`, `e2e/xp-achievement-page.spec.ts`, `e2e/xp-components.spec.ts`

### Заявки на походы

Путешественник, сходивший в горы сам, присылает фото и описание. Модератор одобряет, отклоняет или один раз просит уточнить; одобрение даёт опыт и достижения.

- Опыт по высоте: 40, от 3000 м 80, от 4000 м 150, от 5000 м 300; от трёх дней +60, зимой +40. Модератор может изменить сумму на ±50 %.
- Лимиты: 3 заявки на проверке, 5 за семь дней, одно место раз в 365 дней, поход не старше 730 дней, аккаунт не моложе 7 дней с подтверждённой почтой или Telegram.
- Фото от 1 до 5, в закрытом бакете xp-claim-photos, только JPEG. Отпечаток sha256 считает браузер: это защита от повтора файла, а не от подделки.
- Модератор берёт заявку в работу на 30 минут. Решение одно: второй получает `xp_claim_already_decided`. Свою заявку не решает никто.
- Решение можно отменить (`staff_undo_xp_claim`): заявка снова ждёт, опыт, достижения и бонусы за неё снимаются. Модератор отменяет своё и не позже 24 часов, если администратор ничего по ней не снял вручную; администратор — любое.
- Туристу не отдаются внутренний комментарий и имя решившего.
- При выключенном флаге подать заявку нельзя, но уже поданные сотрудники могут решить.

- **Адреса:** `/account/xp/claims`, `/account/xp/claim`, `/admin/xp/claims`
- **Код:** `src/lib/xpClaims.ts`, `src/components/account/pages/XpClaimFormPage.tsx`, `src/components/account/pages/MyXpClaimsPage.tsx`, `src/components/admin/xpClaims/XpClaimsAdmin.tsx`, `src/lib/exif.ts`, `supabase/migrations/20261207140000_cc_xp_claims.sql`, `supabase/migrations/20261225100000_cc_xp_decisions.sql`
- **Таблицы:** `xp_claims`, `xp_claim_photos`, `xp_restrictions`
- **Функции базы:** `submit_xp_claim`, `add_xp_claim_info`, `my_xp_claims`, `staff_xp_claims_queue`, `staff_claim_xp_claim`, `staff_decide_xp_claim`, `staff_undo_xp_claim`
- **Флаг:** xp_claims
- **Приложения:** iOS: свой путь «Отметить поход» — камера, координаты, форма, отправка без сети. Android: такой же свой путь.
- **Подробно:** `docs/xp-claims.md`, `docs/ios-battle.md`
- **Тесты:** `supabase/tests/cc_xp_claims_test.sql`, `e2e/xp-claims.spec.ts`

### Награды лиг

Лига даёт скидку на eSIM от самого Tourricon и скидки, которые организаторы назначают сами. Скидки организаторов закрыты флагом, скидка на eSIM — отдельным переключателем.

- Скидка на eSIM: Бронза 0, Серебро 3, Золото 5, Платина 7, Алмаз 10, Легенда 12 %. Не ниже себестоимости и не суммируется с другой акцией.
- Скидку на eSIM ставит триггер на `esim_orders`. Она включена по умолчанию (`esim_settings.league_discount_enabled`) и видна тем, кому открыт флаг battle; от `league_discounts` она не зависит.
- Организатор задаёт скидку на все туры или на один, от 1 до 30 %, минимальная лига — от Золота. Кабинет: `/organizer/discounts`.
- Снимок скидки пишется в `bookings.league_discount` при создании заявки и больше не меняется: добавленные позже люди идут без скидки.
- В группе скидка считается на каждого участника с аккаунтом по его лиге.
- Tourricon денег за тур не берёт: скидку организатор даёт сам, когда турист ему платит.

- **Адреса:** `/account/xp`, `/organizer/discounts`, `/tours/$slug`
- **Код:** `src/lib/leagueRewards.ts`, `src/components/xp/MyRewards.tsx`, `src/components/xp/TourLeagueDiscount.tsx`, `src/routes/organizer._cabinet.discounts.tsx`, `supabase/functions/_shared/league-discount.ts`, `supabase/migrations/20261207150000_cc_xp_rewards.sql`
- **Таблицы:** `organizer_league_discounts`, `esim_settings`, `bookings`
- **Функции базы:** `my_league_rewards`, `my_esim_league_discount`, `get_tour_league_discount`, `organizer_save_league_discount`, `organizer_delete_league_discount`, `staff_booking_league_discounts`, `admin_esim_set_league_discount`
- **Edge-функции:** `booking-emails`, `telegram-notify`
- **Флаг:** league_discounts
- **Приложения:** iOS: скидок в приложении нет, приложение ничего не продаёт. Android: своего экрана нет, только страница сайта.
- **Подробно:** `docs/xp.md`
- **Тесты:** `supabase/tests/cc_xp_rewards_test.sql`, `e2e/xp-rewards.spec.ts`

### Приглашения друзей

Человек делится ссылкой на свой профиль. Если по ней зарегистрировался новый путешественник и прошёл первый тур, пригласивший получает опыт.

- Ник пригласившего хранится в браузере 7 дней и отправляется один раз после входа (InviteClaim в корне сайта).
- База засчитывает приглашение, только если аккаунту меньше 24 часов, поле ещё пустое, это не сам человек и нет круга приглашений.
- За первый тур приглашённого — 100 опыта, не больше 10 друзей в календарный месяц по Бишкеку. Отмена единственного тура отменяет и бонус.
- Три приглашённых с пройденным туром дают достижение inviter.
- Ник живёт в одном браузере: ссылка, открытая в Telegram, а подтверждение почты в Safari — приглашение не засчитается.

- **Адреса:** `/u/$username`, `/account/friends`
- **Код:** `src/lib/invite.ts`, `src/components/social/FriendsPage.tsx`, `src/routes/u.$username.tsx`, `supabase/migrations/20261207190000_cc_xp_invites_notify.sql`
- **Таблицы:** `xp_ledger`, `xp_rules`
- **Функции базы:** `set_invited_by`
- **Приложения:** iOS: QR-код и ссылка-приглашение есть в экране «Друзья». Android: страница сайта.
- **Подробно:** `docs/xp.md`, `docs/social.md`
- **Тесты:** `supabase/tests/cc_xp_invites_notify_test.sql`, `e2e/xp-invites.spec.ts`

### Уведомления об опыте

События опыта и батла раз в 5 минут расходятся в колокольчик, Telegram и push. Человек выключает их одним переключателем «Батл и опыт».

- Доставляет задание `pg_cron` xp-events-deliver. Тихие события не доставляются никогда.
- Если флаг battle закрыт для человека, событие помечается skipped и позже не придёт.
- События `battle_*` доходят не чаще раза в сутки. Лиги, достижения, заявки и итоги сезона не ограничены.
- В уведомление попадают только разрешённые ключи payload (`_xp_event_data`). Новый ключ требует правки этой функции.
- `battle_region_place` («область поднялась») пишет `battle_track_places`, `battle_season_ending` («до конца сезона») — `battle_season_ending()` раз за сезон, за 3 дня до конца; получают только участники.
- Отменили решение по заявке, о котором человек уже знает, — он узнаёт, что заявка снова на проверке.
- У push об опыте и о батле на телефонах свои выключатели `app_push_xp` и `app_push_battle`, оба по умолчанию выключены; общий «Батл и опыт» (`notify_xp`) стоит над ними.

- **Адреса:** `/account/profile`, `/admin/health`
- **Код:** `src/lib/xpSocial.ts`, `supabase/functions/_shared/xp-texts.ts`, `supabase/migrations/20261207190000_cc_xp_invites_notify.sql`, `supabase/migrations/20261207200000_cc_xp_audit_fixes.sql`, `src/components/account/pages/ProfilePage.tsx`
- **Таблицы:** `xp_events`, `social_notifications`, `telegram_social_notifications`, `push_notifications`
- **Функции базы:** `xp_events_deliver`, `set_xp_notify`, `battle_track_places`, `battle_season_ending`
- **Edge-функции:** `telegram-notify`, `push-notify`
- **Флаг:** battle
- **Приложения:** iOS и Android: видны в своей ленте уведомлений; push об опыте и батле на iPhone по умолчанию выключен.
- **Подробно:** `docs/xp.md`, `docs/push.md`
- **Тесты:** `supabase/tests/cc_xp_invites_notify_test.sql`, `supabase/tests/cc_xp_audit_fixes_test.sql`, `supabase/tests/cc_xp_decisions_test.sql`, `e2e/xp-notify.spec.ts`

### Картинки «Поделиться»

Браузер сам рисует картинку для сторис или поста и открывает окно «Поделиться» с отправкой, скачиванием, ссылкой, Telegram и WhatsApp.

- Форматы: сторис 1080×1920, пост 1080×1080, превью 1200×630. Ссылка и QR не уходят в чужие сервисы.
- Файлы готовятся при открытии окна: Safari делится только в момент нажатия.
- Если браузер не умеет делиться файлами, остаются скачивание и ссылка. В Telegram Mini App и в приложениях кнопки «Скачать» нет: там файл со страницы не сохранить (`src/lib/saveFile.ts`).
- У достижения и лиги QR ведёт на ссылку-приглашение человека, у батла — на страницу `/battle`.
- Карту на картинки пока не рисуют: холст не ставит подпись OpenStreetMap.

- **Адреса:** `/dev/xp-share`
- **Код:** `src/lib/xpImage.ts`, `src/components/xp/ShareSheet.tsx`, `src/lib/xp.ts`, `src/components/battle/BattlePage.tsx`
- **Флаг:** battle
- **Приложения:** iOS: для лиги и достижения приложение делится текстом и ссылкой, без картинки. Android: так же.
- **Подробно:** `docs/xp-share.md`, `docs/battle.md`
- **Тесты:** `e2e/xp-share.spec.ts`

### Опыт в админке

Экраны для сотрудников: журнал опыта, ручное начисление и снятие, закрытие доступа, настройки сумм, лиг и достижений. Модератору открыты журнал и заявки на походы, остальное только администратору.

- Модератор меняет опыт до ±500 за раз и 2000 в сутки, не себе и не сотрудникам; отменяет только своё за последние 24 часа. У администратора пределов нет.
- У ручного действия обязательны причина и комментарий. Всё пишется в общий журнал админки.
- Доступ к батлу и к заявкам закрывается отдельно, модератором — до 30 дней.
- Изменение правил не пересчитывает прошлые начисления. Изменение порогов лиг пересчитывает лиги людей без уведомлений.
- Перед сохранением порогов админка показывает, у скольких людей сменится лига.
- У лиги меняются порог, скидка на eSIM и скидки организаторов. Цвет, рамка и «Опытный турист» — в коде сайта и приложений; название лежит и в базе, и в коде, из админки его не меняют.

- **Адреса:** `/admin/xp`, `/admin/xp/ledger`, `/admin/xp/settings`, `/admin/xp/seasons`, `/admin/xp/claims`
- **Код:** `src/lib/xpAdmin.ts`, `src/routes/admin.xp.index.tsx`, `src/routes/admin.xp.ledger.tsx`, `src/routes/admin.xp.settings.tsx`, `src/components/admin/xp/XpStaff.tsx`, `supabase/migrations/20261207120000_cc_xp_admin.sql`
- **Таблицы:** `xp_ledger`, `xp_rules`, `xp_leagues`, `xp_achievements`, `xp_restrictions`
- **Функции базы:** `staff_xp_adjust`, `staff_xp_reverse`, `staff_xp_ledger`, `staff_xp_restrict`, `staff_xp_user`, `admin_xp_settings`, `admin_xp_save_rules`, `admin_xp_save_leagues`, `admin_xp_save_achievements`, `admin_xp_save_battle_regions`, `admin_xp_summary`
- **Приложения:** Админка есть только на сайте.
- **Подробно:** `docs/xp.md`, `docs/moderators.md`
- **Тесты:** `supabase/tests/cc_xp_admin_test.sql`, `e2e/xp-admin.spec.ts`

### Батл областей

Сезонное соревнование девяти областей: путешественник выбирает область, и опыт, который он получает в сезоне, становится её очками. Страница, блок на главной и плашки на турах закрыты флагом battle, кнопка в шапке — ещё и флагом `battle_nav`.

- Очки начисляет триггер на журнал опыта. Очки области — сумма лучших 50 участников; число меняет администратор.
- Нужен ник. Область меняется раз в сезон, старые очки остаются прежней области. Кто вышел до конца сезона, наград не получает.
- Страница не получает обновлений сама: она спрашивает `get_battle_feed` раз в 45 секунд, только пока блок виден и вкладка открыта.
- Лента показывает начисление, если раздел профиля, из которого оно пришло, открыт всем; опыт за конкурсы виден всегда, ручные начисления и бонус за приглашение — никогда. Туры по умолчанию видны друзьям и в ленту не попадают.
- Сезоны открывает и закрывает `pg_cron` раз в час, места и обгоны считает раз в минуту. Итоги можно пересчитать 7 дней после конца.
- Сезон создаёт администратор в `/admin/xp/seasons`. Без сезона страница пишет «Первый сезон скоро».
- Плашка «+150 очков» на карточке тура считает только тур и многодневность, поэтому не бывает больше настоящего начисления.

- **Адреса:** `/battle`, `/en/battle`, `/ky/battle`, `/admin/xp/seasons`
- **Код:** `src/components/battle/BattlePage.tsx`, `src/lib/battle.ts`, `src/lib/battleFeed.ts`, `src/lib/battlePoints.ts`, `src/components/home/HomeBattleSection.tsx`, `src/components/battle/BattleNav.tsx`, `src/components/admin/BattleSeasonsAdmin.tsx`, `supabase/migrations/20261207160000_cc_battle.sql`
- **Таблицы:** `battle_regions`, `battle_participants`, `battle_seasons`, `battle_season_points`, `battle_point_rows`, `battle_season_results`, `battle_season_members`, `battle_season_awards`, `battle_region_places`, `battle_overtakes`
- **Функции базы:** `get_battle`, `get_battle_feed`, `my_battle_region`, `battle_join`, `battle_change_region`, `battle_leave`, `battle_update_visibility`, `battle_close_seasons`, `battle_track_places`, `battle_season_ending`, `admin_battle_save_season`, `admin_battle_recalc_season`
- **Флаг:** battle
- **Приложения:** iOS: вкладка «Батл» со своими экранами; смена области, выход и карта — страница сайта. Android: так же.
- **Подробно:** `docs/battle.md`, `docs/ios-battle.md`, `docs/flags.md`
- **Тесты:** `supabase/tests/cc_battle_test.sql`, `supabase/tests/cc_battle_feed_test.sql`, `e2e/battle.spec.ts`, `e2e/battle-live.spec.ts`

### Карта областей

Карта Кыргызстана для батла: семь областей и два города кружками. Контуры взяты из OpenStreetMap, поэтому подпись лицензии обязательна везде, где карта нарисована.

- Данные — один файл `src/lib/battleMap.ts`, около 14 КБ (сами фигуры `BATTLE_MAP` — около 11 КБ). Коды областей те же, что в `battle_regions`, менять их нельзя.
- С `onSelect` области становятся кнопками с клавиатурой и подписью для экранного диктора; без него карта — картинка.
- Карту не ставят в контейнер уже 300 px: кружок города станет меньше 24 px.
- Лицензия ODbL: компонент сам ставит подпись. Любой другой рисунок карты обязан поставить `BATTLE_MAP_ATTRIBUTION`.
- Из тех же данных скрипты делают превью ссылок батла и карту для iPhone.

- **Адреса:** `/battle`, `/dev/battle-map`
- **Код:** `src/lib/battleMap.ts`, `src/components/battle/KyrgyzstanMap.tsx`, `src/components/battle/BattleArenaMap.tsx`, `scripts/battle-map-paths.mjs`, `scripts/battle-og.mjs`, `scripts/ios-battle-map.mjs`, `ios/Tourricon/Features/Passport/KyrgyzstanMapData.swift`
- **Таблицы:** `battle_regions`
- **Флаг:** battle
- **Приложения:** iOS: та же карта в «Паспорте путешественника». Android: так же.
- **Подробно:** `docs/battle-map.md`
- **Тесты:** `e2e/battle-map.spec.ts`

### Паспорт путешественника

Экран приложений iPhone и Android со штампами за места, где человек побывал, и картой девяти областей. На сайте такого экрана нет.

- Штамп дают места завершённого тура и место одобренной заявки на поход. Одно место — один штамп.
- Считаются заявки, где человек сам заявитель (`bookings.tourist_id`). Участникам чужой поездки вместе функция штампов за тур не даёт.
- Второй режим карты показывает места областей в сезоне батла через `get_battle`.
- Последний паспорт хранится на телефоне и виден без сети.

- **Код:** `supabase/migrations/20261221100000_cc_passport.sql`, `ios/Tourricon/Features/Passport/KyrgyzstanMapData.swift`, `android/app/src/main/java/com/tourricon/app/features/passport/KyrgyzstanMapData.kt`, `scripts/ios-battle-map.mjs`
- **Таблицы:** `bookings`, `xp_claims`, `battle_regions`
- **Функции базы:** `my_passport`
- **Приложения:** iOS: свой экран. Android: свой экран.
- **Подробно:** `docs/ios-passport.md`
- **Тесты:** `supabase/tests/cc_passport_test.sql`

### «Галоп по джайлоо»

3D-игра в браузере: барашек Кочкор скачет на коне от джайлоо до снежного перевала, прыгает, пригибается и собирает монеты. Очки вошедшего человека идут в аккаунт и дают опыт. Закрыта флагом.

- 500 очков — 1 XP, до 10 XP в день по Бишкеку. Обе цифры меняет администратор в настройках опыта.
- В «Батл областей» опыт за игру не идёт: условие на триггере журнала.
- Пока закрыт флаг battle, игра пишет «Очки записаны в аккаунт» и слова XP не показывает.
- Гость играет без записи в базу, рекорд хранит браузер.
- База сверяет забег со временем, скоростью коня и числом монет. Правдоподобную выдумку ограничивает предел дня.
- three.js и модели скачивает только эта страница. Модели рисует скрипт Blender.

- **Адреса:** `/game`, `/en/game`, `/ky/game`
- **Код:** `src/lib/game.ts`, `src/components/game/GamePage.tsx`, `src/components/game/GameScreen.tsx`, `src/components/game/JailooRun.tsx`, `src/components/game/engine/rules.ts`, `src/components/game/engine/game.ts`, `scripts/game/models.py`, `supabase/migrations/20270103100000_cc_game.sql`
- **Таблицы:** `game_runs`
- **Функции базы:** `my_game`, `game_start`, `game_finish`
- **Флаг:** game
- **Приложения:** Своего экрана нет.
- **Подробно:** `docs/game.md`, `docs/xp.md`
- **Тесты:** `e2e/game.spec.ts`, `supabase/tests/cc_game_test.sql`

### «Отара»

3D-игра в духе Agar.io: чабан собирает отбившихся овец на джайлоо, большая отара уводит овец у меньшей, на закате побеждает самая большая. Закрыта тем же флагом, что «Галоп по джайлоо».

- День длится 150 секунд: от восхода до заката. Семь соседей — компьютерные игроки.
- Ак кочкор приводит девять овец, волки уносят по одной, кымыз ускоряет, тайган собирает овец издалека.
- Очки идут в тот же аккаунт: 500 очков — 1 XP, предел 10 XP в день один на обе игры. Рекорд свой.
- База сверяет овец, место, очки и время дня.
- Из начала и итога каждой игры есть ссылка на другую.

- **Адреса:** `/game/otara`, `/en/game/otara`, `/ky/game/otara`
- **Код:** `src/components/game/OtaraRun.tsx`, `src/components/game/OtaraScreen.tsx`, `src/components/game/account.tsx`, `src/components/game/shell.tsx`, `src/components/game/otara/rules.ts`, `src/components/game/otara/scene.ts`, `src/components/game/engine/stage.ts`, `supabase/migrations/20270104100000_cc_game_otara.sql`
- **Таблицы:** `game_runs`
- **Функции базы:** `my_game`, `game_start`, `game_finish_otara`
- **Флаг:** game
- **Приложения:** Своего экрана нет.
- **Подробно:** `docs/game.md`, `docs/xp.md`
- **Тесты:** `e2e/game-otara.spec.ts`, `supabase/tests/cc_game_otara_test.sql`

## Квиз и ссылки

### Какой вы путешественник?

Тест из пяти вопросов без входа: в конце один из четырёх типов путешественника, кнопка «Подобрать тур» и картинка для сторис. Нужен, чтобы люди делились результатом.

- Типы: Кочевник, Покоритель вершин, Любитель озёр, Искатель историй. При равенстве побеждает тот, что раньше в списке.
- Базы у теста нет: правила в `src/lib/quiz.ts`, тексты в словарях трёх языков.
- «Подобрать тур» ведёт в каталог с первой категорией типа, которая есть на сайте; если её нет — просто в каталог.
- Картинку 1080×1920 рисует браузер. Где ею нельзя ни поделиться, ни сохранить её (приложение Android, Telegram), отправляется текст со ссылкой. Страница есть в sitemap и открыта поисковикам.
- События аналитики: `quiz_start`, `quiz_result`, `quiz_share`.

- **Адреса:** `/quiz`, `/en/quiz`, `/ky/quiz`
- **Код:** `src/routes/quiz.tsx`, `src/components/quiz/QuizPage.tsx`, `src/lib/quiz.ts`, `src/lib/quizImage.ts`
- **Приложения:** iOS: свой экран с карточками и своей картинкой. Android: страница сайта.
- **Подробно:** `docs/quiz.md`, `docs/ios-quiz.md`
- **Тесты:** `e2e/quiz.spec.ts`

### Превью ссылок

Администратор меняет картинку, заголовок и описание, которые мессенджеры показывают для главной страницы tourricon.com. Поисковые заголовки при этом не меняются.

- Одна строка в таблице `share_preview`. Пустое поле означает текст и картинку сайта.
- Картинку браузер обрезает до 1200×630 и сохраняет в бакет site-media под новым адресом.
- Главная ждёт превью не дольше 1,5 секунды и читает его только на сервере.
- Мессенджеры помнят старое превью днями, поэтому админка даёт свежую ссылку вида /?p=…

- **Адреса:** `/admin/share`, `/`
- **Код:** `src/lib/sharePreview.ts`, `src/routes/admin.share.tsx`, `src/components/admin/SharePreviewEditor.tsx`, `supabase/migrations/20261129160000_cc_share_preview.sql`
- **Таблицы:** `share_preview`
- **Функции базы:** `admin_save_share_preview`
- **Подробно:** `docs/share-preview.md`
- **Тесты:** `supabase/tests/cc_share_preview_test.sql`, `e2e/share-preview.spec.ts`

## По шагам

### Дружба: от заявки до уведомления

1. Человек нажимает «Добавить» на `/u/<ник>` или в поиске «Друзей»: `useFriendAction` в `src/lib/social.ts` вызывает `send_friend_request`.
2. База проверяет ник, блокировку, «кто может добавить» и лимиты, затем пишет строку friendships со статусом pending. Встречная заявка сразу становится accepted.
3. `_social_notify` пишет строку в `social_notifications` и, если бот может писать, в `telegram_social_notifications`.
4. Сайт сразу запускает telegram-notify (`kickTelegramNotifications`); без этого её раз в минуту запускает `pg_cron`.
5. `respond_friend_request` меняет статус на accepted, пишет событие ленты friends и уведомление `friend_accepted`.
6. После любого действия сайт перечитывает все запросы с ключом social (`invalidateSocial`).

### Поездка вместе и одна заявка организатору

1. Собирающий создаёт поездку: `create_group_trip` из совпадения 👍, со страницы тура или из своей заявки. В ответ приходит код для `/trips/<код>`.
2. Друзья входят через `invite_to_trip` и `respond_trip` или по ссылке `trip_link_join`; не друзья ждут `approve_trip_member`.
3. Собирающий отправляет `send_trip_booking`: база создаёт обычную заявку через `_create_booking` и ставит `covered_by` всем участникам.
4. Письма и Telegram организатору уходят по обычному пути заявок, с именами участников.
5. Организатор меняет статус заявки; триггер `bookings_social` меняет статус поездки, закрывает открытые дополнения и уведомляет участников.
6. После «Завершена» триггер `bookings_xp_auto` сверяет опыт заявителя и участников, которых везла принятая заявка.

### Сообщение другу

1. MessagesPage вызывает `send_friend_message`; приложения вызывают `send_friend_message_once` со своим номером.
2. База проверяет дружбу, длину, частоту, новый аккаунт и запрет писать.
3. `_chat_screen` проверяет список слов и рассылку. Запрещённое не сохраняется, ответ — {blocked: категория}.
4. Сообщение пишется в `friend_messages`, время — в `friend_chats`, прочтение отправителя — в `friend_chat_reads`.
5. `_friend_chat_notify` ставит одно сообщение в `telegram_chat_notifications`; триггер `telegram_chat_hide_risky` убирает рискованный текст.
6. Получатель видит сообщение при следующем опросе (5 секунд в открытой переписке) вместе с признаками риска.

### Жалоба на переписку

1. Участник нажимает флажок в шапке чата: `report_chat` прикладывает последние 50 сообщений.
2. При трёх жалобщиках за неделю ставится `chat_restrictions.auto_reports`, и отправка закрывается.
3. Сотрудники получают сообщение в Telegram со ссылкой `/admin/chat?tab=reports`.
4. Модератор решает: `staff_resolve_chat_report` вызывает `_chat_decide` для всех открытых жалоб на человека.
5. Запрет проверяют триггеры на `booking_messages` и `friend_messages`; сайт показывает срок через `my_chat_safety`.

### Фотоконкурс от черновика до итогов

1. Администратор создаёт конкурс в `/admin/contests` (`admin_upsert_contest`), задаёт четыре даты и переводит в анонс.
2. `contest_advance_stages` по расписанию меняет этапы до judging и пишет `contest_events`.
3. Участник загружает фото в contest-entries и вызывает `submit_contest_entry`; при предварительной проверке работа ждёт модератора.
4. Лайки и комментарии пересчитывают баллы триггерами.
5. Администратор снимает накрутку (`admin_contest_suspicious`, `admin_annul_votes`) и публикует итоги `admin_publish_results`.
6. Письма собирает `contest_emails_kick` раз в минуту и отправляет функция contest-emails; триггеры `contest_entries_xp_auto` и `contests_xp_auto` начисляют опыт.

### Опыт за тур, лига и батл

1. Статус заявки становится completed. Триггер `bookings_xp_auto` пишет отметку в `xp_booking_completions`: кто отметил, факты тура и участники на этот момент.
2. Если отметил турист, опыт ждёт 7 дней; организатор может оспорить через `organizer_xp_dispute`. Созревшие отметки засчитывает `xp_award_due` раз в час.
3. `_xp_sync_user` сравнивает положенное с журналом и вызывает `xp_award` или `xp_reverse`.
4. `_xp_apply` меняет сумму и лигу и пишет событие `league_up` или `league_down`; достижения выдаёт `xp_unlock_achievement`.
5. Триггер `xp_ledger_battle_points` прибавляет строку к очкам области, если человек в батле и идёт сезон. Триггер `xp_ledger_invites` начисляет бонус пригласившему.
6. `xp_events_deliver` раз в 5 минут разносит события; окно поздравления покажется при следующем визите.

### Заявка на поход

1. Форма `/account/xp/claim` читает EXIF и отпечаток исходного файла, сжимает фото до 2048 px и загружает в xp-claim-photos.
2. `submit_xp_claim` проверяет флаг, запрет, возраст аккаунта, дату, лимиты и повтор места.
3. Модератор берёт заявку в `/admin/xp/claims` (`staff_claim_xp_claim`) и решает (`staff_decide_xp_claim`); отменить решение — `staff_undo_xp_claim`.
4. Одобрение вызывает `xp_award` с источником claim и выдаёт достижения по высоте, месту и типу.
5. Событие `claim_decided` уходит в колокольчик, Telegram и push без причины и места.

### Сезон батла

1. Администратор создаёт сезон в `/admin/xp/seasons`; сезоны не пересекаются и не начинаются в прошлом.
2. Путешественник выходит на батл: `battle_join` проверяет флаг, ник и запрет, выдаёт `battle_join` и первым ста — pioneer.
3. Опыт превращается в очки через `battle_point_rows` и `battle_season_points`; `battle_track_places` раз в минуту ищет обгоны и говорит о них участникам поднявшейся области. За 3 дня до конца участников предупреждает `battle_season_ending`.
4. `battle_close_seasons` раз в час закрывает закончившийся сезон: запоминает участников, пишет итоги, выдаёт значки и событие `season_result`.
5. Семь дней после конца снятия и отмены ещё меняют очки сезона; администратор пересчитывает итоги `admin_battle_recalc_season`.

## На чём легко ошибиться

- База различает у флага «никому», «сотрудникам» (проверяет роль) и «всем», а долю посетителей не проверяет: при audience = 'percent' функции батла, заявок и скидок открыты всем, доля посетителей лишь прячет интерфейс (`_flag_on` в `supabase/migrations/20261224140000_cc_health_rest.sql`: её спрашивают `_battle_open`, `_xp_claims_on` и остальные).
- Опыт начисляется и при выключенном флаге battle. А события, созданные при выключенном флаге, помечаются skipped и после включения уже не придут (`xp_events_deliver` в `supabase/migrations/20261207190000_cc_xp_invites_notify.sql`).
- Скидка лиги на eSIM есть только у тех, кому открыт флаг battle (`_esim_league_percent` в `supabase/migrations/20261224140000_cc_health_rest.sql`); от `league_discounts` она не зависит, отдельный выключатель — в `/admin/esim`.
- Новый флаг требует двух правок: ключ в `ROLLOUT_FLAGS` (`src/lib/siteFlags.ts`) и новая миграция, которая пересоздаёт `site_flags_key_check` со всеми прежними ключами. Пропущенный ключ сломает миграцию (пример — `supabase/migrations/20261207210000_cc_battle_feed.sql`).
- Нельзя писать в `xp_ledger` и `traveller_xp` напрямую: только `xp_award`, `xp_reverse` и `_xp_sync_user`. Иначе разойдутся сумма, лига, очки батла и бонус приглашения (`supabase/migrations/20261206100000_cc_xp_core.sql`).
- Любой расчёт опыта задним числом должен ставить source = 'backfill' или `tourricon.xp_backfill` = 'on', как делает `xp_backfill()`, иначе старый опыт попадёт в очки идущего сезона (`_battle_ledger_points` в `supabase/migrations/20261224140000_cc_health_rest.sql`).
- Ошибка в триггере опыта не отменяет смену статуса заявки: он пишет только raise warning. Потерянные отметки подбирает `xp_award_due` за последние 30 дней (`supabase/migrations/20261207130000_cc_xp_auto.sql`).
- Новый ключ в payload события опыта не дойдёт до колокольчика и Telegram, пока его не добавят в `_xp_event_data` (`supabase/migrations/20261207200000_cc_xp_audit_fixes.sql`). Тексты нужны в двух местах: `src/lib/xpSocial.ts` и `supabase/functions/_shared/xp-texts.ts`.
- Коды девяти областей повторены в базе (`battle_regions`), `src/lib/battleMap.ts`, `XP_CLAIM_REGIONS` в `src/lib/xpClaims.ts` и в карте для iPhone. Файл iPhone создаёт `scripts/ios-battle-map.mjs`, руками его не правят.
- Новое достижение — это не только строка в базе: нужны условие выдачи в SQL, код в `ACHIEVEMENT_CODES` (`src/lib/leagues.ts`), иконка и картинки превью (`scripts/og-achievements.mjs`). Без кода в списке страница берёт общую картинку _default.jpg.
- Карту областей нельзя рисовать без подписи OpenStreetMap: лицензия ODbL. Поэтому картинки «Поделиться» батла сделаны без карты (`docs/battle-map.md`, `src/lib/battleMap.ts`).
- Любой новый показ чужих данных обязан идти через `can_see` и `_section_visibility`. Таблица profiles открыта только владельцу (`supabase/migrations/20261106120000_cc_social.sql`).
- Соцсеть читается «мягко»: soft() в `src/lib/social.ts` превращает любую ошибку базы в null, и блок молча исчезает. Пропавший раздел «Друзья» — признак ошибки `social_badge_counts`, а не выключателя.
- Запрещённое сообщение не даёт ошибку, а отвечает {blocked}. Новый клиент чата, который этого не проверит, покажет отправку успешной (`sentOrBlocked` в `src/lib/chatSafety.ts`).
- Решение по жалобе и решение по сигналу снимают только свою приостановку. Прямая правка `muted_until` бесполезна: её пересчитывает `_chat_restriction_sync` (`supabase/migrations/20261128140000_cc_chat_moderation_fixes.sql`).
- Сообщения друзей и команды не дают push ни на iPhone, ни на Android: в очередь push пишут только заявки, чат заявки, свободное место, опыт, напоминание о завтрашней поездке (только в браузер) и пробное уведомление (`supabase/migrations/20261202110000_cc_web_push.sql`, `docs/android-app.md`).
- Новый вид сообщения в Telegram надо добавить и в проверку вида таблицы очереди, и в `p_kinds` функции telegram-notify, иначе строки останутся ждать (`supabase/functions/telegram-notify/chat.ts`).
- Поездка вместе не создаётся на групповой тур, где выключена «Другая дата»: ошибка `custom_date_off` приходит из триггера, а не из `create_group_trip` (`supabase/migrations/20261126100000_cc_tour_departures.sql`).
- Снимок скидки лиги в заявке не меняется: триггер возвращает старое значение даже при правке администратором (`bookings_league_discount_guard` в `supabase/migrations/20261207150000_cc_xp_rewards.sql`).
- Правила и порядок ответов теста повторены в приложении для iPhone. Изменили `src/lib/quiz.ts` — меняйте и `ios/Tourricon/Features/Quiz` (`docs/ios-quiz.md`).
- Этапы конкурсов и письма зависят от `pg_cron`. Без него конкурс не перейдёт в приём и голосование, а админ должен менять этапы сам (`drizzle/migrations/0007_cc_contests.sql`, `0008_cc_contests_admin_emails.sql`).
