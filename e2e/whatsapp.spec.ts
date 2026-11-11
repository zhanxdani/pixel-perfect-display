import { expect, test, type Locator, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, signIn, sql } from "./support/helpers";

// Signing in with WhatsApp (docs/whatsapp.md) against the stand-in Cloud API
// (support/transitpay-mock.mjs keeps every message, the code in it): a new
// number makes an account and opens the profile form; a wrong code counts the
// tries; the same number comes back to the same account; WhatsApp refusing
// the message is said; a signed-in person links and unlinks a number; a
// number of another account is refused.
//
// The login is on only in a build with VITE_WHATSAPP_LOGIN=on (run.sh: on by
// default). E2E_WHATSAPP_LOGIN=off runs the site as it is in production now:
// the buttons say «in development», nothing is sent. The admin's setup page
// (/admin/whatsapp) is checked in both.
const LOGIN_ON = (process.env["E2E_WHATSAPP_LOGIN"] ?? "on") === "on";

const NEW = { typed: "0555 777 001", e164: "+996555777001" };
const LINKED = "+996555777002";
const UNDELIVERABLE = "+996 555 403 403";
const EMAIL_USER = { id: "e9f00000-0000-0000-0000-000000000001", email: "wa-link@e2e.kg" };
const OTHER = { id: "e9f00000-0000-0000-0000-000000000002", email: "wa-other@e2e.kg" };
const OTHER_PHONE = "+996555777003";

type Sent = {
  to: string;
  template: string;
  language: string;
  code: string | null;
  button: string | null;
};
const sentTo = async (digits: string) =>
  ((await mock("/__mock/state")) as unknown as { whatsapp: Sent[] }).whatsapp
    .filter((m) => m.to === digits)
    .at(-1);

/** A code may be asked again at once (the minute between codes is the database's rule). */
const forgetLastCode = (phone: string) =>
  sql(`update public.whatsapp_auth_codes set created_at = created_at - interval '2 minutes'
    where phone = '${phone}'`);

const cleanup = () =>
  sql(`
    delete from public.whatsapp_auth_codes where phone like '+996555%';
    delete from public.whatsapp_accounts where phone like '+996555777%';
    delete from auth.users where email like 'wa996555777%@users.tourricon.app'
      or id in ('${EMAIL_USER.id}', '${OTHER.id}');
  `);

/**
 * Taps a WhatsApp button until `shown` appears: on a cold dev server the first
 * tap can land before the page is hydrated (or vite reloads it once).
 */
async function tapUntil(button: Locator, shown: Locator) {
  await expect(async () => {
    if (!(await shown.isVisible())) await button.click();
    await expect(shown).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

const FALLBACK = "Не получается? Получить код по номеру";

/** The code flow is behind the message step (docs/whatsapp.md): «Не получается? Получить код по номеру». */
async function openWhatsApp(page: Page) {
  await open(page, "/login");
  const fallback = page.getByRole("button", { name: FALLBACK });
  await tapUntil(page.getByRole("button", { name: "Войти через WhatsApp" }), fallback);
  await fallback.click();
  return page.getByTestId("whatsapp-phone");
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  cleanup();
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${EMAIL_USER.id}', '${EMAIL_USER.email}', '${PASSWORD}', '{"name": "Жылдыз Асанова"}', now(), now() - interval '30 days'),
      ('${OTHER.id}', '${OTHER.email}', '${PASSWORD}', '{"name": "Другой"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Жылдыз', last_name = 'Асанова', username = 'zhyldyz_wa',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${EMAIL_USER.id}';
    insert into public.whatsapp_accounts (user_id, phone) values ('${OTHER.id}', '${OTHER_PHONE}');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(cleanup);

test("a new number: the code in WhatsApp, a wrong one counted, then an account and the profile form", async ({
  page,
}) => {
  test.skip(!LOGIN_ON, "the WhatsApp login is off in this run");
  const form = await openWhatsApp(page);
  await form.getByLabel("Номер WhatsApp").fill(NEW.typed);
  await form.getByRole("button", { name: "Получить код" }).click();
  const codeForm = page.getByTestId("whatsapp-code");
  await expect(codeForm).toContainText("Код отправлен в WhatsApp на номер +996 555 ••• 001.");
  await expect(codeForm).toContainText(/Новый код — через \d+ с/);

  const message = await sentTo(NEW.e164.slice(1));
  expect(message?.template).toBe("tourricon_code");
  expect(message?.language).toBe("ru");
  expect(message?.code).toMatch(/^\d{6}$/);
  // The «Copy code» button carries the same code.
  expect(message?.button).toBe(message?.code);

  const wrong = message!.code === "000000" ? "111111" : "000000";
  // The sixth digit sends the code by itself (InputOTP's onComplete); «Войти»
  // stays for a code typed after an error.
  await codeForm.getByLabel("Код из WhatsApp").fill(wrong);
  await expect(codeForm).toContainText("Неверный код. Осталось попыток: 4.");

  await codeForm.getByLabel("Код из WhatsApp").fill(message!.code!);
  // A new account has no name or photo: the profile form first.
  await expect(page).toHaveURL(/\/account\/complete/);
  expect(
    sql(`select u.email || ' · ' || p.phone from public.whatsapp_accounts a
      join auth.users u on u.id = a.user_id join public.profiles p on p.id = a.user_id
      where a.phone = '${NEW.e164}'`),
  ).toBe(`wa996555777001@users.tourricon.app · ${NEW.e164}`);
});

test("the same number again: the same account", async ({ page }) => {
  test.skip(!LOGIN_ON, "the WhatsApp login is off in this run");
  forgetLastCode(NEW.e164);
  const form = await openWhatsApp(page);
  await form.getByLabel("Номер WhatsApp").fill("+996 555 777 001");
  await form.getByRole("button", { name: "Получить код" }).click();
  const codeForm = page.getByTestId("whatsapp-code");
  await expect(codeForm).toBeVisible();
  const message = await sentTo(NEW.e164.slice(1));
  await codeForm.getByLabel("Код из WhatsApp").fill(message!.code!);
  await expect(page).toHaveURL(/\/account\/complete/);
  expect(
    sql(`select count(*) from auth.users where email = 'wa996555777001@users.tourricon.app'`),
  ).toBe("1");
});

test("WhatsApp refuses the message: the person is told", async ({ page }) => {
  test.skip(!LOGIN_ON, "the WhatsApp login is off in this run");
  const form = await openWhatsApp(page);
  await form.getByLabel("Номер WhatsApp").fill(UNDELIVERABLE);
  await form.getByRole("button", { name: "Получить код" }).click();
  await expect(form.getByRole("alert")).toContainText("Не удалось отправить код.");
  await expect(page.getByTestId("whatsapp-code")).toHaveCount(0);
});

test("a signed-in person links a number from the profile and unlinks it; another account's number is refused", async ({
  page,
}) => {
  test.skip(!LOGIN_ON, "the WhatsApp login is off in this run");
  await signIn(page, EMAIL_USER.email);
  await open(page, "/account/profile");
  const section = page.getByTestId("whatsapp-section").locator("..");
  const fallback = section.getByRole("button", { name: FALLBACK });
  await tapUntil(section.getByRole("button", { name: "Привязать WhatsApp" }), fallback);
  await fallback.click();

  // Another account's number: refused before any message.
  await section.getByLabel("Номер WhatsApp").fill(OTHER_PHONE);
  await section.getByRole("button", { name: "Получить код" }).click();
  await expect(section.getByRole("alert")).toContainText(
    "Этот номер уже привязан к другому аккаунту.",
  );
  expect(await sentTo(OTHER_PHONE.slice(1))).toBeUndefined();

  await section.getByLabel("Номер WhatsApp").fill(LINKED);
  await section.getByRole("button", { name: "Получить код" }).click();
  await expect(section.getByLabel("Код из WhatsApp")).toBeVisible();
  const message = await sentTo(LINKED.slice(1));
  // The sixth digit links the number by itself (InputOTP's onComplete).
  await section.getByLabel("Код из WhatsApp").fill(message!.code!);
  await expect(section).toContainText("Привязан номер +996 555 777 002.");
  expect(sql(`select user_id from public.whatsapp_accounts where phone = '${LINKED}'`)).toBe(
    EMAIL_USER.id,
  );

  // An email account may unlink it.
  await section.getByRole("button", { name: "Отвязать" }).click();
  await expect(section.getByRole("button", { name: "Привязать WhatsApp" })).toBeVisible();
  expect(sql(`select count(*) from public.whatsapp_accounts where phone = '${LINKED}'`)).toBe("0");
});

test("the login is off: the buttons say it is coming in the mobile app, nothing is sent", async ({
  page,
}) => {
  test.skip(LOGIN_ON, "the WhatsApp login is on in this run");
  await open(page, "/login");
  const button = page.getByRole("button", { name: /Войти через WhatsApp/ });
  await expect(button).toContainText("Скоро");
  await tapUntil(button, page.getByTestId("whatsapp-soon"));
  await expect(page.getByTestId("whatsapp-soon")).toContainText(
    "Вход через WhatsApp — в разработке. Он появится в мобильном приложении Tourricon",
  );
  await expect(page.getByTestId("whatsapp-phone")).toHaveCount(0);

  await open(page, "/register");
  await tapUntil(
    page.getByRole("button", { name: /Продолжить с WhatsApp/ }),
    page.getByTestId("whatsapp-soon"),
  );

  await signIn(page, EMAIL_USER.email);
  await open(page, "/account/profile");
  const section = page.getByTestId("whatsapp-section").locator("..");
  await expect(section).toContainText("Привязка номера WhatsApp — в разработке");
  await expect(section.getByRole("button", { name: "Привязать WhatsApp" })).toHaveCount(0);
  expect(((await mock("/__mock/state")) as unknown as { whatsapp: Sent[] }).whatsapp).toHaveLength(
    0,
  );
});

test("the admin's setup page: the steps, the live status, ticks kept in the browser", async ({
  page,
}) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/whatsapp");
  await expect(page.getByRole("heading", { level: 1, name: "Подключение WhatsApp" })).toBeVisible();

  const status = page.getByTestId("whatsapp-status");
  // The stand-in has the secrets of both ways in: the function answers and is set up.
  await expect(status).toContainText("Работает");
  await expect(status.getByText("Секреты заданы")).toHaveCount(2);
  await expect(status).toContainText(LOGIN_ON ? "Вход включён" : "Заглушка «В разработке»");

  const steps = page.getByTestId("whatsapp-step");
  await expect(steps).toHaveCount(9);
  await expect(steps.nth(3)).toContainText("WHATSAPP_APP_SECRET");
  await expect(
    steps.nth(5).getByRole("button", {
      name: /^Скопировать: http.*\/functions\/v1\/whatsapp-auth\/webhook$/,
    }),
  ).toBeVisible();
  await expect(
    steps.nth(8).getByRole("button", { name: "Скопировать: tourricon_code" }),
  ).toBeVisible();

  await expect(page.getByTestId("whatsapp-progress")).toHaveText("Сделано 0 из 9");
  await steps.nth(0).getByLabel("Сделано").check();
  await expect(page.getByTestId("whatsapp-progress")).toHaveText("Сделано 1 из 9");
  await page.reload();
  await expect(page.getByTestId("whatsapp-progress")).toHaveText("Сделано 1 из 9");
});
