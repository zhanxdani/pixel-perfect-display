import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, SUPABASE_URL, open, sql } from "./support/helpers";

// The ram in Telegram (docs/kochkor-helper.md, «В Telegram»): «Заявка
// подтверждена» carries the organizer's «Что взять с собой» and a button to
// the ram's full list; the evening before the trip «Завтра поездка» with the
// contacts and the same list; the button's link opens the ram on the tour page.

const TRAVELLER = { id: "e9f00000-0000-0000-0000-000000000001", chat: 500_101 };
const BOOKING = "e9f00000-0000-0000-0000-0000000000b1";
const NEW_BOOKING = "e9f00000-0000-0000-0000-0000000000b2";
const HIKE = { id: "e5000000-0000-0000-0000-000000000001", slug: "ala-archa-hike" };
/** One «new» booking per traveller and tour: the second one is for the horse tour. */
const HORSE = "e5000000-0000-0000-0000-000000000003";
const TOMORROW = "((now() at time zone 'Asia/Bishkek')::date + 1)";

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
const telegramCalls = async () =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram;
const toTraveller = async () =>
  (await telegramCalls()).filter((c) => c.method === "sendMessage" && c.chat_id === TRAVELLER.chat);

/** One run of telegram-notify, as a scheduler calls it. */
async function runNotify() {
  const secret = sql("select cron_secret from public.telegram_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
}

const packButton = (c: Call) =>
  (c.reply_markup?.inline_keyboard ?? []).flat().find((b) => b.text === "🎒 Что взять с собой");

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
    values ('${TRAVELLER.id}', 'kochkor-tg@e2e.kg', '${PASSWORD}', '{"name": "Бермет"}', now());
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${TRAVELLER.id}', ${TRAVELLER.chat}, ${TRAVELLER.chat}, true);
    update public.tours set what_to_bring = array['Налобный фонарик', 'Перекус на день']
    where id = '${HIKE.id}';
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date, status, language)
    values ('${BOOKING}', '${HIKE.id}', '${TRAVELLER.id}', 'Бермет', '+996 555 101 202', ${TOMORROW}, 'new', 'ru'),
           ('${NEW_BOOKING}', '${HORSE}', '${TRAVELLER.id}', 'Бермет', '+996 555 101 202', ${TOMORROW}, 'new', 'ru');
  `);
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_notifications where user_id = '${TRAVELLER.id}';
    delete from public.booking_emails where booking_id in ('${BOOKING}', '${NEW_BOOKING}');
    delete from public.bookings where id in ('${BOOKING}', '${NEW_BOOKING}');
    delete from public.telegram_accounts where user_id = '${TRAVELLER.id}';
    delete from auth.users where id = '${TRAVELLER.id}';
    update public.tours set what_to_bring = '{}' where id = '${HIKE.id}';
  `);
});

test("«Заявка подтверждена»: the organizer's «Что взять» and a button to the ram's list", async () => {
  sql(`update public.bookings set status = 'accepted' where id = '${BOOKING}'`);
  await runNotify();
  const accepted = (await toTraveller()).find((c) => c.text?.includes("Заявка подтверждена"));
  expect(accepted?.text).toContain("🎒 Что взять: Налобный фонарик, Перекус на день");
  // A plain link (the ram lives on the site), straight to this tour's list.
  const button = packButton(accepted!);
  expect(button?.url).toMatch(new RegExp(`/tours/${HIKE.slug}\\?pack=1$`));
  expect(button?.web_app).toBeUndefined();
});

test("«Завтра поездка»: once per accepted booking for tomorrow, with the contacts and the list", async () => {
  // The accepted booking only: the new one for the same day gets nothing.
  expect(sql("select public.telegram_trip_reminders_enqueue()")).toBe("1");
  expect(sql("select public.telegram_trip_reminders_enqueue()")).toBe("0");
  // The bot switched off for bookings: nothing more is queued (and the queued one stays one).
  sql(
    `update public.telegram_accounts set notify_bookings = false where user_id = '${TRAVELLER.id}'`,
  );
  expect(sql("select public.telegram_trip_reminders_enqueue()")).toBe("0");
  sql(
    `update public.telegram_accounts set notify_bookings = true where user_id = '${TRAVELLER.id}'`,
  );

  await runNotify();
  const reminder = (await toTraveller()).find((c) => c.text?.includes("Завтра поездка"));
  expect(reminder?.text).toContain("«Поход в ущелье Ала-Арча»");
  expect(reminder?.text).toContain("Контакты организатора");
  expect(reminder?.text).toContain("🎒 Что взять: Налобный фонарик, Перекус на день");
  expect(packButton(reminder!)?.url).toMatch(new RegExp(`/tours/${HIKE.slug}\\?pack=1$`));
  expect(
    sql(`select count(*) from public.telegram_notifications
         where kind = 'trip_reminder' and booking_id = '${NEW_BOOKING}'`),
  ).toBe("0");
});

test("the button's link opens the ram with the tour's list, and the address loses ?pack=1", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
  await open(page, `/tours/${HIKE.slug}?pack=1`);
  const panel = page.getByTestId("kochkor-panel");
  await expect(panel).toContainText("Что взять в «Поход в ущелье Ала-Арча»?");
  await expect(panel.getByTestId("kochkor-pack")).toContainText("Налобный фонарик");
  await expect(page).toHaveURL(new RegExp(`/tours/${HIKE.slug}$`));
  // A reload does not open it again.
  await page.reload();
  await expect(page.getByTestId("kochkor-button")).toBeVisible();
  await expect(panel).toHaveCount(0);
});
