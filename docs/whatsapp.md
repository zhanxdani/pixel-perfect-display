# WhatsApp: вход по номеру телефона

Вход и регистрация по номеру WhatsApp рядом с Telegram, Google и email. Человек вводит номер, получает в WhatsApp шестизначный код (сообщение с кнопкой «Копировать код»), вводит его на сайте и входит. Новый номер — новый аккаунт; знакомый номер — тот же аккаунт. Из профиля номер можно привязать к уже существующему аккаунту и отвязать.

Код отправляет наша Edge Function напрямую через WhatsApp Cloud API (Meta), шаблоном категории «Authentication». Посредников (Twilio и т. п.) нет: оплата за сообщения идёт Meta, секреты только в Lovable Cloud.

**Сейчас на сайте заглушка.** Вход открыт только в сборке с `VITE_WHATSAPP_LOGIN=on` (`WHATSAPP_LOGIN_ENABLED` в `src/lib/whatsapp.ts`). Без этого кнопки «Войти через WhatsApp» и «Продолжить с WhatsApp» выглядят как обычно, с плашкой «Скоро». По нажатию они только говорят «Вход через WhatsApp — в разработке. Он появится в мобильном приложении Tourricon…», ничего не отправляя. В профиле вместо «Привязать WhatsApp» — «Привязка номера WhatsApp — в разработке». Включить — добавить `VITE_WHATSAPP_LOGIN=on` в `.env` (после шагов ниже и проверки на своём номере).

**Админка → WhatsApp** (`/admin/whatsapp`, только администратор) — эти же шаги настройки для владельца: ссылки на нужные страницы Meta, имена секретов и шаблона с кнопкой «Скопировать», отметки «Сделано» (только в этом браузере, `localStorage`). Там же живое состояние: отвечает ли функция и заданы ли секреты (`/health`, ничего не отправляет), включён ли вход на сайте.

| Что      | Где                                                                                                                     |
| -------- | ----------------------------------------------------------------------------------------------------------------------- |
| Миграция | `supabase/migrations/20261105230000_cc_whatsapp_login.sql`                                                              |
| SQL-тест | `supabase/tests/cc_whatsapp_test.sql` (31 проверка)                                                                     |
| Функция  | `supabase/functions/whatsapp-auth/index.ts` (`/start`, `/verify`, `/health`; `verify_jwt = false` в `config.toml`)      |
| Сайт     | `src/lib/whatsapp.ts`, `src/components/auth/WhatsAppSignIn.tsx` (кнопка и шаги), `LoginPage.tsx`, `RegisterPage.tsx`    |
| Профиль  | `src/components/account/WhatsAppSection.tsx` — в профиле туриста и организатора, под блоком Telegram                    |
| Админка  | `src/routes/admin.whatsapp.tsx`, `src/components/admin/WhatsAppSetup.tsx`; тексты `admin.whatsapp` в `src/i18n/ru.ts`   |
| Тексты   | `auth.whatsapp` в `src/i18n/ru.ts`, `en.ts`, `ky.ts`; политика конфиденциальности (`src/i18n/legal/privacy.*.ts`)       |
| E2E      | `e2e/whatsapp.spec.ts`, заглушка Cloud API в `e2e/support/transitpay-mock.mjs` (`/whatsapp-api/<версия>/<id>/messages`) |

## Как это устроено

1. «Войти через WhatsApp» на `/login` и `/register` раскрывает поле номера прямо на странице. Номер можно ввести как угодно: `+996 555 123 456`, `0555 123 456`, `555 123 456` (последние два — как киргизский номер), `00…`. Функция приводит его к виду `+996555123456`.
2. `POST /functions/v1/whatsapp-auth/start` `{ phone, mode: "login" | "link", intent: { mode, redirect, lang } }`. Функция делает id запроса и код (6 цифр, равновероятно, `crypto.getRandomValues`), зовёт `whatsapp_code_issue()` — она проверяет лимиты и записывает в `whatsapp_auth_codes` только **HMAC-SHA256** кода (`WHATSAPP_CODE_SECRET`, по умолчанию service role key) и HMAC IP-адреса. Сам код и номер в логи не попадают.
3. Сообщение: `POST https://graph.facebook.com/v21.0/<WHATSAPP_PHONE_NUMBER_ID>/messages`, шаблон `WHATSAPP_TEMPLATE` на языке сайта (`WHATSAPP_TEMPLATE_LANGS`, по умолчанию `ru:ru,en:en,ky:ru` — на кыргызском шаблон уходит по-русски), код в тексте и в кнопке «Копировать код». WhatsApp отказал (номера нет в WhatsApp, нет оплаты, шаблон не одобрен) — человек видит «Не удалось отправить код», в лог идёт только код ошибки Meta (`131026` и т. п.).
4. Сайт показывает «Код отправлен в WhatsApp на номер +996 555 ••• 456», поле кода из шести ячеек (`input-otp`, `autocomplete="one-time-code"`; шестая цифра — набранная, вставленная или подставленная из сообщения — отправляет код сама, «Войти» остаётся для кода, набранного после ошибки), «Новый код — через N с», «Изменить номер».
5. `POST /functions/v1/whatsapp-auth/verify` `{ id, code }` → `whatsapp_code_check()`: неверный код — «Осталось попыток: N»; после 5 неверных код сгорает; код живёт 10 минут и годится один раз.
6. Вход: аккаунт по `whatsapp_accounts.phone`; нового человека функция создаёт через Admin API с адресом `wa<цифры>@users.tourricon.app` (домен наш, писем на него нет, как `tg…@` у Telegram), `email_confirm: true`, `user_metadata: { provider: "whatsapp", initial_mode }` — профиль в выбранном режиме делает тот же триггер, что для Google и Telegram. Заблокированный профиль — отказ `blocked`. `whatsapp_sign_in()` записывает номер и заполняет `profiles.phone`, если он пуст. Затем `generate_link` типа `magiclink` → `token_hash` → сайт зовёт `supabase.auth.verifyOtp()` и ведёт дальше, как после Telegram: незаполненный профиль → «Расскажите о себе» (`/account/complete?next=…`), новый организатор → онбординг, иначе `next` или кабинет.
7. Профиль: «Привязать WhatsApp» — тот же поток с `mode: "link"` (сессия уходит с запросом; номер чужого аккаунта отклоняется ещё до отправки кода, `other_account`). «Отвязать» — `unlink_whatsapp()`. Отказ `whatsapp_only_login`, если это единственный способ входа: синтетический адрес и нет Telegram. То же правило теперь у Telegram: аккаунт `tg…@` может отвязать Telegram, если привязан WhatsApp, и наоборот (`unlink_telegram()`, `my_telegram_status()`).

### Таблицы и функции

- `whatsapp_accounts(user_id, phone unique, verified_at, last_login_at)` — номер один на аккаунт и один аккаунт на номер. Владелец читает свою строку; пишут только функции под service role.
- `whatsapp_auth_codes(id, phone, code_hash, mode, link_user_id, intent, ip_hash, attempts, sent, created_at, expires_at, used_at)` — RLS без политик, доступ только service role. Строки старше 2 дней удаляются при каждой выдаче кода.
- Только service role: `whatsapp_code_issue()`, `whatsapp_code_sent()`, `whatsapp_code_check()`, `whatsapp_sign_in()`, `whatsapp_user_by_phone()`. Для вошедшего: `my_whatsapp_status()` (`linked`, `phone`, `verified_at`, `whatsapp_only_login`), `unlink_whatsapp()`.

### Лимиты (защита от спама и от расходов)

Каждое сообщение платное, поэтому лимиты в базе, а не только в памяти функции:

| Правило                       | Значение                                                           |
| ----------------------------- | ------------------------------------------------------------------ |
| Новый код на тот же номер     | не чаще раза в 60 секунд (`too_soon`, `retry_in`)                  |
| Кодов на один номер           | 5 в час, 10 в сутки (`limit`)                                      |
| Кодов с одного IP             | 10 в час (`limit`)                                                 |
| Кодов на весь сайт            | 500 в сутки (`daily_limit`: «войдите через Telegram или по email») |
| Попыток ввода на один код     | 5, затем код сгорает                                               |
| Срок кода                     | 10 минут, один раз                                                 |
| В памяти функции (на один IP) | `/start` 10 в минуту, `/verify` 30 в минуту                        |

Выдача кода берёт advisory lock на номер: два одновременных запроса не обойдут минуту. Сравнение кода — по HMAC в базе, никаких кодов в открытом виде. 500 в сутки — потолок расходов; поднять — одна цифра в `whatsapp_code_issue()` новой миграцией.

## Что сделать вручную

1. **Meta Business.** На `business.facebook.com` — бизнес-аккаунт Tourricon. Чтобы писать больше чем небольшому числу людей в сутки, Meta попросит подтвердить компанию (Business Verification: документы ОсОО/ИП).
2. **Приложение и номер.** На `developers.facebook.com` → My Apps → Create App → тип **Business** → добавить продукт **WhatsApp**. В **WhatsApp → API Setup** сначала есть тестовый номер Meta: с него можно слать только на 5 номеров, которые вы сами подтвердите, — удобно для первой проверки. Для настоящей работы добавить свой номер (**Add phone number**): номер, который **не** зарегистрирован в обычном приложении WhatsApp или WhatsApp Business, отображаемое имя «Tourricon» (Meta проверяет имя). На той же странице — **Phone number ID** (это не сам номер, а число вида `1098…`): он нужен для секрета.
3. **Оплата.** В WhatsApp Manager → **Payment settings** привязать карту. Сообщения категории Authentication платные, цена за сообщение зависит от страны получателя — смотрите актуальную таблицу Meta: `https://developers.facebook.com/docs/whatsapp/pricing`.
4. **Шаблон.** WhatsApp Manager → **Message templates** → **Create template** → категория **Authentication** → **One-time passcode** → доставка кода **Copy code**. Имя: `tourricon_code` (другое имя — поменять секрет `WHATSAPP_TEMPLATE`). Языки: **Russian** (`ru`) и **English** (`en`). Можно включить «Add security recommendation» («Никому не сообщайте этот код») и «Add expiration time» — 10 минут. Текст у таких шаблонов задаёт сама Meta (код и, по желанию, предупреждения), поэтому проверка обычно быстрая. Если язык добавлен под другим кодом (например `en_US`) или появился кыргызский, укажите соответствие в `WHATSAPP_TEMPLATE_LANGS`, например `ru:ru,en:en_US,ky:ru`.
5. **Постоянный токен.** Business Settings → **Users → System users** → Add (роль Admin) → **Assign assets**: приложение и WhatsApp-аккаунт с полным доступом → **Generate new token**: приложение, срок **Never**, разрешения `whatsapp_business_messaging` и `whatsapp_business_management`. Временный токен со страницы API Setup живёт 24 часа — для сайта не годится.
6. **Секреты Lovable Cloud** (вводите сами, в код и в чат они не попадают):
   - `WHATSAPP_TOKEN` — токен из шага 5;
   - `WHATSAPP_PHONE_NUMBER_ID` — Phone number ID из шага 2;
   - `WHATSAPP_TEMPLATE` — `tourricon_code`;
   - по желанию: `WHATSAPP_TEMPLATE_LANGS` (см. шаг 4), `WHATSAPP_CODE_SECRET` (случайная строка 32+ символа — ключ HMAC кодов; без него используется service role key), `WHATSAPP_API_VERSION` (по умолчанию `v21.0`).
7. **Миграция** `20261105230000_cc_whatsapp_login.sql` и **функция** `whatsapp-auth` (деплой вместе с остальными; `verify_jwt = false`).
8. **Проверка без отправки:** «Проверить» на `/admin/whatsapp` или `GET https://<проект>.supabase.co/functions/v1/whatsapp-auth/health` → `{"ok":true,"configured":true}`. Функция задеплоена 5 ноября 2026; до секретов ответ `configured: false`.
9. **Проверка с отправкой** (одно платное сообщение; кнопку сначала включить — `VITE_WHATSAPP_LOGIN=on`): на `/login` → «Войти через WhatsApp» → свой номер → код в WhatsApp → вход → «Расскажите о себе». В профиле блок «WhatsApp» показывает номер. Очередь кодов: `select phone, mode, sent, attempts, created_at, used_at from public.whatsapp_auth_codes order by created_at desc limit 20;`.

## Ограничения и решения

- **Провайдер.** Напрямую Meta Cloud API: дешевле посредников и без лишнего договора. Вся работа с API — одна функция `sendCode()`; перейти на Twilio Verify или другой сервис — заменить её и секреты, база и сайт не меняются.
- **SMS-запасного канала нет.** Нет WhatsApp на номере — «Не удалось отправить код»; остаются Telegram, Google и email.
- **Номер не проверяется повторно** при каждом входе по почте: он подтверждён один раз кодом. Смена номера — отвязать и привязать новый.
- **Кыргызский шаблон** по умолчанию уходит по-русски (`ky:ru`), пока в WhatsApp нет одобренного шаблона на кыргызском.
- Аккаунту `wa…@users.tourricon.app` письма не идут (`booking_email_of()` возвращает `null` для служебного домена), уведомления о заявках — по email из формы или через Telegram-бота.

## Тесты

- `supabase/tests/cc_whatsapp_test.sql`: лимиты выдачи (минута, час, сутки, IP, весь сайт), состояния проверки (неверный, сгоревший, просроченный, неотправленный, использованный), вход и привязка (чужой номер, телефон в профиле только если пуст), статус и отвязка (единственный вход, вместе с Telegram), права ролей.
- `e2e/whatsapp.spec.ts` (заглушка Cloud API хранит каждое сообщение с кодом): новый номер → код в WhatsApp, кнопка с тем же кодом → неверный код считается → вход → «Расскажите о себе», в базе синтетический адрес и телефон; тот же номер → тот же аккаунт; недоставляемый номер → «Не удалось отправить код»; в профиле чужой номер отклонён, свой привязан и отвязан.
- В e2e вход по умолчанию включён (`run.sh`: `E2E_WHATSAPP_LOGIN=on`), чтобы проверялся весь поток. `E2E_WHATSAPP_LOGIN=off ./run.sh whatsapp.spec.ts` запускает сайт как сейчас в продакшне: тест заглушки (кнопки входа и регистрации, профиль, ни одного сообщения). Тест страницы `/admin/whatsapp` (шаги, состояние, отметки после перезагрузки) идёт в обоих режимах.
- Функция прогоняется в Node (стенд e2e исполняет её без Deno), без `npm:`-зависимостей.
