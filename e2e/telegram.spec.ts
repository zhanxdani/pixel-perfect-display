import { expect, test } from "@playwright/test";
import { mock, MOCK } from "./support/esim";
import { SUPABASE_URL, open, rpcAs, sendBooking, signIn, signOut, sql } from "./support/helpers";

// Telegram (docs/telegram.md) against the stand-ins of support/transitpay-mock.mjs:
// the OIDC sign-in with a locally signed ID token, the completion screen, the
// second sign-in into the same account, linking from the profile, /start <token>
// in the bot, a booking → the organizer's message with buttons → «Подтвердить»
// through a callback → the tourist's message.

const ORGANIZER = "altyn@e2e.kg";
const TOURIST_TG = {
  id: 500001,
  username: "Aigul_TG",
  given_name: "Айгуль",
  family_name: "Телеграмова",
  picture: `${MOCK}/telegram-oauth/photo.jpg`,
};
const ORGANIZER_TG = { id: 500002, username: "altyn_tg", given_name: "Алтын", family_name: "Тоо" };
const SYNTHETIC = `tg${TOURIST_TG.id}@users.tourricon.app`;

const setTelegramUser = (user: Record<string, unknown> | null) =>
  fetch(`${MOCK}/__mock/telegram-user`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(user),
  });

/** One update from Telegram to the webhook, as Telegram sends it. */
const webhook = (update: unknown) =>
  fetch(`${SUPABASE_URL}/functions/v1/telegram-webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": "e2e-webhook-secret",
    },
    body: JSON.stringify(update),
  });

/** One run of telegram-notify, as a scheduler calls it. */
async function runNotify() {
  const secret = sql("select cron_secret from public.telegram_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { sent: number; failed: number };
}

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: { inline_keyboard?: { text: string; callback_data?: string; url?: string }[][] };
};
const telegramCalls = async () =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`delete from public.telegram_notifications where id is not null;
    delete from public.booking_emails where id is not null;
    delete from public.bookings where tourist_id in (select id from auth.users where email = '${SYNTHETIC}');
    delete from public.telegram_accounts where telegram_id in (${TOURIST_TG.id}, ${ORGANIZER_TG.id});
    delete from auth.users where email = '${SYNTHETIC}';
    update public.telegram_settings set bot_username = 'TourriconE2EBot', last_run_at = null where id;`);
});

test("the return address after sign-in: exact ones and our own masks, never a shared domain", async () => {
  // The origin a sign-in started with, as telegram-auth saved it: where the token will go.
  const startWith = async (origin: string) => {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/telegram-auth/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "login", intent: { mode: "tourist", lang: "ru", origin } }),
    });
    expect(res.status).toBe(200);
    const { url } = (await res.json()) as { url: string };
    const state = new URL(url).searchParams.get("state")!;
    return sql(
      `select intent ->> 'origin' from public.telegram_auth_requests where state = '${state}'`,
    );
  };
  const site = process.env["E2E_APP_URL"] ?? "http://127.0.0.1:5188";
  // A shared domain anyone can put a site on: the mask is ignored, the token goes to the site.
  expect(await startWith("https://stranger.workers.dev")).toBe(site);
  expect(await startWith("https://stranger.lovable.app")).toBe(site);
  // Our own account on Cloudflare and exact addresses are kept.
  expect(await startWith("https://preview.e2e-account.workers.dev")).toBe(
    "https://preview.e2e-account.workers.dev",
  );
  expect(await startWith(site)).toBe(site);
});

test("a first sign-in with Telegram makes the account with the names, nickname and photo from Telegram", async ({
  page,
}) => {
  await setTelegramUser(TOURIST_TG);
  await open(page, "/login");
  await page.getByRole("button", { name: "Войти через Telegram" }).click();
  // The site says what is about to happen before it sends the person away (docs/telegram.md,
  // «Подсказка перед входом»): three steps with pictures, the QR way, the bot with the Mini App.
  const guide = page.getByRole("dialog", { name: "Вход через Telegram" });
  await expect(guide.getByRole("listitem")).toHaveCount(3);
  await expect(guide.getByText("Нажмите «Continue with Telegram»")).toBeVisible();
  await expect(guide.getByText("Подтвердите вход в Telegram")).toBeVisible();
  await expect(guide.getByText("Вернитесь на эту вкладку")).toBeVisible();
  await expect(guide.getByText(/вход по QR-коду/)).toBeVisible();
  await expect(guide.getByRole("link", { name: "Открыть бота" })).toHaveAttribute(
    "href",
    "https://t.me/TourriconE2EBot",
  );
  // «Отмена» leaves the person on the login page; the button opens the steps again.
  await guide.getByRole("button", { name: "Отмена" }).click();
  await expect(guide).toBeHidden();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole("button", { name: "Войти через Telegram" }).click();
  await guide.getByRole("button", { name: "Продолжить в Telegram" }).click();
  // Through the stand-in's consent, the function's callback and /auth/telegram. Telegram gave
  // the names, the nickname and the photo, so the profile is complete: no «Расскажите о себе»
  // (docs/telegram.md; mvp.spec.ts and dual-mode.spec.ts go through that screen).
  await expect(page).toHaveURL(/\/account$/, { timeout: 20_000 });
  await expect(
    page.getByRole("heading", { level: 1, name: "Здравствуйте, Айгуль Телеграмова!" }),
  ).toBeVisible();
  expect(sql(`select count(*) from auth.users where email = '${SYNTHETIC}'`)).toBe("1");
  expect(
    sql(`select username || '|' || coalesce(first_name, '') || '|' || (avatar_url is not null)::text
    from public.profiles where id = (select id from auth.users where email = '${SYNTHETIC}')`),
  ).toBe("aigul_tg|Айгуль|true");
  await open(page, "/account/profile");
  await expect(page.getByText("@aigul_tg").first()).toBeVisible();
  await expect(page.getByText("Telegram привязан").first()).toBeVisible();
  // Telegram is the only way in: no «Отвязать».
  await expect(page.getByRole("button", { name: "Отвязать" })).toHaveCount(0);
});

test("a second sign-in lands in the same account; a cancelled consent says so", async ({
  page,
}) => {
  await open(page, "/");
  await signOut(page);
  await open(page, "/login");
  await page.getByRole("button", { name: "Войти через Telegram" }).click();
  await page.getByRole("button", { name: "Продолжить в Telegram" }).click();
  await expect(page).toHaveURL(/\/account$/, { timeout: 20_000 });
  expect(sql(`select count(*) from auth.users where email = '${SYNTHETIC}'`)).toBe("1");

  await signOut(page);
  await setTelegramUser(null);
  await open(page, "/en/login");
  await page.getByRole("button", { name: "Sign in with Telegram" }).click();
  await page.getByRole("button", { name: "Continue to Telegram" }).click();
  await expect(page).toHaveURL(/\/en\/auth\/telegram/, { timeout: 20_000 });
  await expect(page.getByRole("alert")).toHaveText("Telegram sign-in was cancelled.");
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page).toHaveURL(/\/en\/login$/);
});

test("an organizer links Telegram from the profile and connects the bot with /start <token>", async ({
  page,
}) => {
  await setTelegramUser(ORGANIZER_TG);
  await signIn(page, ORGANIZER);
  await open(page, "/organizer/profile");
  await page.getByRole("button", { name: "Привязать Telegram" }).click();
  await expect(page).toHaveURL(/\/account\/profile$/, { timeout: 20_000 });
  await expect(page.getByText("Telegram привязан").first()).toBeVisible();
  // The bot cannot write yet: the person has not opened the chat.
  await expect(page.getByText("Бот ещё не может вам писать")).toBeVisible();

  // The person opens t.me/<bot>?start=<token>: Telegram sends /start <token> to the webhook.
  const token = (await rpcAs(ORGANIZER, "create_telegram_link_token", {})).body as string;
  expect(token).toMatch(/^[0-9a-f]{64}$/);
  const res = await webhook({
    message: {
      message_id: 1,
      chat: { id: ORGANIZER_TG.id, type: "private" },
      from: { id: ORGANIZER_TG.id, first_name: "Алтын", username: "altyn_tg", language_code: "ru" },
      text: `/start ${token}`,
    },
  });
  expect(res.status).toBe(200);
  const calls = await telegramCalls();
  expect(
    calls.some(
      (c) =>
        c.method === "sendMessage" && c.chat_id === ORGANIZER_TG.id && c.text?.startsWith("Готово"),
    ),
  ).toBe(true);
  const status = (await rpcAs(ORGANIZER, "my_telegram_status", {})).body as {
    bot_can_message: boolean;
    telegram_username: string;
  };
  expect(status.bot_can_message).toBe(true);
  expect(status.telegram_username).toBe("altyn_tg");
  await page.reload();
  await expect(page.getByText("Бот подключён")).toBeVisible();
});

test("a booking: the organizer's message with buttons, «Подтвердить» through the callback, the tourist's message", async ({
  page,
}) => {
  // The tourist's chat is open too (they pressed Start).
  await webhook({
    message: {
      message_id: 2,
      chat: { id: TOURIST_TG.id, type: "private" },
      from: { id: TOURIST_TG.id, first_name: "Айгуль" },
      text: "/start",
    },
  });
  await setTelegramUser(TOURIST_TG);
  await open(page, "/");
  await signOut(page);
  await open(page, "/login");
  await page.getByRole("button", { name: "Войти через Telegram" }).click();
  await page.getByRole("button", { name: "Продолжить в Telegram" }).click();
  await expect(page).toHaveURL(/\/account$/, { timeout: 20_000 });
  await open(page, "/tours/ala-archa-hike");
  await sendBooking(page, { name: "Айгуль", phone: "+996 700 123 456" });

  expect(await runNotify()).toMatchObject({ failed: 0 });
  let calls = await telegramCalls();
  const toOrganizer = calls.find(
    (c) =>
      c.method === "sendMessage" &&
      c.chat_id === ORGANIZER_TG.id &&
      c.text?.includes("Новая заявка"),
  );
  expect(toOrganizer?.text).toContain("Айгуль");
  const accept = toOrganizer?.reply_markup?.inline_keyboard?.[0]?.[0];
  expect(accept?.callback_data).toMatch(/^b:a:[0-9a-f-]{36}$/);

  // The organizer presses «Подтвердить» in Telegram.
  await webhook({
    callback_query: {
      id: "cq-1",
      from: { id: ORGANIZER_TG.id, first_name: "Алтын", language_code: "ru" },
      data: accept!.callback_data,
      message: { message_id: 101, chat: { id: ORGANIZER_TG.id }, text: toOrganizer!.text },
    },
  });
  const bookingId = accept!.callback_data!.slice(4);
  expect(sql(`select status from public.bookings where id = '${bookingId}'`)).toBe("accepted");
  expect(
    sql(
      `select changed_by_role from public.booking_status_history where booking_id = '${bookingId}' and to_status = 'accepted'`,
    ),
  ).toBe("organizer");
  calls = await telegramCalls();
  expect(
    calls.some(
      (c) =>
        c.method === "editMessageText" &&
        c.chat_id === ORGANIZER_TG.id &&
        c.text?.includes("Подтверждена"),
    ),
  ).toBe(true);
  // The webhook started the mailer itself; a run from here makes sure it is done.
  await runNotify();
  calls = await telegramCalls();
  const toTourist = calls.find(
    (c) =>
      c.method === "sendMessage" &&
      c.chat_id === TOURIST_TG.id &&
      c.text?.includes("Заявка подтверждена"),
  );
  expect(toTourist?.text).toContain("+996 555 100 200");
  // No email to the synthetic address: the tourist has Telegram only (the booking form does
  // not offer that address). The organizer has an email too and gets the letter as well.
  expect(sql(`select contact_email is null from public.bookings where id = '${bookingId}'`)).toBe(
    "t",
  );
  expect(
    sql(`select string_agg(kind || ' ' || to_email, ', ' order by kind)
         from public.booking_emails where booking_id = '${bookingId}'`),
  ).toBe("booking_new altyn@e2e.kg");
});
