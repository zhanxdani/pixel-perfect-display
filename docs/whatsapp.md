# WhatsApp: вход сообщением и по коду

Вход и регистрация через WhatsApp рядом с Telegram, Google и email. Два способа:

- **Сообщением (по умолчанию, бесплатно).** Человек нажимает «Войти через WhatsApp» → «Открыть WhatsApp»: открывается чат с номером Tourricon, в поле уже стоит «Вход на Tourricon: TR-7KQ4-M2XD». На компьютере вместо кнопки — QR-код для камеры телефона. Человек нажимает «Отправить», Meta присылает сообщение на наш webhook, сайт через 1–2 секунды входит. Мы ничего не отвечаем, поэтому вход ничего не стоит: Meta берёт деньги только за сообщения от бизнеса, входящие бесплатны.
- **По коду (запасной, платно).** За ссылкой «Не получается? Получить код по номеру»: человек вводит номер, получает в WhatsApp шестизначный код шаблоном категории Authentication и вводит его на сайте.

Новый номер (или WhatsApp-идентификатор) — новый аккаунт; знакомый — тот же аккаунт. Из профиля WhatsApp можно привязать к уже существующему аккаунту (тем же сообщением) и отвязать.

**Кнопка под флагом сборки.** Вход открыт только в сборке с `VITE_WHATSAPP_LOGIN=on` (`WHATSAPP_LOGIN_ENABLED` в `src/lib/whatsapp.ts`). Без этого кнопки «Войти через WhatsApp» и «Продолжить с WhatsApp» выглядят как обычно, с плашкой «Скоро». По нажатию они только говорят «Вход через WhatsApp — в разработке. Он появится в мобильном приложении Tourricon…», ничего не отправляя. В профиле вместо «Привязать WhatsApp» — «Привязка номера WhatsApp — в разработке». Включить — добавить `VITE_WHATSAPP_LOGIN=on` в `.env` (после шагов ниже и проверки на своём номере).

**Админка → WhatsApp** (`/admin/whatsapp`, только администратор) — эти же шаги настройки для владельца, девять: сначала бесплатный вход сообщением (бизнес-аккаунт, приложение, номер, три секрета, миграция и функции, webhook, режим Live, проверка), последним и необязательным — платные коды. Ссылки на нужные страницы Meta, имена секретов, адрес webhook и ссылка на политику с кнопкой «Скопировать», отметки «Сделано» (только в этом браузере, `localStorage`). Там же живое состояние (`/health`, ничего не отправляет): отвечает ли функция и не старая ли она, заданы ли секреты входа сообщением и входа по коду, включён ли вход на сайте.

| Что       | Где                                                                                                                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Миграции  | `supabase/migrations/20261105230000_cc_whatsapp_login.sql` (код), `20261106090000_cc_whatsapp_message_login.sql` (сообщение, BSUID)                                     |
| SQL-тесты | `supabase/tests/cc_whatsapp_test.sql` (31 проверка), `cc_whatsapp_message_test.sql` (75 проверок)                                                                       |
| Функция   | `supabase/functions/whatsapp-auth/`: `index.ts` (`/start`, `/verify`, `/health`, маршруты), `message.ts` (`/msg-start`, `/msg-poll`, `/webhook`), `common.ts` (общее)   |
| Сайт      | `src/lib/whatsapp.ts`, `src/components/auth/WhatsAppSignIn.tsx` (кнопка и шаги), `src/components/QrCode.tsx` (QR, грузится лениво), `LoginPage.tsx`, `RegisterPage.tsx` |
| Профиль   | `src/components/account/WhatsAppSection.tsx` — в профиле туриста и организатора, под блоком Telegram                                                                    |
| Тексты    | `auth.whatsapp` в `src/i18n/ru.ts`, `en.ts`, `ky.ts`; политика конфиденциальности (`src/i18n/legal/privacy.*.ts`); тексты сообщения — в `message.ts`                    |
| Telegram  | «Новый вход через WhatsApp» — вид `whatsapp_login` в `supabase/functions/telegram-notify/templates.ts`                                                                  |
| Админка   | `src/routes/admin.whatsapp.tsx`, `src/components/admin/WhatsAppSetup.tsx`; тексты `admin.whatsapp` в `src/i18n/ru.ts`                                                   |
| E2E       | `e2e/whatsapp-message.spec.ts`, `e2e/whatsapp.spec.ts`; заглушка Cloud API в `e2e/support/transitpay-mock.mjs` (`/whatsapp-api/<версия>/<id>/messages`)                 |

![Шаг с сообщением на телефоне](images/whatsapp-message-mobile.png)

## Вход сообщением

```
Браузер                       whatsapp-auth                    База                        Meta / WhatsApp
  │  POST /msg-start {mode}      │                                │                              │
  │ ───────────────────────────▶ │  whatsapp_request_issue()      │                              │
  │                              │ ─────────────────────────────▶ │  (HMAC кода, HMAC секрета)    │
  │ ◀─── { code, wa_link, … }    │                                │                              │
  │  «Открыть WhatsApp» / QR  ───────────────────────────────────────────────────────────────▶   │  человек жмёт «Отправить»
  │  POST /msg-poll каждые 2 с   │                                │                              │
  │ ───────────────────────────▶ │  whatsapp_request_poll()       │                              │
  │ ◀─── { status: pending }     │                                │     POST /webhook (подпись)   │
  │                              │ ◀──────────────────────────────────────────────────────────── │
  │                              │  whatsapp_request_confirm()    │                              │
  │                              │ ─────────────────────────────▶ │  отправитель, аккаунт, решение│
  │                              │  «прочитано» (статус, бесплатно) ───────────────────────────▶ │
  │  POST /msg-poll              │                                │                              │
  │ ───────────────────────────▶ │  whatsapp_request_poll() → confirmed, строка → consumed        │
  │                              │  аккаунт (если нового нет), whatsapp_sign_in_identity(),       │
  │                              │  generate_link → token_hash    │                              │
  │ ◀─── { token_hash, role, … } │                                │                              │
  │  supabase.auth.verifyOtp()   │                                │                              │
```

1. `POST /functions/v1/whatsapp-auth/msg-start` `{ mode: "login" | "link", intent: { mode, redirect, lang } }` (для `link` — с сессией). Функция делает id запроса, код `TR-XXXX-XXXX` (8 символов алфавита Crockford base32 без I, L, O, U; `crypto.getRandomValues`, без смещения) и 32-байтовый секрет опроса. В базу (`whatsapp_request_issue()`) уходят только **HMAC-SHA256** кода и секрета (`WHATSAPP_CODE_SECRET`, по умолчанию service role key) и HMAC IP. Ответ: `{ id, code, poll_secret, expires_in: 600, wa_link, text, code_login }`. `wa_link` = `https://wa.me/<WHATSAPP_BUSINESS_NUMBER>?text=<текст>`; текст на языке сайта: «Вход на Tourricon: TR-7KQ4-M2XD» и строкой ниже «Не отправляйте это сообщение, если вас об этом попросили» (для привязки — «Подключение WhatsApp к Tourricon: …»).
2. Сайт. Телефон или планшет (грубый указатель или узкий экран): большая зелёная кнопка «Открыть WhatsApp» (`location.href`, приложение перехватывает), ниже код крупным моноширинным шрифтом с кнопкой «Скопировать сообщение» и «Отправьте сообщение с этим кодом — и вернитесь сюда». Компьютер: QR-код ссылки (`uqr`, SVG, грузится только для этого вида), «Отсканируйте камерой телефона и отправьте сообщение», ссылка «Открыть WhatsApp Web» в новой вкладке. Запрос лежит в `sessionStorage` (`tourricon:wa-message`): возврат из приложения или перезагрузка продолжают тот же запрос, кнопка на `/login` раскрывается сама.
3. Опрос: `POST /msg-poll { id, poll_secret }` каждые 2 с, пока вкладка видна; сразу при `visibilitychange` и `focus`. Через 10 минут — «Код устарел» и «Получить новый».
4. Meta присылает сообщение на `POST /whatsapp-auth/webhook`. Функция читает сырое тело, проверяет `X-Hub-Signature-256` (HMAC-SHA256 тела с `WHATSAPP_APP_SECRET`, сравнение за постоянное время; не сошлось — `401`, ничего не делает), и на каждое текстовое сообщение ищет код регулярным выражением в любом месте текста (регистр не важен; перед хешированием O→0, I/L→1, дефисы и пробелы убираются) и зовёт `whatsapp_request_confirm(код, номер, BSUID)`. Подписанному запросу всегда `200`, даже если ничего не подошло: иначе Meta повторяет доставку и может отключить webhook. Повторы безопасны: решённая строка не меняется. События `statuses` (квитанции платного потока), не-текстовые сообщения и сообщения без кода молча пропускаются. Единственный исходящий вызов — «прочитано» (`{"messaging_product":"whatsapp","status":"read","message_id":…}`): это статус, не сообщение, за него не платят; без `WHATSAPP_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` пропускается. Текст сообщения не хранится и не логируется, как и номера, BSUID и коды.
5. Решение в базе (`whatsapp_request_confirm()`): запрос должен быть `pending` и не просрочен; отправитель записывается в строку; аккаунт ищется по номеру, затем по BSUID. Вход: аккаунта нет — строка `confirmed` без `user_id` (аккаунт сделает функция при опросе); аккаунт заблокирован — `refused: blocked`; администратор или модератор — `refused: privileged_account` (подробнее ниже); иначе `confirmed` с `user_id`, и если у аккаунта есть чат с Telegram-ботом — в очередь `telegram_notifications` ставится «Новый вход в Tourricon через WhatsApp» (вид `whatsapp_login`, бесплатно, функция тут же пинает `telegram-notify`). Привязка: номер или BSUID чужого аккаунта — `refused: other_account`; иначе `whatsapp_sign_in_identity(link_user_id, …)` сразу, строка `consumed`.
6. Опрос (`whatsapp_request_poll()`): `pending`; просрочен — `expired`; `refused` + причина; привязка готова — `linked`; `confirmed` для входа — строка под блокировкой переводится в `consumed` и возвращает `user_id`, отправителя и `intent`: токен выдаётся ровно один раз, второй опрос получает `not_found`. Дальше функция делает то же, что при входе по коду: аккаунт (если `user_id` пуст), проверка блокировки, `whatsapp_sign_in_identity()`, `generate_link` типа `magiclink` → `token_hash` → сайт зовёт `supabase.auth.verifyOtp()` и ведёт дальше: незаполненный профиль → «Расскажите о себе», новый организатор → онбординг, иначе `next` или кабинет.

Создание аккаунта оставлено функции **при опросе**, а не в webhook: webhook делает ровно один вызов в базу, поэтому повтор доставки от Meta и падение функции посередине ничего не портят, а автомат состояний целиком в SQL.

### Почему мы не отвечаем

Первый план был «человек пишет нам, мы бесплатно отвечаем кодом в течение 24 часов». С 1 октября 2026 это не бесплатно: Meta берёт плату за каждое сообщение от бизнеса, включая свободные ответы в 24-часовом окне («service messages»), по той же цене, что и за шаблоны: <https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages> («Effective October 1, 2026 - Meta will charge on a per-message basis for all service messages»; «Meta charges for messages from businesses to WhatsApp users only»). Бесплатным остаётся только одно: человек пишет, мы молча впускаем. Поэтому ни ответа, ни шаблона, ни «ваш код …», ни индикатора набора — даже при ошибке. Только синие галочки «прочитано».

### WhatsApp-никнеймы (BSUID)

В 2026 году Meta вводит юзернеймы. Человек с ником, который не писал нашему номеру последние 30 дней, может прийти без номера — только с business-scoped user ID вида `US.13491208655302741918` (<https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids/>). Могут прийти и оба. Функция разбирает входящее бережно: номер — из `from` / `contacts[].wa_id`, только если это 8–15 цифр; BSUID — из `user_id` / `from_user_id` / `contacts[].user_id` (или из `from`, если он похож на `XX.цифры`). Аккаунт ищется по номеру, затем по BSUID; когда известны оба, записываются оба (у старых аккаунтов BSUID дописывается). Новичок только с BSUID получает аккаунт без номера: служебный адрес `wa-us-13491208655302741918@users.tourricon.app`, `profiles.phone` не заполняется, в профиле — «WhatsApp подключён (номер скрыт настройками WhatsApp)». В Кыргызстане таких пока будет мало.

### «Отправьте мне вот это сообщение»

У такого входа есть известная уязвимость: мошенник открывает сайт у себя, получает код и уговаривает жертву отправить сообщение с ним. Если жертва отправит — мошенник войдёт в её аккаунт. Спросить в WhatsApp «это вы?» бесплатно нельзя (любой наш ответ платный), поэтому защита такая:

- в самом тексте сообщения — «Не отправляйте это сообщение, если вас об этом попросили»;
- код живёт 10 минут и срабатывает один раз; запрос привязан к браузеру секретом опроса, который никуда не передаётся;
- **администраторы и модераторы так войти не могут** (`privileged_account`): им остаются email, Google, Telegram и вход по коду;
- если у аккаунта подключён Telegram-бот, туда приходит бесплатное «Новый вход в Tourricon через WhatsApp. Если это были не вы — отвяжите WhatsApp в профиле и напишите нам» с кнопкой «Открыть профиль»;
- привязка из профиля требует сессии, а номер чужого аккаунта отклоняется.

### Таблицы и функции

- `whatsapp_accounts(user_id, phone, bsuid, verified_at, last_login_at)` — WhatsApp-идентичность аккаунта: номер и/или BSUID (`phone is not null or bsuid is not null`), оба уникальны. Владелец читает свою строку; пишут только функции под service role.
- `whatsapp_login_requests(id, code_hash unique, poll_hash, mode, link_user_id, intent, ip_hash, status, refuse_reason, phone, bsuid, user_id, created_at, expires_at, confirmed_at, consumed_at)` — RLS без политик, только service role. `status`: `pending` → `confirmed` → `consumed`, или `refused` (`blocked`, `privileged_account`, `other_account`). Строки старше 2 дней удаляются при каждой выдаче.
- `whatsapp_auth_codes(…)` — коды платного потока, как раньше.
- Только service role: `whatsapp_request_issue()`, `whatsapp_request_confirm()`, `whatsapp_request_poll()`, `whatsapp_sign_in_identity(user_id, phone, bsuid)` (пишет известные части, недостающие сохраняет; `profiles.phone` заполняет, если пуст и номер известен), `whatsapp_user_by_bsuid()`; из платного потока — `whatsapp_code_issue()`, `whatsapp_code_sent()`, `whatsapp_code_check()`, `whatsapp_sign_in()` (как было), `whatsapp_user_by_phone()`.
- Для вошедшего: `my_whatsapp_status()` (`linked`, `phone`, `bsuid_only`, `verified_at`, `whatsapp_only_login`), `unlink_whatsapp()`.
- `telegram_notifications`: вид `whatsapp_login`; `telegram_notifications_claim(p_limit, p_tour_edits, p_whatsapp_login)` — старая версия `telegram-notify` не получит вид, который не умеет показать.

### Лимиты

Вход сообщением ничего не стоит в WhatsApp, его лимиты — только от злоупотреблений. Платный поток ограничен расходами. Все лимиты в базе, не только в памяти функции.

| Правило                                 | Сообщением                                          | По коду                                                            |
| --------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------ |
| Запросов с одного IP                    | 20 в час (`limit`)                                  | 10 в час (`limit`)                                                 |
| На один номер                           | —                                                   | не чаще раза в 60 с (`too_soon`), 5 в час, 10 в сутки (`limit`)    |
| Привязок одним аккаунтом                | 10 в час (`limit`)                                  | —                                                                  |
| На весь сайт                            | 5000 в сутки (`daily_limit`)                        | 500 в сутки (`daily_limit`: «войдите через Telegram или по email») |
| Срок кода                               | 10 минут, один раз                                  | 10 минут, один раз, 5 попыток ввода                                |
| В памяти функции (на один IP, в минуту) | `/msg-start` 20, `/msg-poll` 120 (опрос каждые 2 с) | `/start` 10, `/verify` 30                                          |

### Ошибки на сайте

`privileged_account` — «Для этого аккаунта вход через сообщение недоступен — войдите по email, Google или Telegram»; `blocked`; `other_account` (привязка); `limit` / `daily_limit`; `expired` — «Код устарел» с кнопкой «Получить новый»; `not_configured` — если настроен вход по коду, сайт сразу открывает шаг с номером, иначе «Вход через WhatsApp пока не настроен».

## Вход по коду (запасной)

1. «Не получается? Получить код по номеру» раскрывает поле номера. Номер можно ввести как угодно: `+996 555 123 456`, `0555 123 456`, `555 123 456` (последние два — как киргизский номер), `00…`. Функция приводит его к виду `+996555123456`.
2. `POST /functions/v1/whatsapp-auth/start` `{ phone, mode: "login" | "link", intent }`. Функция делает id запроса и код (6 цифр, равновероятно), зовёт `whatsapp_code_issue()` — она проверяет лимиты и записывает в `whatsapp_auth_codes` только HMAC кода и HMAC IP.
3. Сообщение: `POST https://graph.facebook.com/v21.0/<WHATSAPP_PHONE_NUMBER_ID>/messages`, шаблон `WHATSAPP_TEMPLATE` на языке сайта (`WHATSAPP_TEMPLATE_LANGS`, по умолчанию `ru:ru,en:en,ky:ru`), код в тексте и в кнопке «Копировать код». WhatsApp отказал — «Не удалось отправить код», в лог идёт только код ошибки Meta.
4. Сайт показывает «Код отправлен в WhatsApp на номер +996 555 ••• 456», поле кода из шести ячеек (`input-otp`, `autocomplete="one-time-code"`; шестая цифра отправляет код сама, отклонённый код очищается), «Новый код — через N с», «Изменить номер», «← Войти сообщением».
5. `POST /functions/v1/whatsapp-auth/verify` `{ id, code }` → `whatsapp_code_check()`: неверный код — «Осталось попыток: N»; после 5 неверных код сгорает.
6. Вход — общий с входом сообщением (`makeSession()` в `common.ts`): аккаунт по номеру, новый — через Admin API с адресом `wa<цифры>@users.tourricon.app`, `email_confirm: true`, `user_metadata: { provider: "whatsapp", initial_mode }`; заблокированный профиль — `blocked`; `whatsapp_sign_in_identity()` (на базе без новой миграции — `whatsapp_sign_in()`); `generate_link` → `token_hash`.
7. Профиль: «Привязать WhatsApp» — тот же поток с `mode: "link"`. «Отвязать» — `unlink_whatsapp()`; отказ `whatsapp_only_login`, если это единственный способ входа (служебный адрес и нет Telegram). То же правило у Telegram: аккаунт `tg…@` может отвязать Telegram, если привязан WhatsApp, и наоборот.

Аккаунту `wa…@users.tourricon.app` письма не идут (`booking_email_of()` возвращает `null` для служебного домена), уведомления о заявках — по email из формы или через Telegram-бота.

## Что сделать вручную

### Приложение и номер (общее для обоих способов)

1. **Meta Business.** На `business.facebook.com` — бизнес-аккаунт Tourricon. Чтобы писать больше чем небольшому числу людей в сутки (платный поток), Meta попросит подтвердить компанию (Business Verification).
2. **Приложение и номер.** На `developers.facebook.com` → My Apps → Create App → тип **Business** → добавить продукт **WhatsApp**. В **WhatsApp → API Setup** есть тестовый номер Meta; для настоящей работы добавить свой номер (**Add phone number**): номер, который **не** зарегистрирован в обычном приложении WhatsApp или WhatsApp Business, отображаемое имя «Tourricon». На той же странице — **Phone number ID** (число вида `1098…`). **Номер Cloud API нельзя одновременно использовать в обычном приложении WhatsApp:** поэтому не подключайте к нему +996 222 900 800: этот номер стоит на сайте в «Контактах» со ссылкой «Пишите нам в WhatsApp», и с ним работают из обычного WhatsApp.
3. **Постоянный токен** (нужен для «прочитано» и для кодов): Business Settings → **Users → System users** → Add (роль Admin) → **Assign assets**: приложение и WhatsApp-аккаунт → **Generate new token**: срок **Never**, разрешения `whatsapp_business_messaging` и `whatsapp_business_management`. Временный токен со страницы API Setup живёт 24 часа.

### Вход сообщением

1. **App secret.** `developers.facebook.com` → приложение → App settings → Basic → App secret → Show. Это секрет `WHATSAPP_APP_SECRET`.
2. **Verify token.** Случайная строка от 32 символов. Это секрет `WHATSAPP_VERIFY_TOKEN`.
3. **Номер для ссылки.** Номер Cloud API только цифрами, например `996505900800`. Это секрет `WHATSAPP_BUSINESS_NUMBER`.
4. **Секреты** (Supabase → Edge Functions → Secrets, `docs/deploy.md`, «Переменные»): добавить три секрета выше (и, если есть, `WHATSAPP_TOKEN` с `WHATSAPP_PHONE_NUMBER_ID` для «прочитано»); задеплоить функцию `whatsapp-auth` и `telegram-notify` в проект Supabase (`docs/deploy.md`); применить миграцию `20261106090000_cc_whatsapp_message_login.sql` к проекту Supabase (`docs/deploy.md`, «База»).
5. **Webhook.** Приложение → WhatsApp → Configuration → Webhook → Edit:
   - Callback URL: `https://<проект>.supabase.co/functions/v1/whatsapp-auth/webhook`;
   - Verify token: строка из шага 2 → **Verify and save**;
   - в Webhook fields нажать **Subscribe** у поля `messages`.
6. **Подписать приложение на WhatsApp-аккаунт**, если сообщения не приходят: `POST https://graph.facebook.com/v21.0/<WABA_ID>/subscribed_apps` с системным токеном (Graph API Explorer или curl). WABA ID — в WhatsApp Manager.
7. **Режим Live.** В режиме Development Meta не присылает webhook о настоящих сообщениях. Переключить приложение в Live (вверху панели); для этого нужна ссылка на политику конфиденциальности: `https://tourricon.com/privacy`.
8. **Проверка.** `GET https://<проект>.supabase.co/functions/v1/whatsapp-auth/health` → `{"ok":true,"configured":…,"message_login":true,"code_login":…}`. Затем на `/login` со своего телефона: «Войти через WhatsApp» → «Открыть WhatsApp» → «Отправить» → у сообщения появляются синие галочки, ответа нет → сайт входит → в базе строка `consumed`: `select mode, status, refuse_reason, created_at, confirmed_at, consumed_at from public.whatsapp_login_requests order by created_at desc limit 20;`.

### Вход по коду

1. **Оплата.** WhatsApp Manager → **Payment settings** → карта. Сообщения категории Authentication платные, цена зависит от страны получателя: `https://developers.facebook.com/docs/whatsapp/pricing`.
2. **Шаблон.** WhatsApp Manager → **Message templates** → **Create template** → категория **Authentication** → **One-time passcode** → **Copy code**. Имя `tourricon_code`, языки Russian (`ru`) и English (`en`); можно включить «Add security recommendation» и «Add expiration time» — 10 минут. Другой код языка — указать в `WHATSAPP_TEMPLATE_LANGS`, например `ru:ru,en:en_US,ky:ru`.
3. **Секреты** (Supabase → Edge Functions → Secrets, `docs/deploy.md`, «Переменные»): `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE` (`tourricon_code`); по желанию `WHATSAPP_TEMPLATE_LANGS`, `WHATSAPP_CODE_SECRET` (случайная строка 32+ символа — ключ HMAC кодов; без него service role key), `WHATSAPP_API_VERSION` (по умолчанию `v21.0`).
4. **Проверка** (одно платное сообщение): `/login` → «Войти через WhatsApp» → «Не получается? Получить код по номеру» → свой номер → код в WhatsApp → вход.

Без секретов кода ссылки «Получить код по номеру» на сайте нет; без секретов сообщения сайт сразу показывает шаг с номером; без тех и других — «Вход через WhatsApp пока не настроен».

## Ограничения и решения

- **Провайдер.** Напрямую Meta Cloud API, без посредников. Вся работа с API — `sendCode()` и `markRead()`.
- **SMS-запасного канала нет.** Нет WhatsApp — остаются Telegram, Google и email.
- **Номер не проверяется повторно** при каждом входе по почте. Смена номера — отвязать и привязать новый.
- **Кыргызский шаблон** кода по умолчанию уходит по-русски (`ky:ru`); текст сообщения для входа сообщением есть на всех трёх языках.
- **Тот же тап — та же вкладка.** На телефоне «Открыть WhatsApp» идёт через `location.href`: приложение перехватывает ссылку, страница остаётся и продолжает опрос; если браузер всё же ушёл на `wa.me`, возврат назад продолжает тот же запрос из `sessionStorage`.

## Тесты

- `supabase/tests/cc_whatsapp_message_test.sql`: лимиты выдачи (IP, аккаунт привязки, сайт, удаление старых); неизвестный, просроченный и использованный код, повтор без изменений; вход по номеру, по BSUID, по обоим (BSUID дописывается), новичок без аккаунта; `blocked` и `privileged_account`; привязка чужого номера или BSUID, своя привязка; состояния опроса, один токен на запрос; `bsuid_only` в статусе и отвязка; уведомление в Telegram только при чате и только для умеющего `claim`; права ролей.
- `supabase/tests/cc_whatsapp_test.sql` — платный поток, как раньше.
- `e2e/whatsapp-message.spec.ts` (подписанный поддельный webhook к локальной функции): рукопожатие и `/health`; телефон 390 px — новый номер → «Открыть WhatsApp» → аккаунт и «Расскажите о себе», тот же номер с отредактированным текстом → тот же аккаунт и уведомление в Telegram, новичок только с BSUID, номер + BSUID; неверная подпись → `401`; компьютер — QR, WhatsApp Web, копирование, просроченный код и новый; администратор отклонён; ссылка на вход по коду и обратно; привязка в профиле с отказом чужого номера; заглушка Cloud API не получила ни одного исходящего сообщения, кроме «прочитано».
- `e2e/whatsapp.spec.ts` — платный поток.
- В e2e вход по умолчанию включён (`run.sh`: `E2E_WHATSAPP_LOGIN=on`), чтобы проверялся весь поток. `E2E_WHATSAPP_LOGIN=off ./run.sh whatsapp.spec.ts` запускает сайт как сейчас в продакшне: тест заглушки (кнопки входа и регистрации, профиль, ни одного сообщения). Тест страницы `/admin/whatsapp` (шаги, состояние, отметки после перезагрузки) идёт в обоих режимах.
- Функция прогоняется в Node (стенд e2e исполняет её без Deno), без `npm:`-зависимостей.
