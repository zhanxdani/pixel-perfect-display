import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, signIn, sql } from "./support/helpers";

// Signing in with WhatsApp (docs/whatsapp.md) against the stand-in Cloud API
// (support/transitpay-mock.mjs keeps every message, the code in it): a new
// number makes an account and opens the profile form; a wrong code counts the
// tries; the same number comes back to the same account; WhatsApp refusing
// the message is said; a signed-in person links and unlinks a number; a
// number of another account is refused.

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

/** The code flow is behind the message step (docs/whatsapp.md): «Не получается? Получить код по номеру». */
async function openWhatsApp(page: Page) {
  await open(page, "/login");
  await page.getByRole("button", { name: "Войти через WhatsApp" }).click();
  await page.getByRole("button", { name: "Не получается? Получить код по номеру" }).click();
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
  await codeForm.getByLabel("Код из WhatsApp").fill(wrong);
  await codeForm.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(codeForm).toContainText("Неверный код. Осталось попыток: 4.");

  await codeForm.getByLabel("Код из WhatsApp").fill(message!.code!);
  await codeForm.getByRole("button", { name: "Войти", exact: true }).click();
  // A new account has no name or photo: the profile form first.
  await expect(page).toHaveURL(/\/account\/complete/);
  expect(
    sql(`select u.email || ' · ' || p.phone from public.whatsapp_accounts a
      join auth.users u on u.id = a.user_id join public.profiles p on p.id = a.user_id
      where a.phone = '${NEW.e164}'`),
  ).toBe(`wa996555777001@users.tourricon.app · ${NEW.e164}`);
});

test("the same number again: the same account", async ({ page }) => {
  forgetLastCode(NEW.e164);
  const form = await openWhatsApp(page);
  await form.getByLabel("Номер WhatsApp").fill("+996 555 777 001");
  await form.getByRole("button", { name: "Получить код" }).click();
  const codeForm = page.getByTestId("whatsapp-code");
  await expect(codeForm).toBeVisible();
  const message = await sentTo(NEW.e164.slice(1));
  await codeForm.getByLabel("Код из WhatsApp").fill(message!.code!);
  await codeForm.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/\/account\/complete/);
  expect(
    sql(`select count(*) from auth.users where email = 'wa996555777001@users.tourricon.app'`),
  ).toBe("1");
});

test("WhatsApp refuses the message: the person is told", async ({ page }) => {
  const form = await openWhatsApp(page);
  await form.getByLabel("Номер WhatsApp").fill(UNDELIVERABLE);
  await form.getByRole("button", { name: "Получить код" }).click();
  await expect(form.getByRole("alert")).toContainText("Не удалось отправить код.");
  await expect(page.getByTestId("whatsapp-code")).toHaveCount(0);
});

test("a signed-in person links a number from the profile and unlinks it; another account's number is refused", async ({
  page,
}) => {
  await signIn(page, EMAIL_USER.email);
  await open(page, "/account/profile");
  const section = page.getByTestId("whatsapp-section").locator("..");
  await section.getByRole("button", { name: "Привязать WhatsApp" }).click();
  await section.getByRole("button", { name: "Не получается? Получить код по номеру" }).click();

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
  await section.getByLabel("Код из WhatsApp").fill(message!.code!);
  await section.getByRole("button", { name: "Привязать", exact: true }).click();
  await expect(section).toContainText("Привязан номер +996 555 777 002.");
  expect(sql(`select user_id from public.whatsapp_accounts where phone = '${LINKED}'`)).toBe(
    EMAIL_USER.id,
  );

  // An email account may unlink it.
  await section.getByRole("button", { name: "Отвязать" }).click();
  await expect(section.getByRole("button", { name: "Привязать WhatsApp" })).toBeVisible();
  expect(sql(`select count(*) from public.whatsapp_accounts where phone = '${LINKED}'`)).toBe("0");
});
