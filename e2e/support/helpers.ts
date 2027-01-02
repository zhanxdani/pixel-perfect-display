import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { devices, expect, test, type BrowserContext, type Page } from "@playwright/test";

export const APP_URL = process.env["E2E_APP_URL"] ?? "http://127.0.0.1:5188";

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 15"];

/** The start of the user agent of the iPhone's web view: the app adds its name. */
export const IPHONE_WEB_VIEW =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Mobile/15E148";

/**
 * A page of the site inside the iPhone app (docs/ios-app.md): what WKWebView
 * sends with the app's name added (ios/Tourricon/Core/Backend/AppConfig.swift).
 */
export const IPHONE_APP = {
  ...IPHONE,
  userAgent: `${IPHONE_WEB_VIEW} TourriconApp/1.1.0 NativeTabs/1`,
};

/**
 * The address Telegram opens as the Mini App (docs/telegram-mini-app.md): the
 * page and the launch in its fragment. Data no bot has signed is a guest's.
 */
export const telegramLaunch = (path: string, data = "query_id=AAE2E") =>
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

/** Telegram around the page: its script is a stand-in that keeps what the site asks of it. */
export async function inTelegram(page: Page) {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
  await page.route(/telegram\.org\/js\/telegram-web-app\.js/, (route) =>
    route.fulfill({ contentType: "application/javascript", body: SDK_STAND_IN }),
  );
}

/** What the site asked of Telegram: [method, ...arguments]. */
export const askedOfTelegram = (page: Page) =>
  page.evaluate(() => (window as unknown as { __tg: unknown[][] }).__tg);

/**
 * Links to what the iPhone app does not have, eSIM and the shop
 * (docs/ios-native-plan.md), wherever they lead inside it. The seller's own
 * cabinet sells nothing to the person.
 */
export const goodsLinks = (page: Page) =>
  page.locator('a[href*="/esim"], a[href*="/shop"]:not([href*="/shop-cabinet"])');
export const SUPABASE_URL = process.env["E2E_SUPABASE_URL"] ?? "http://127.0.0.1:24321";
export const PASSWORD = "password123";

/**
 * Skips the running test outside Chromium: for what only Chromium gives the
 * tests (CDP — touch swipes, media emulation; MediaRecorder in Playwright's
 * WebKit), not for what the site does (README.md, «WebKit»).
 */
export function chromiumOnly(page: Page, why: string) {
  test.skip(page.context().browser()?.browserType().name() !== "chromium", why);
}

/** Runs SQL on the e2e database as the owner (bypasses RLS) and returns the text output. */
export function sql(query: string): string {
  const url = process.env["E2E_DATABASE_URL"];
  if (!url) throw new Error("E2E_DATABASE_URL is not set (run the tests through e2e/run.sh)");
  return execFileSync("psql", [url, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-c", query], {
    encoding: "utf8",
  }).trim();
}

/**
 * Who sees what a switch of the site opens (docs/flags.md): "all", "staff" or
 * "off" — for everyone of the audience, in every language.
 */
export const setFlag = (key: string, audience: string) =>
  sql(`update public.site_flags set audience = '${audience}', percent = null, langs = null
    where key = '${key}'`);

/** yyyy-MM-dd in Bishkek, `plus` days from today. */
export const bishkekDay = (plus: number) =>
  sql(`select ((now() at time zone 'Asia/Bishkek')::date + ${plus})::text`);

export const uniqueEmail = (prefix: string) =>
  `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e4)}@e2e.kg`;

/** How many times the page is loaded from now on: a reload is one more. */
export function countLoads(page: Page) {
  let loads = 0;
  page.on("load", () => loads++);
  return () => loads;
}

/** The browser's words for a page's file that is not there. */
export const MISSING_FILE =
  "Failed to fetch dynamically imported module: https://tourricon.com/assets/x.js";

/** What the built site's Vite says when a file did not come (docs/deploy.md); the dev server never does. */
export const sayFileMissing = (page: Page, message = MISSING_FILE) =>
  page.evaluate((text) => {
    const event = new Event("vite:preloadError", { cancelable: true });
    (event as Event & { payload?: unknown }).payload = new Error(text);
    window.dispatchEvent(event);
  }, message);

/** Sends Vite's word of a missing file and tells whether the page was reloaded for it. */
export async function reloadsOn(page: Page, message = MISSING_FILE): Promise<boolean> {
  await page.evaluate(() => {
    (window as unknown as { __mark?: boolean }).__mark = true;
    window.sessionStorage.removeItem("tourricon:stale-build-reload");
  });
  await sayFileMissing(page, message);
  // A reload replaces the document: the mark is gone.
  try {
    await page.waitForFunction(() => !(window as unknown as { __mark?: boolean }).__mark, null, {
      timeout: 4_000,
    });
    await page.waitForLoadState("load");
    return true;
  } catch {
    return false;
  }
}

/**
 * The page is loaded and hydrated (the dev server compiles routes on first
 * visit). WebKit: the site's own redirect after signing in may still be on its
 * way and interrupts this navigation — then it is let finish, and we go again.
 */
export async function open(page: Page, path: string) {
  try {
    await page.goto(path);
  } catch (e) {
    if (!/interrupted by another navigation|Frame load interrupted/.test(String(e))) throw e;
    await page.waitForLoadState("networkidle");
    await page.goto(path);
  }
  await page.waitForLoadState("networkidle");
}

/**
 * Forgets the remembered language (docs/i18n.md, «Запомненный язык»): a
 * Russian address opens in Russian again, as for someone else in this browser.
 */
export async function forgetLanguage(page: Page) {
  await page.context().clearCookies({ name: "tourricon_lang" });
}

/** Signs in on the Russian site (the remembered language is forgotten first). */
export async function signIn(page: Page, email: string, password = PASSWORD) {
  await forgetLanguage(page);
  await open(page, "/login");
  // WebKit: a field filled before the page comes alive is emptied when it does —
  // the fields are filled until both keep what was typed.
  const emailField = page.getByLabel("Email");
  const passwordField = page.getByLabel("Пароль", { exact: true });
  await expect(async () => {
    await emailField.fill(email);
    await passwordField.fill(password);
    await page.waitForTimeout(150);
    await expect(emailField).toHaveValue(email, { timeout: 1000 });
    await expect(passwordField).toHaveValue(password, { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await page.locator("form button[type=submit]").click();
  await expect(page).not.toHaveURL(/\/login/);
  // The address changes before the page: until the next one is loaded the login
  // page is still there and may lead away once more, over what the test opens.
  await expect(passwordField).toHaveCount(0);
  await page.waitForLoadState("networkidle");
}

export async function signOut(page: Page) {
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) if (k.startsWith("sb-")) localStorage.removeItem(k);
  });
}

/** Opens the link from the confirmation email. */
export async function confirmEmail(page: Page, email: string, redirectPath = "/login") {
  const url = new URL("/e2e/confirm", SUPABASE_URL);
  url.searchParams.set("email", email);
  url.searchParams.set("redirect_to", `${APP_URL}${redirectPath}`);
  await page.goto(url.toString());
  await page.waitForLoadState("networkidle");
}

/** Calls a database function with the signed-in user's session from the browser. */
export async function rpcFromPage(page: Page, fn: string, args: Record<string, unknown>) {
  return page.evaluate(
    async ({ base, fn, args }) => {
      const key = Object.keys(localStorage).find(
        (k) => k.startsWith("sb-") && k.endsWith("-auth-token"),
      );
      const token = key
        ? (JSON.parse(localStorage.getItem(key)!) as { access_token: string }).access_token
        : "";
      const res = await fetch(`${base}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: "e2e",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(args),
      });
      return {
        status: res.status,
        body: (await res.json().catch(() => null)) as Record<string, unknown> | null,
      };
    },
    { base: SUPABASE_URL, fn, args },
  );
}

/** Calls a database function as another user, outside the browser. */
export async function rpcAs(email: string, fn: string, args: Record<string, unknown>) {
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const { access_token } = (await login.json()) as { access_token: string };
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${access_token}` },
    body: JSON.stringify(args),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
}

/** Fills and sends the booking form on a tour page. */
export async function sendBooking(page: Page, { name, phone }: { name: string; phone: string }) {
  await page.getByRole("button", { name: "Оставить заявку" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Имя").fill(name);
  await dialog.getByLabel("Телефон").fill(phone);
  await dialog.locator("#bk-date").click();
  // The first day that can be picked (tomorrow or later).
  await page
    .locator("[data-radix-popper-content-wrapper] button:not([disabled])")
    .filter({ hasText: /^\d{1,2}$/ })
    .first()
    .click();
  await dialog.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(dialog.getByRole("heading", { name: "Заявка отправлена" })).toBeVisible();
}

/** Who «signs in with Google» next in the local stand-in (`cancel: true` — the user cancels). */
export async function setGoogleAccount(
  account: { email: string; name: string } | { cancel: true },
) {
  await fetch(`${SUPABASE_URL}/e2e/google`, { method: "POST", body: JSON.stringify(account) });
}

/**
 * Which way «Sign in with Google» goes on this stand (src/lib/oauth.ts): straight to Google
 * and back to the site's own /auth/google (the default, as on tourricon.com), or through
 * Supabase Auth's callback (E2E_GOOGLE_DIRECT=off, as on previews).
 */
export const GOOGLE_DIRECT = process.env["E2E_GOOGLE_DIRECT"] !== "off";

/**
 * The «Sign in with Google» requests the page makes: the stand-in for Google's own
 * endpoint (/e2e/google/auth) or Supabase Auth's /auth/v1/authorize, which answer for the
 * account set through setGoogleAccount(). Returns them for checks.
 */
export function watchGoogleSignIn(page: Page) {
  const requests: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/auth/v1/authorize" || url.pathname === "/e2e/google/auth") {
      requests.push(url);
    }
  });
  return requests;
}

/**
 * A short 1080p clip recorded in the browser (the test Chromium has no H.264):
 * WebM, uploaded to the storage stand-in as the hero's MP4 and WebM.
 */
export async function uploadClip(page: Page): Promise<string> {
  chromiumOnly(page, "the clip is recorded with MediaRecorder, which Playwright's WebKit lacks");
  const b64 = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1920;
    canvas.height = 1080;
    const ctx = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(15), { mimeType: "video/webm" });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    const stopped = new Promise((r) => (recorder.onstop = r));
    recorder.start();
    const started = performance.now();
    await new Promise<void>((resolve) => {
      const draw = () => {
        const t = (performance.now() - started) / 1500;
        ctx.fillStyle = `hsl(${180 + t * 60}, 40%, 45%)`;
        ctx.fillRect(0, 0, 1920, 1080);
        if (t < 1) requestAnimationFrame(draw);
        else resolve();
      };
      draw();
    });
    recorder.stop();
    await stopped;
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let s = "";
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
  });
  const res = await page.request.post(
    `${SUPABASE_URL}/storage/v1/object/site-media/hero/e2e-clip.webm`,
    {
      data: Buffer.from(b64, "base64"),
      headers: { "content-type": "video/webm" },
    },
  );
  expect(res.ok()).toBe(true);
  return `${SUPABASE_URL}/storage/v1/object/public/site-media/hero/e2e-clip.webm`;
}

/** The globe in the header that opens the languages («Язык: Русский», «Language: English», «Тил: Кыргызча»). */
export const languageButton = (page: Page) =>
  page.locator("header").getByRole("button", { name: /^(Язык|Language|Тил): / });

/**
 * Switches the site's language with the globe in the header. Right after a
 * page load the button may not be hydrated yet: it is pressed until the menu opens.
 */
export async function pickLanguage(page: Page, name: "Русский" | "English" | "Кыргызча") {
  const item = page.getByRole("menuitem", { name });
  await expect(async () => {
    if (!(await item.isVisible())) await languageButton(page).click();
    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
  await item.click();
}

const PROFILE_PHOTO = readFileSync(new URL("../../public/demo/kyrgyzstan.jpg", import.meta.url));

/**
 * «Расскажите о себе» (/account/complete), shown before a booking or a new tour while the
 * profile is incomplete: a photo through the crop window, the last name and a nickname
 * (the first name comes from the sign-up), then «Сохранить и продолжить».
 */
export async function completeProfile(
  page: Page,
  { lastName, username }: { lastName: string; username: string },
) {
  await expect(page).toHaveURL(/\/account\/complete/);
  await expect(page.getByRole("heading", { level: 1, name: "Расскажите о себе" })).toBeVisible();
  await page.locator("input[type=file]").setInputFiles({
    name: "me.jpg",
    mimeType: "image/jpeg",
    buffer: PROFILE_PHOTO,
  });
  const crop = page.getByRole("dialog", { name: "Обрежьте фото" });
  await crop.getByRole("button", { name: "Сохранить" }).click();
  await expect(crop).toBeHidden();
  await expect(page.getByRole("button", { name: "Сменить фото" })).toBeVisible();
  await page.getByLabel("Фамилия").fill(lastName);
  await page.getByLabel("Никнейм").fill(username);
  await expect(page.getByText("Свободен")).toBeVisible();
  await page.getByRole("button", { name: "Сохранить и продолжить" }).click();
}

/** A complete profile straight in the database, for tests about something else. */
export function completeProfileSql(email: string, username: string) {
  sql(`update public.profiles set first_name = coalesce(first_name, 'Тест'),
         last_name = coalesce(last_name, 'Тестов'), username = '${username}',
         avatar_url = coalesce(avatar_url, '/demo/kyrgyzstan.jpg')
       where id = (select id from auth.users where email = '${email}')`);
}

/**
 * A new tour through the wizard (docs/tour-wizard.md) on /organizer/tours/new:
 * «Начать с нуля», the title on «Основное», the price on «Цена и группа»,
 * then «Далее» saves it and opens its page at «Программа». Returns its id.
 * `onMain` fills more of «Основное» before moving on.
 */
export async function createDraftTour(
  page: Page,
  { title, price, onMain }: { title: string; price: string; onMain?: () => Promise<void> },
) {
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  await page.locator("#tr-title").fill(title);
  if (onMain) await onMain();
  await page.getByTestId("step-price").click();
  await page.locator("#tr-price").fill(price);
  await page.getByTestId("wizard-next").click();
  await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]{36}\/edit\?step=program$/);
  return page.url().match(/tours\/([0-9a-f-]{36})\/edit/)![1]!;
}

/**
 * A comment in the list under a contest entry. Not page.getByText(): it also
 * finds the text still in the form, before the comment is sent.
 */
export const commentInList = (page: Page, text: string) =>
  page.getByRole("listitem").filter({ hasText: text });

/**
 * Runs telegram-notify once, as the cron does (its secret from the database),
 * and returns what it sent. The one copy for every spec (health audit HA-0024).
 * A page starts a run of its own after an action (kickTelegramNotifications):
 * it may have taken the messages already, so this waits until it has sent them.
 */
export async function runNotify(): Promise<{ sent: number; failed: number }> {
  const secret = sql("select cron_secret from public.telegram_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
  const report = (await res.json()) as { sent: number; failed: number };
  const queues = ["", "_social", "_shop", "_chat"].map(
    (q) => `select 1 from public.telegram${q}_notifications where status = 'sending'`,
  );
  await expect
    .poll(() => sql(`select count(*) from (${queues.join(" union all ")}) q`), {
      message: "another run of telegram-notify is still sending",
      timeout: 30_000,
    })
    .toBe("0");
  return report;
}

/**
 * Runs booking-emails once, as a scheduler calls it (its secret from the
 * database), and returns what it sent (docs/booking-emails.md).
 */
export async function runMailer(): Promise<{ sent: number; failed: number }> {
  const secret = sql("select cron_secret from public.booking_email_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/booking-emails`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { sent: number; failed: number };
}

/* ---------------- Browser notifications (docs/push.md) ---------------- */

/** The push service stand-in (support/push-service-mock.mjs): HTTPS, trusted through run.sh. */
export const PUSH_URL = process.env["E2E_PUSH_URL"] ?? "https://127.0.0.1:24336";

/** A «browser» of the push service stand-in: what PushSubscription.toJSON() gives a page. */
export type MockPushBrowser = { id: string; endpoint: string; p256dh: string; auth: string };

/** What a «browser» got: the headers, the VAPID token checked, the payload decrypted. */
export type MockPushReceived = {
  status: number;
  encoding: string | null;
  ttl: string | null;
  urgency: string | null;
  length?: number;
  vapid: { valid: boolean; key?: string; claims?: { aud: string; sub: string; exp: number } };
  payload: { title: string; body: string; path: string; tag: string } | null;
  error: string | null;
};

export async function mockPushBrowser(): Promise<MockPushBrowser> {
  const res = await fetch(`${PUSH_URL}/__mock/subscriptions`, { method: "POST" });
  expect(res.status).toBe(200);
  return (await res.json()) as MockPushBrowser;
}

/** How the «browser»'s endpoint answers from now on (410 — it unsubscribed). */
export async function setPushAnswer(browser: MockPushBrowser, status: number) {
  const res = await fetch(`${PUSH_URL}/__mock/subscriptions/${browser.id}`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
  expect(res.status).toBe(204);
}

export async function pushReceived(browser: MockPushBrowser): Promise<MockPushReceived[]> {
  const res = await fetch(`${PUSH_URL}/__mock/received?id=${browser.id}`);
  return (await res.json()) as MockPushReceived[];
}

/** Runs push-notify once, as pg_cron does (its secret from the database), and returns its report. */
export async function runPush(): Promise<{
  sent: number;
  failed: number;
  browsers: number;
  removed: number;
  /** The phones Apple and Google answered about, and what the run says of their keys. */
  devices: number;
  apns: string;
  fcm: string;
}> {
  const secret = sql("select cron_secret from public.push_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/push-notify`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { sent: number; failed: number; browsers: number; removed: number };
}

/**
 * A page that can subscribe (docs/push.md): the service worker on (development:
 * localStorage), notifications allowed, and PushManager answering with the push
 * service stand-in's «browser» — Chromium from Playwright has no push service
 * of its own (subscribe needs Google's).
 */
export async function withMockPush(context: BrowserContext, page: Page, browser: MockPushBrowser) {
  await context.grantPermissions(["notifications"], { origin: APP_URL });
  await page.addInitScript((m) => {
    localStorage.setItem("tourricon:sw", "on");
    // The headless shell Playwright runs by default has no notification UI: the
    // page reads «denied» there even with the permission granted.
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Notification.requestPermission = async () => "granted";
    const sub = () => ({
      endpoint: m.endpoint,
      expirationTime: null,
      options: { userVisibleOnly: true },
      getKey: () => null,
      toJSON: () => ({
        endpoint: m.endpoint,
        expirationTime: null,
        keys: { p256dh: m.p256dh, auth: m.auth },
      }),
      unsubscribe: async () => {
        localStorage.removeItem("e2e:push-subscribed");
        return true;
      },
    });
    PushManager.prototype.subscribe = async function () {
      localStorage.setItem("e2e:push-subscribed", "1");
      return sub() as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function () {
      return (localStorage.getItem("e2e:push-subscribed")
        ? sub()
        : null) as unknown as PushSubscription;
    };
  }, browser);
}

/** A traveller with a complete profile (a booking needs one), straight in the database. */
export function newTraveller(email: string, username: string, name = "Тест") {
  sql(`insert into auth.users (email, encrypted_password, raw_user_meta_data, email_confirmed_at)
       values ('${email}', '${PASSWORD}', '{"name": "${name}"}', now())`);
  completeProfileSql(email, username);
  return email;
}

/**
 * The traveller has already seen their XP congratulations (docs/xp.md,
 * «Поздравление»): a spec about something else signs in without the dialog
 * over the page. By e-mail, straight in the database.
 */
export function markXpSeen(email: string) {
  sql(`update public.xp_events e set seen_at = now()
       from auth.users u
       where u.email = '${email}' and e.user_id = u.id and e.seen_at is null`);
}

/* ---------------- «Вход через Apple» (docs/apple-sign-in.md) ---------------- */

/** The iOS app's bundle id: the audience of Apple's identity token. */
export const APPLE_BUNDLE_ID = "com.tourricon.app";

export type AppleSession = {
  access_token: string;
  refresh_token: string;
  user: { id: string; email: string };
};

/**
 * What the iOS app does after Apple's sheet: hands Apple's identity token and
 * the nonce to Supabase Auth (signInWithIdToken). The token is the stand-in's:
 * unsigned, with the claims Apple puts in — never a name. `aud` and `nonce`
 * can be spoiled to see the sign-in refused.
 */
export async function appleSession(account: {
  sub: string;
  email: string;
  aud?: string;
  tokenNonce?: string;
}): Promise<{ status: number; session: AppleSession | null }> {
  const nonce = randomUUID();
  const claims = {
    iss: "https://appleid.apple.com",
    aud: account.aud ?? APPLE_BUNDLE_ID,
    sub: account.sub,
    email: account.email,
    email_verified: true,
    is_private_email: /@privaterelay\.appleid\.com$/.test(account.email),
    nonce: account.tokenNonce ?? createHash("sha256").update(nonce).digest("hex"),
  };
  const token = ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "e2e"].join(".");
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=id_token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ provider: "apple", id_token: token, nonce }),
  });
  return { status: res.status, session: res.ok ? ((await res.json()) as AppleSession) : null };
}

/**
 * The page with that session, as a page of the site opened inside the app has
 * it: the site itself has no «Войти через Apple» button.
 */
export async function useSession(page: Page, session: AppleSession, path = "/account") {
  await open(page, "/login");
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
    // supabase-js: «sb-<the first label of the project's host>-auth-token».
    key: `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`,
    value: JSON.stringify(session),
  });
  await open(page, path);
}

/** Calls a database function with a session's token, outside the browser. */
export async function rpcWith(token: string, fn: string, args: Record<string, unknown>) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(args),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
}

/** The app hands apple-auth the authorization code Apple gave it with the identity token. */
export async function appleStore(token: string | null, code: string) {
  const res = await fetch(`${SUPABASE_URL}/functions/v1/apple-auth/store`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ code }),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as { error?: string } };
}

/** Runs apple-auth's revocation once, as the cron does (its secret from the database). */
export async function runAppleRevoke(): Promise<{ revoked: number; failed: number }> {
  const secret = sql("select cron_secret from public.apple_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/apple-auth/revoke`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { revoked: number; failed: number };
}

/** The stand-in for Apple's token endpoints: what it issued and revoked; `fail` — it answers 500. */
export async function appleEndpoints(set?: { fail?: boolean; reset?: boolean }) {
  const res = await fetch(`${SUPABASE_URL}/e2e/apple`, {
    method: set ? "POST" : "GET",
    ...(set ? { body: JSON.stringify(set) } : {}),
  });
  return (await res.json()) as { issued: string[]; revoked: string[]; fail: boolean };
}

/**
 * The page is as wide as the screen: nothing sticks out sideways. The site's
 * wrapper clips what overflows (overflow-x-clip), so the document never grows
 * wider and its scrollWidth would not tell: each element of the page is
 * measured instead. Something wider than the screen is fine only inside its
 * own scrolling or clipping box (a strip of tabs, a wide table's scroller).
 */
export async function expectNoSideScroll(page: Page, path: string) {
  // Wait for the page itself, not the bar: its heading is there.
  await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible();
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, `${path} scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
  const sticking = await page.evaluate(() => {
    const main = document.getElementById("main")!;
    const width = document.documentElement.clientWidth;
    const contained = (el: Element) => {
      for (let a: Element | null = el; a && a !== main; a = a.parentElement) {
        const css = getComputedStyle(a);
        // A picture clips itself: what counts is the box it stands in.
        if (a !== el && ["auto", "scroll", "hidden", "clip"].includes(css.overflowX)) return true;
        if (css.clipPath !== "none" || css.position === "fixed") return true;
      }
      return false;
    };
    const out: string[] = [];
    for (const el of Array.from(main.querySelectorAll("*"))) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      if (r.right <= width + 1 && r.left >= -1) continue;
      if (contained(el)) continue;
      const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}`;
      out.push(
        `${name} «${(el.textContent ?? "").trim().slice(0, 30)}» ${Math.round(r.left)}…${Math.round(r.right)}`,
      );
      if (out.length >= 5) break;
    }
    return out;
  });
  // Soft: one run lists every page that does not fit, not only the first.
  expect.soft(sticking, `${path}: sticks out of the screen`).toEqual([]);
}
