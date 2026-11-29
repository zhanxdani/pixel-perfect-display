# Письма о заявках

Турист оставляет заявку, организатор отвечает — и обе стороны узнают об этом письмом, а не только бейджем в открытом кабинете. Письма уходят из очереди `booking_emails` через Edge Function `booking-emails` и Resend, как письма eSIM (`docs/extra.md`, «Письма»).

| Что            | Где                                                                                     |
| -------------- | --------------------------------------------------------------------------------------- |
| Миграция       | `drizzle/migrations/0026_cc_booking_emails.sql` (копия Lovable, применена)              |
| Очередь        | `booking_emails`, настройки `booking_email_settings` (читает только service role)       |
| Триггер        | `booking_emails_queue()` на `bookings` (after insert, after update of status)           |
| Функция        | `supabase/functions/booking-emails/` (`index.ts` — отправка, `templates.ts` — тексты)   |
| Запуск с сайта | `kickBookingEmails()` в `src/lib/booking.ts`; `booking_emails_ping()` в базе            |
| Тесты          | `supabase/tests/cc_booking_emails_test.sql` (26 проверок), `e2e/booking-emails.spec.ts` |

## Кому и когда

| Письмо                           | Кому         | Когда                                          | Что внутри                                                                                              |
| -------------------------------- | ------------ | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `booking_new`                    | организатору | новая заявка                                   | тур, дата, число человек, комментарий, имя и телефон туриста, его язык; ссылка на `/organizer/bookings` |
| `booking_accepted`               | туристу      | организатор подтвердил                         | телефон, WhatsApp и Telegram организатора; ссылка на «Мои поездки»                                      |
| `booking_rejected`               | туристу      | организатор отклонил                           | причина; ссылка на каталог                                                                              |
| `booking_cancelled_by_tourist`   | организатору | турист отменил (новую или подтверждённую)      | причина                                                                                                 |
| `booking_cancelled_by_organizer` | туристу      | организатор отменил подтверждённую             | причина; ссылка на каталог                                                                              |
| `booking_completed`              | туристу      | поездка отмечена состоявшейся (любой стороной) | приглашение оставить отзыв, ссылка на «Завершённые»                                                     |

- Отмена администратором (`admin_change_booking_status`) — письма обеим сторонам.
- **Язык.** Туристу — на языке заявки (`bookings.language`, то есть язык сайта в момент заявки), организатору — на его `profiles.preferred_language`. Кабинет организатора только русский, поэтому ссылка в его письме всегда `/organizer/bookings`; ссылки туристу — с префиксом языка.
- **Адрес.** Туристу — email из формы заявки, а если его нет, email аккаунта; организатору — email аккаунта. Адреса копируются в очередь при постановке: связи с `auth.users` в таблице нет (Lovable её не принимал).
- **Демо** (`is_demo` у заявки, тура или организатора) писем не шлёт.
- **Поездка вместе** (docs/social.md): в `booking_new` организатору — строка «Группа друзей: Айгерим, Айбек +1 без аккаунта». Это `group` в данных письма, его кладёт `booking_emails_queue()`: только имена участников, без их контактов. То же в сообщении Telegram.
- **Один раз.** `dedupe_key = <вид>:<id заявки>`, а у Resend — `Idempotency-Key` с тем же значением: повтор после сбоя не доставит дважды. Ошибка возвращает письмо в очередь; после 5 попыток оно `failed`, застрявшее в `sending` на 15 минут уходит на повтор.

## Запуск

Функцию запускает сайт сразу после действия, которое могло поставить письмо в очередь: `useCreateBooking`, `useChangeBookingStatus` и админское `useChangeBookingStatus` вызывают `kickBookingEmails()` — `supabase.functions.invoke("booking-emails")` с сессией вошедшего, не дожидаясь ответа. Функция спрашивает базу от его имени (`booking_emails_ping()`): запуск не чаще раза в 10 секунд, гостю — нет. На Supabase страница не ждёт: отправка идёт после ответа (`EdgeRuntime.waitUntil`). Один запуск — до 50 секунд, не больше `RESEND_RPS` писем в секунду (по умолчанию 2).

**Расписание — страховка** (миграция `20261129180000_cc_worker_schedule.sql`): задание pg_cron `booking-emails-kick` каждую минуту вызывает `booking_emails_kick()`. Если в очереди есть письмо `pending` или застрявшее в `sending` дольше 15 минут, она через pg_net делает `POST` на `booking_email_settings.function_url` с заголовком `x-cron-secret` = `booking_email_settings.cron_secret`; функция считает такой запуск доверенным и ставит `last_run_at`. Пустая очередь — запроса нет (`'idle'`); нет адреса или pg_net — `'not_configured'`. Письмо, поставленное ночью, когда на сайте никого нет, уходит в течение 1–2 минут. Запуски с сайта остались: они доставляют сразу. Как проверить задание — `docs/deploy.md`, «Функции Supabase», «Расписание».

Вызвать функцию руками или снаружи: `POST https://uetrlqujkjnmpfklrlwm.supabase.co/functions/v1/booking-emails` с `x-cron-secret` (или `Authorization: Bearer <service role key>`).

Без `RESEND_API_KEY` функция ничего не шлёт и отвечает `skipped: "no RESEND_API_KEY"`; очередь ждёт.

## Что сделать вручную

1. Миграция применена (копия Lovable — `drizzle/migrations/0026_cc_booking_emails.sql`). Новые таблицы `booking_emails` и `booking_email_settings` закрыты от клиента, в `src/integrations/supabase/types.ts` появится только `booking_emails_ping` (сайт вызывает функцию, не RPC, так что без обновления типов тоже работает).
2. Задеплоить функцию `booking-emails` в проект Supabase (`docs/deploy.md`; `verify_jwt = false` в `supabase/config.toml`: её вызывает страница с сессией и планировщик с секретом). Секреты те же, что у `contest-emails` и `esim-orders`: `RESEND_API_KEY`, `EMAIL_FROM` с подтверждённым доменом (Supabase → Edge Functions → Secrets, `docs/deploy.md`, «Переменные»).
3. Проверить: оставить заявку на тестовый тур, принять её в кабинете — организатор и турист получают по письму; `select kind, to_email, status, last_error from public.booking_emails order by created_at desc` показывает `sent`.

## Тесты

- `supabase/tests/cc_booking_emails_test.sql`: ни одна функция не делает HTTP и не трогает pg_cron, кроме `booking_emails_kick()`; нет связей с `auth.users`; каждому виду письма — свой получатель, язык и данные; отмена туристом, организатором и админом; демо ничего не шлёт; права; claim и mark с повторами и `failed` после пяти попыток; ping раз в 10 секунд, гостю отказ.
- `supabase/tests/cc_worker_schedule_test.sql`: когда `booking_emails_kick()` видит работу (`pending`, застрявшее `sending`) и когда нет, права только у service role.
- `e2e/booking-emails.spec.ts`: заявка и подтверждение через функцию с подменой Resend, второй запуск не шлёт ничего; ping с сайта.
