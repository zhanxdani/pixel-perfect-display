import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { open, runNotify, signIn, signOut, sql } from "./support/helpers";

// Alerts to the administrators in Telegram (docs/errors.md, «Оповещения
// админам»): a stuck queue makes ops_check() queue «ops_alert» for the
// administrator — not for a moderator; telegram-notify renders it with the
// queue, the count and the button to the admin; the queue moves —
// «Восстановлено». The same for files that Storage does not remove. The administrator turns the alerts off in the profile;
// a traveller has no such switch.

const ADMIN = { id: "e0000000-0000-0000-0000-000000000001", email: "admin@e2e.kg", chat: 700_301 };
const AIGUL = { id: "e0000000-0000-0000-0000-000000000003", email: "aigul@e2e.kg", chat: 700_303 };
const MOD = { id: "e9c30000-0000-0000-0000-000000000001", email: "ops-mod@e2e.kg", chat: 700_302 };
const STUCK = "ops-alerts-stuck";
const FILE = "ops-alerts/document.pdf";
const PUSH = "ops-alerts-push";
const ASKED = "e9c30000-0000-0000-0000-000000000002";

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
const sentTo = async (chat: number) =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === chat,
  );
const buttonOf = (c: Call) => {
  const b = c.reply_markup?.inline_keyboard?.flat()[0];
  return { text: b?.text, url: b?.web_app?.url ?? b?.url };
};
// As pg_cron runs it every 5 minutes.
const opsCheck = () => sql("select public.ops_check()::text");

let esimLastRun = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  esimLastRun = sql("select coalesce(last_run_at::text, '') from public.esim_settings where id");
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
    values ('${MOD.id}', '${MOD.email}', 'password123', '{"name": "Модератор"}', now());
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    delete from public.telegram_accounts where user_id in ('${ADMIN.id}', '${AIGUL.id}');
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${ADMIN.id}', ${ADMIN.chat}, ${ADMIN.chat}, true),
      ('${MOD.id}', ${MOD.chat}, ${MOD.chat}, true),
      ('${AIGUL.id}', ${AIGUL.chat}, ${AIGUL.chat}, true);
    delete from public.ops_alert_state;
    -- The eSIM worker ran just now: the message is about the queue alone.
    update public.esim_settings set last_run_at = now();
    -- An email of the eSIM outbox has waited 20 minutes (telegram-notify does not send it).
    insert into public.esim_emails (dedupe_key, kind, to_email, status, created_at)
    values ('${STUCK}', 'admin_errors', 'team@e2e.kg', 'pending', now() - interval '20 minutes');
  `);
});

test.afterAll(() => {
  sql(`
    delete from public.esim_emails where dedupe_key = '${STUCK}';
    delete from public.storage_purge where path = '${FILE}';
    delete from public.push_notifications where dedupe_key = '${PUSH}';
    delete from public.bookings where id = '${ASKED}';
    delete from public.telegram_chat_notifications where kind = 'ops_alert';
    delete from public.ops_alert_state;
    update public.esim_settings set last_run_at = ${esimLastRun ? `'${esimLastRun}'` : "null"};
    delete from public.telegram_accounts where user_id in ('${ADMIN.id}', '${AIGUL.id}');
    delete from auth.users where id = '${MOD.id}';
  `);
});

test("a stuck queue: one alert to the administrator, then «Восстановлено»", async () => {
  opsCheck();
  await runNotify();
  const alerts = (await sentTo(ADMIN.chat)).filter((c) => c.text?.includes("Tourricon: сбой"));
  expect(alerts).toHaveLength(1);
  expect(alerts[0]!.text).toContain("Очередь «Письма eSIM» стоит: ждут 1, самое старое — 20 мин");
  expect(buttonOf(alerts[0]!)).toEqual({
    text: "Открыть пульт",
    url: expect.stringMatching(/\/admin\/health$/) as string,
  });
  // Not a moderator, not a traveller.
  expect(await sentTo(MOD.chat)).toHaveLength(0);
  expect(await sentTo(AIGUL.chat)).toHaveLength(0);

  // Five minutes later, still stuck: nothing new within the hour.
  opsCheck();
  await runNotify();
  expect(await sentTo(ADMIN.chat)).toHaveLength(1);

  // The email goes: «Восстановлено».
  sql(
    `update public.esim_emails set status = 'sent', sent_at = now() where dedupe_key = '${STUCK}'`,
  );
  opsCheck();
  await runNotify();
  const all = await sentTo(ADMIN.chat);
  expect(all).toHaveLength(2);
  expect(all[1]!.text).toContain("Tourricon: восстановлено");
  expect(all[1]!.text).toContain("Очередь «Письма eSIM» снова идёт");
});

test("files that Storage does not remove: an alert with the bucket, without the file's name", async () => {
  const about = async () =>
    (await sentTo(ADMIN.chat)).filter((c) => c.text?.includes("Файлы на удаление"));
  // Seven attempts failed; the next one is not due yet.
  sql(`
    insert into public.storage_purge (bucket, path, attempts, created_at, next_attempt_at)
    values ('shop-documents', '${FILE}', 7, now() - interval '185 minutes', now() + interval '30 minutes');
  `);
  opsCheck();
  await runNotify();
  const [alert, ...more] = await about();
  expect(more).toHaveLength(0);
  expect(alert!.text).toContain("Tourricon: сбой");
  expect(alert!.text).toContain(
    "Файлы на удаление стоят: ждут 1, самый старый — 3 ч 5 мин. Хранилище: <code>shop-documents</code>",
  );
  expect(alert!.text).not.toContain(FILE);

  // Storage works again, the file is gone.
  sql(`delete from public.storage_purge where path = '${FILE}'`);
  opsCheck();
  await runNotify();
  const all = await about();
  expect(all).toHaveLength(2);
  expect(all[1]!.text).toContain("Файлы на удаление больше не стоят");
});

test("notices to phones that Apple refuses: an alert names the queue", async () => {
  sql(`
    insert into public.push_notifications (user_id, kind, dedupe_key, status, failed_at, last_error, targets)
    values ('${AIGUL.id}', 'chat_message', '${PUSH}', 'failed', now(), 'apns 403 InvalidProviderToken', '{ios}');
  `);
  opsCheck();
  await runNotify();
  sql(`delete from public.push_notifications where dedupe_key = '${PUSH}'`);
  const alert = (await sentTo(ADMIN.chat)).at(-1)!;
  expect(alert.text).toContain("Tourricon: сбой");
  expect(alert.text).toContain("«Уведомления на телефоны и в браузер»: отказов за час — 1");
  expect(alert.text).toContain("apns 403 InvalidProviderToken");
});

test("requests nobody answers for 48 hours: the number once a day, not as a failure", async () => {
  const about = async () =>
    (await sentTo(ADMIN.chat)).filter((c) => c.text?.includes("больше 48 часов"));
  sql(`
    delete from public.ops_alert_state;
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, created_at)
    select '${ASKED}', t.id, '${AIGUL.id}', 'Айгуль Тестова', '+996555112233', current_date + 40, 'new', now() - interval '3 days'
    from public.tours t where t.status = 'published' order by t.created_at limit 1;
    insert into public.booking_nudge_log (booking_id, rule) values ('${ASKED}', 'unanswered48');
  `);
  opsCheck();
  await runNotify();
  const [alert, ...more] = await about();
  expect(more).toHaveLength(0);
  expect(alert!.text).toContain("Tourricon: заявки без ответа");
  expect(alert!.text).not.toContain("сбой");
  expect(alert!.text).toContain("1 заявка ждёт ответа организатора больше 48 часов");
  expect(alert!.text).not.toMatch(/Айгуль|996555/);
  expect(buttonOf(alert!)).toEqual({
    text: "Открыть заявки",
    url: expect.stringMatching(/\/admin\/bookings\?unanswered=48$/) as string,
  });

  // The same request an hour later: the administrators know.
  opsCheck();
  await runNotify();
  expect(await about()).toHaveLength(1);
});

test("the administrator turns the alerts off in the profile; a traveller has no switch", async ({
  page,
}) => {
  await signIn(page, ADMIN.email);
  await open(page, "/account/profile");
  const ops = page.getByTestId("telegram-ops");
  await expect(ops).toContainText("Администратору");
  const toggle = ops.getByRole("switch");
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect
    .poll(() =>
      sql(`select notify_ops::text from public.telegram_accounts where user_id = '${ADMIN.id}'`),
    )
    .toBe("false");

  // Off: a new failure reaches nobody.
  sql(`
    update public.esim_emails set status = 'pending', created_at = now() - interval '20 minutes'
    where dedupe_key = '${STUCK}';
    update public.ops_alert_state set last_sent_at = now() - interval '2 hours';
  `);
  opsCheck();
  expect(
    sql(
      "select count(*) from public.telegram_chat_notifications where kind = 'ops_alert' and status = 'pending'",
    ),
  ).toBe("0");

  await signOut(page);
  await signIn(page, AIGUL.email);
  await open(page, "/account/profile");
  await expect(page.getByRole("heading", { name: "Уведомления о заявках" })).toBeVisible();
  await expect(page.getByTestId("telegram-ops")).toHaveCount(0);
});
