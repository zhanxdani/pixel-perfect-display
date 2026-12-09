import { createHmac } from "node:crypto";
import { devices, expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, SUPABASE_URL, open, signInByForm, sql } from "./support/helpers";

// The site as the Telegram Mini App (docs/telegram-mini-app.md). Telegram
// opens the page with its signed launch data in the fragment; the tests sign
// their own with the stand's bot token, the way Telegram does. A Telegram
// without an account gets «Продолжить как …» and an account in one tap; the
// same Telegram is signed in by itself on a page that needs an account;
// launch data signed by someone else stays a guest; a person who signs in
// with email inside the app gets this Telegram linked; the bot connects the
// chat when the person lets it write, and answers /start with «Открыть
// Tourricon». Telegram's own script is replaced by a stand-in that records
// what the app asks of it.

const { defaultBrowserType: _b, ...IPHONE } = devices["iPhone 15"];
test.use(IPHONE);

const BOT_TOKEN = process.env["E2E_TELEGRAM_BOT_TOKEN"] ?? "e2e-bot-token";
const NEWCOMER = { id: 510001, first_name: "Айдана", last_name: "Миниапп", username: "aidana_tma" };
const LINKER = { id: 510002, first_name: "Бакыт", username: "bakyt_tma" };
const EMAIL_USER = { id: "e9f00000-0000-0000-0000-000000000021", email: "tma-email@e2e.kg" };
const SYNTHETIC = `tg${NEWCOMER.id}@users.tourricon.app`;

/** initData as Telegram makes it: the fields, and their HMAC with the bot token. */
function initData(user: Record<string, unknown>, token = BOT_TOKEN) {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: "AAE2E",
    user: JSON.stringify({ language_code: "ru", ...user }),
  };
  const check = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  fields["hash"] = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams(fields).toString();
}

/** The address Telegram opens: the page and the launch in its fragment. */
const launch = (path: string, data: string) =>
  `${path}#${new URLSearchParams({
    tgWebAppData: data,
    tgWebAppVersion: "8.0",
    tgWebAppPlatform: "ios",
  }).toString()}`;

/** Telegram's script, the part the site calls: every call is kept in window.__tg. */
const SDK_STAND_IN = `
  window.__tg = [];
  (function () {
    var say = function (name) { return function () { window.__tg.push([name].concat([].slice.call(arguments).filter(function (a) { return typeof a !== "function"; }))); }; };
    var back = null;
    window.__tgBack = function () { if (back) back(); };
    window.Telegram = { WebApp: {
      initData: "", version: "8.0", platform: "ios",
      isVersionAtLeast: function () { return true; },
      ready: say("ready"), expand: say("expand"),
      setHeaderColor: say("setHeaderColor"), setBackgroundColor: say("setBackgroundColor"),
      setBottomBarColor: say("setBottomBarColor"), disableVerticalSwipes: say("disableVerticalSwipes"),
      openLink: say("openLink"), openTelegramLink: say("openTelegramLink"),
      requestWriteAccess: function (cb) { window.__tg.push(["requestWriteAccess"]); if (cb) cb(true); },
      BackButton: {
        show: say("back.show"), hide: say("back.hide"),
        onClick: function (cb) { back = cb; }, offClick: function () { back = null; },
      },
      HapticFeedback: { impactOccurred: say("haptic"), notificationOccurred: say("haptic"), selectionChanged: say("haptic") },
    } };
  })();
`;

async function inTelegram(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
  await page.route(/telegram\.org\/js\/telegram-web-app\.js/, (route) =>
    route.fulfill({ contentType: "application/javascript", body: SDK_STAND_IN }),
  );
}

const asked = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tg: unknown[][] }).__tg.map((c) => c[0]));

const tabBar = (page: Page) => page.getByRole("navigation", { name: "Основная навигация" });

const cleanup = () =>
  sql(`
    delete from public.telegram_accounts where telegram_id in (${NEWCOMER.id}, ${LINKER.id});
    delete from auth.users where email = '${SYNTHETIC}' or id = '${EMAIL_USER.id}';
  `);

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

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  cleanup();
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${EMAIL_USER.id}', '${EMAIL_USER.email}', '${PASSWORD}', '{"name": "Бакыт Почтовый"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Бакыт', last_name = 'Почтовый', username = 'bakyt_email',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${EMAIL_USER.id}';
  `);
});

test.beforeEach(async ({ page }) => inTelegram(page));

test.afterAll(cleanup);

test("a Telegram without an account: «Продолжить как …» makes one and signs in on the spot", async ({
  page,
}) => {
  await open(page, launch("/", initData({ ...NEWCOMER, allows_write_to_pm: true })));
  const sheet = page.getByTestId("tma-welcome");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Tourricon в Telegram");
  // The launch data signs in for a day: it is not left in the address.
  expect(await page.evaluate(() => window.location.hash)).toBe("");
  expect(
    await page.evaluate(() => document.documentElement.classList.contains("is-telegram")),
  ).toBe(true);
  expect(await asked(page)).toEqual(
    expect.arrayContaining(["ready", "expand", "setHeaderColor", "disableVerticalSwipes"]),
  );
  // Nothing is made until the person says so.
  expect(sql(`select count(*) from auth.users where email = '${SYNTHETIC}'`)).toBe("0");

  await sheet.getByRole("button", { name: "Продолжить как Айдана" }).click();
  await expect(tabBar(page)).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
  expect(
    sql(`select p.username || '|' || p.first_name || '|' || p.last_name || '|' || a.bot_can_message::text || '|' || a.chat_id
      from public.profiles p join public.telegram_accounts a on a.user_id = p.id
      where p.id = (select id from auth.users where email = '${SYNTHETIC}')`),
    // The person let the bot write: the chat is connected without /start.
  ).toBe(`aidana_tma|Айдана|Миниапп|true|${NEWCOMER.id}`);
});

test("the same Telegram: a page that needs an account opens signed in, with Telegram's «Назад»", async ({
  page,
}) => {
  await open(page, launch("/account/profile", initData(NEWCOMER)));
  // No trip to the login page: the app signed in before the page asked.
  await expect(page).toHaveURL(/\/account\/profile$/);
  await expect(tabBar(page)).toBeVisible();
  await expect(page.getByText("@aidana_tma").first()).toBeVisible();
  expect(sql(`select count(*) from auth.users where email = '${SYNTHETIC}'`)).toBe("1");
  await expect(page.getByTestId("tma-welcome")).toHaveCount(0);

  // A nested page: Telegram's own back button, not a second arrow in the header.
  await expect.poll(() => asked(page)).toContain("back.show");
  await expect(page.getByRole("button", { name: "Назад" })).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { __tgBack: () => void }).__tgBack());
  await expect(page).toHaveURL(/\/account$/);
  await expect.poll(() => asked(page)).toContain("back.hide");

  // The bot is connected already: nothing to do in the «Telegram» block.
  await open(page, "/account/profile");
  await expect(
    page.getByText("Бот подключён: уведомления о заявках будут приходить в Telegram"),
  ).toBeVisible();
  // Inside Telegram there is no Google sign-in and no «Установите Tourricon».
  await expect(page.getByText("Установите Tourricon")).toHaveCount(0);
});

test("launch data signed by someone else: a guest, no account", async ({ page }) => {
  const forged = { id: 510003, first_name: "Чужой" };
  await open(page, launch("/", initData(forged, "777:not-our-bot")));
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(tabBar(page)).toHaveCount(0);
  await expect(page.getByTestId("tma-welcome")).toHaveCount(0);
  expect(
    sql(`select count(*) from auth.users where email = 'tg${forged.id}@users.tourricon.app'`),
  ).toBe("0");
  // The sign-in page inside Telegram: no Google button (Google refuses in-app windows).
  await open(page, "/login");
  await expect(page.getByRole("button", { name: "Войти через Telegram" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Google/ })).toBeHidden();
});

test("signing in with email inside the app links this Telegram to that account", async ({
  page,
}) => {
  await open(page, launch("/", initData({ ...LINKER, allows_write_to_pm: true })));
  const sheet = page.getByTestId("tma-welcome");
  await sheet.getByRole("link", { name: "У меня уже есть аккаунт" }).click();
  await expect(page).toHaveURL(/\/login/);
  await signInByForm(page, EMAIL_USER.email);
  await expect(tabBar(page)).toBeVisible();
  await expect
    .poll(() =>
      sql(`select telegram_id || '|' || bot_can_message::text from public.telegram_accounts
        where user_id = '${EMAIL_USER.id}'`),
    )
    .toBe(`${LINKER.id}|true`);
  // No second account was made for this Telegram.
  expect(
    sql(`select count(*) from auth.users where email = 'tg${LINKER.id}@users.tourricon.app'`),
  ).toBe("0");
});

test("the bot: «Разрешить писать» connects the chat; /start answers with «Открыть Tourricon»", async () => {
  sql(`update public.telegram_accounts set bot_can_message = false, chat_id = null
    where telegram_id = ${NEWCOMER.id}`);
  await mock("/__mock/reset", {});
  // The person agreed to requestWriteAccess in the app: Telegram tells the bot.
  const allowed = await webhook({
    update_id: 1,
    message: {
      message_id: 1,
      chat: { id: NEWCOMER.id, type: "private" },
      from: { id: NEWCOMER.id, first_name: NEWCOMER.first_name },
      write_access_allowed: { from_request: true },
    },
  });
  expect(allowed.status).toBe(200);
  expect(
    sql(`select bot_can_message::text || '|' || chat_id from public.telegram_accounts
      where telegram_id = ${NEWCOMER.id}`),
  ).toBe(`true|${NEWCOMER.id}`);
  type Call = {
    method: string;
    text?: string;
    reply_markup?: { inline_keyboard?: { text: string; url?: string; web_app?: unknown }[][] };
  };
  const calls = async () =>
    ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram;
  // A service message is not answered: the person is in the app, not in the chat.
  expect((await calls()).filter((c) => c.method === "sendMessage")).toEqual([]);

  await webhook({
    update_id: 2,
    message: {
      message_id: 2,
      chat: { id: NEWCOMER.id, type: "private" },
      from: { id: NEWCOMER.id, first_name: NEWCOMER.first_name },
      text: "/start",
    },
  });
  const reply = (await calls()).filter((c) => c.method === "sendMessage").at(-1);
  expect(reply?.text).toContain("Здравствуйте, Айдана!");
  const button = reply?.reply_markup?.inline_keyboard?.[0]?.[0];
  expect(button?.text).toBe("Открыть Tourricon");
  // The stand's site is http: an ordinary link. On https it is web_app (the Mini App).
  expect(button?.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
});
