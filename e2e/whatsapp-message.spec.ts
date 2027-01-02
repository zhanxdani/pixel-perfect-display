import { createHmac } from "node:crypto";
import { devices, expect, test, type Page } from "@playwright/test";
import { extractCode } from "../supabase/functions/whatsapp-auth/code";
import { mock } from "./support/esim";
import { PASSWORD, SUPABASE_URL, open, signIn, sql } from "./support/helpers";

// Signing in with WhatsApp by messaging us (docs/whatsapp.md, «Вход
// сообщением»): the site shows a one-time code and a wa.me link (a QR code on
// the desktop); a signed fake webhook delivers the message as Meta would; the
// page, polling, signs the person in. A new number and a BSUID-only newcomer
// make accounts; an edited message still carries the code; a wrong signature
// is refused; the handshake answers the challenge; an old code is said to be
// old; an admin cannot come in this way; linking from the profile and the
// refusal of another account's number; the fallback to the code. Nothing is
// sent back — the Cloud API stand-in sees read receipts only.

const { defaultBrowserType: _b, ...IPHONE } = devices["iPhone 15"];

const NEW_PHONE = "996555778001";
const LINKED_PHONE = "996555778002";
const OTHER_PHONE = "996555778003";
const ADMIN_PHONE = "996555778004";
const BSUID = "US.13491208655302741918";
const EMAIL_USER = { id: "e9f00000-0000-0000-0000-000000000011", email: "wam-link@e2e.kg" };
const OTHER = { id: "e9f00000-0000-0000-0000-000000000012", email: "wam-other@e2e.kg" };
const ADMIN_ID = "e0000000-0000-0000-0000-000000000001";
const APP_SECRET = "e2e-wa-app-secret";
const VERIFY_TOKEN = "e2e-wa-verify-token-0123456789abcdef";
const WEBHOOK = `${SUPABASE_URL}/functions/v1/whatsapp-auth/webhook`;
const SHOTS = process.env["E2E_SHOTS"];

let wamid = 0;

/** One inbound message as Meta posts it: from a number, a BSUID, or both. */
function inbound(text: string, sender: { phone?: string; bsuid?: string }) {
  const message: Record<string, unknown> = {
    id: `wamid.e2e.${++wamid}`,
    timestamp: String(Math.floor(Date.now() / 1000)),
    type: "text",
    text: { body: text },
  };
  const contact: Record<string, unknown> = { profile: { name: "Тест" } };
  if (sender.phone) {
    message["from"] = sender.phone;
    contact["wa_id"] = sender.phone;
  } else if (sender.bsuid) {
    message["from"] = sender.bsuid;
  }
  if (sender.bsuid) {
    message["user_id"] = sender.bsuid;
    contact["user_id"] = sender.bsuid;
  }
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "1234567890",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "996505900800", phone_number_id: "109876543210" },
              contacts: [contact],
              messages: [message],
            },
          },
        ],
      },
    ],
  };
}

/** The webhook, signed with the app secret as Meta signs it. */
async function webhook(event: unknown, secret = APP_SECRET) {
  const body = JSON.stringify(event);
  const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
  return fetch(WEBHOOK, {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": signature },
    body,
  });
}

/** The person sends the prefilled message from this sender. */
const sendCode = (code: string, sender: { phone?: string; bsuid?: string }, text?: string) =>
  webhook(
    inbound(
      text ??
        `Вход на Tourricon: ${code}\nНе отправляйте это сообщение, если вас об этом попросили.`,
      sender,
    ),
  );

/** Opens «Войти через WhatsApp» on /login and waits for the code. */
async function openMessageStep(page: Page, path = "/login") {
  await open(page, path);
  await page.getByRole("button", { name: /Войти через WhatsApp|Продолжить с WhatsApp/ }).click();
  const step = page.getByTestId("whatsapp-message");
  await expect(step.getByTestId("whatsapp-message-code")).toHaveText(
    /^TR-[0-9A-Z]{4}-[0-9A-Z]{4}$/,
  );
  return step;
}

const codeOf = (step: ReturnType<Page["getByTestId"]>) =>
  step.getByTestId("whatsapp-message-code").innerText();

const cleanup = () =>
  sql(`
    delete from public.whatsapp_login_requests;
    delete from public.telegram_notifications where kind = 'whatsapp_login';
    delete from public.whatsapp_accounts where phone like '+996555778%' or bsuid = '${BSUID}'
      or user_id = '${ADMIN_ID}';
    delete from public.telegram_accounts where telegram_id = 9900778;
    delete from auth.users where email like 'wa996555778%@users.tourricon.app'
      or email like 'wa-us-%@users.tourricon.app'
      or id in ('${EMAIL_USER.id}', '${OTHER.id}');
  `);

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  cleanup();
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${EMAIL_USER.id}', '${EMAIL_USER.email}', '${PASSWORD}', '{"name": "Жылдыз Асанова"}', now(), now() - interval '30 days'),
      ('${OTHER.id}', '${OTHER.email}', '${PASSWORD}', '{"name": "Другой"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Жылдыз', last_name = 'Асанова', username = 'zhyldyz_wam',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${EMAIL_USER.id}';
    insert into public.whatsapp_accounts (user_id, phone) values
      ('${OTHER.id}', '+${OTHER_PHONE}'), ('${ADMIN_ID}', '+${ADMIN_PHONE}');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(cleanup);

test("the handshake: the verify token answers the challenge, another token is refused", async () => {
  const ok = await fetch(
    `${WEBHOOK}?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=1158201444`,
  );
  expect(ok.status).toBe(200);
  expect(await ok.text()).toBe("1158201444");
  const bad = await fetch(`${WEBHOOK}?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1`);
  expect(bad.status).toBe(403);
  const health = (await (
    await fetch(`${SUPABASE_URL}/functions/v1/whatsapp-auth/health`)
  ).json()) as Record<string, unknown>;
  expect(health).toEqual({ ok: true, configured: true, message_login: true, code_login: true });
});

test("the code is read out of the message, also when it begins with TR itself", () => {
  const read = (code: string) => extractCode(`Вход на Tourricon: ${code}\nНе отправляйте это`);
  expect(read("TR-7KQ4-M2XD")).toBe("7KQ4M2XD");
  expect(read("TR-TR6V-1S4F")).toBe("TR6V1S4F");
  expect(read("TR-TRTR-TRTR")).toBe("TRTRTRTR");
  // Typed by hand: no dashes, small letters, O for 0 and l for 1.
  expect(read("tr tr6vls4f")).toBe("TR6V1S4F");
  expect(read("TR-TR6V-1S4")).toBeNull();
});

test.describe("a phone", () => {
  test.use(IPHONE);

  test("a new number: «Открыть WhatsApp», the message, an account and the profile form", async ({
    page,
  }) => {
    const step = await openMessageStep(page);
    const button = step.getByTestId("whatsapp-open");
    await expect(button).toHaveText("Открыть WhatsApp");
    const code = await codeOf(step);
    expect(await button.getAttribute("href")).toBe(
      `https://wa.me/996505900800?text=${encodeURIComponent(`Вход на Tourricon: ${code}\nНе отправляйте это сообщение, если вас об этом попросили.`)}`,
    );
    await expect(step).toContainText("Отправьте сообщение с этим кодом — и вернитесь сюда.");
    await expect(step).toContainText(/Ждём ваше сообщение… · код действует ещё \d+:\d\d/);
    await expect(step.getByTestId("whatsapp-qr")).toHaveCount(0);
    if (SHOTS) {
      await step.locator("..").screenshot({ path: `${SHOTS}/whatsapp-message-mobile.png` });
    }

    const res = await sendCode(code, { phone: NEW_PHONE });
    expect(res.status).toBe(200);
    // A new account has no name or photo: the profile form first.
    await expect(page).toHaveURL(/\/account\/complete/, { timeout: 10_000 });
    expect(
      sql(`select u.email || ' · ' || p.phone || ' · ' || coalesce(a.bsuid, '-') from public.whatsapp_accounts a
        join auth.users u on u.id = a.user_id join public.profiles p on p.id = a.user_id
        where a.phone = '+${NEW_PHONE}'`),
    ).toBe(`wa${NEW_PHONE}@users.tourricon.app · +${NEW_PHONE} · -`);
    expect(
      sql(`select status from public.whatsapp_login_requests where phone = '+${NEW_PHONE}'`),
    ).toBe("consumed");
  });

  test("the same number, an edited message: the same account; the Telegram chat is told", async ({
    page,
  }) => {
    // The account got a Telegram chat meanwhile.
    sql(`insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
      select user_id, 9900778, 9900778, true from public.whatsapp_accounts where phone = '+${NEW_PHONE}'`);
    const step = await openMessageStep(page);
    const code = await codeOf(step);
    await sendCode(code, { phone: NEW_PHONE }, `привет, вот мой код ${code.toLowerCase()} спасибо`);
    await expect(page).toHaveURL(/\/account\/complete/, { timeout: 10_000 });
    expect(
      sql(`select count(*) from auth.users where email = 'wa${NEW_PHONE}@users.tourricon.app'`),
    ).toBe("1");
    expect(
      sql(`select n.kind || ' · ' || n.chat_id || ' · ' || n.lang from public.telegram_notifications n
        join public.whatsapp_accounts a on a.user_id = n.user_id
        where a.phone = '+${NEW_PHONE}' and n.kind = 'whatsapp_login'`),
    ).toBe("whatsapp_login · 9900778 · ru");
  });

  test("a WhatsApp username without a number: an account by the BSUID", async ({ page }) => {
    const step = await openMessageStep(page);
    const code = await codeOf(step);
    await sendCode(code, { bsuid: BSUID });
    await expect(page).toHaveURL(/\/account\/complete/, { timeout: 10_000 });
    expect(
      sql(`select u.email || ' · ' || coalesce(a.phone, '-') || ' · ' || coalesce(p.phone, '-')
        from public.whatsapp_accounts a
        join auth.users u on u.id = a.user_id join public.profiles p on p.id = a.user_id
        where a.bsuid = '${BSUID}'`),
    ).toBe("wa-us-13491208655302741918@users.tourricon.app · - · -");
    // The profile shows the link without a number.
    await open(page, "/account/profile");
    await expect(page.getByTestId("whatsapp-section").locator("..")).toContainText(
      "WhatsApp подключён (номер скрыт настройками WhatsApp).",
    );
  });

  test("the number and the BSUID together: the same account, the BSUID remembered", async ({
    page,
  }) => {
    const step = await openMessageStep(page);
    const code = await codeOf(step);
    await sendCode(code, { phone: NEW_PHONE, bsuid: "US.10000000000000000001" });
    await expect(page).toHaveURL(/\/account\/complete/, { timeout: 10_000 });
    expect(sql(`select bsuid from public.whatsapp_accounts where phone = '+${NEW_PHONE}'`)).toBe(
      "US.10000000000000000001",
    );
    expect(sql(`select count(*) from auth.users where email like 'wa996555778%'`)).toBe("1");
  });
});

test("a wrong signature: refused, nothing happens", async ({ page }) => {
  const step = await openMessageStep(page);
  const code = await codeOf(step);
  const res = await sendCode(code, { phone: NEW_PHONE });
  expect(res.status).toBe(200);
  const forged = await webhook(
    inbound(`Вход на Tourricon: ${code}`, { phone: NEW_PHONE }),
    "guess",
  );
  expect(forged.status).toBe(401);
  const unsigned = await fetch(WEBHOOK, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(inbound(`Вход на Tourricon: ${code}`, { phone: NEW_PHONE })),
  });
  expect(unsigned.status).toBe(401);
  // The first, signed message already did its work; the forgeries changed nothing more.
  await expect(page).toHaveURL(/\/account\/complete/, { timeout: 10_000 });
});

test("a wrong signature before any message: the page keeps waiting", async ({ page }) => {
  const step = await openMessageStep(page);
  const code = await codeOf(step);
  const forged = await webhook(
    inbound(`Вход на Tourricon: ${code}`, { phone: NEW_PHONE }),
    "guess",
  );
  expect(forged.status).toBe(401);
  await page.waitForTimeout(3000);
  await expect(step).toContainText("Ждём ваше сообщение…");
  expect(
    sql(`select status from public.whatsapp_login_requests order by created_at desc limit 1`),
  ).toBe("pending");
});

test("the desktop: the QR code did not load — the code and WhatsApp Web are there", async ({
  page,
}) => {
  let asked = 0;
  await page.route(/\/components\/QrCode\.tsx/, (r) => {
    asked++;
    return r.abort("internetdisconnected");
  });
  const step = await openMessageStep(page);
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.waitForTimeout(1_500);
  await expect(page.getByText("Страница не загрузилась")).toHaveCount(0);
  await expect(step.getByTestId("whatsapp-message-code")).toHaveText(/^TR-/);
  await expect(step.getByRole("link", { name: "Открыть WhatsApp Web" })).toBeVisible();
  await expect(step.getByTestId("whatsapp-qr")).toHaveCount(0);
});

test("the desktop: the QR code, WhatsApp Web, the code to copy; an old code; a new one", async ({
  page,
}) => {
  const step = await openMessageStep(page);
  await expect(step.getByTestId("whatsapp-qr")).toBeVisible();
  await expect(step).toContainText("Отсканируйте камерой телефона и отправьте сообщение.");
  const code = await codeOf(step);
  const web = step.getByRole("link", { name: "Открыть WhatsApp Web" });
  expect(await web.getAttribute("href")).toContain(`https://wa.me/996505900800?text=`);
  expect(decodeURIComponent((await web.getAttribute("href"))!)).toContain(code);
  expect(await web.getAttribute("target")).toBe("_blank");
  await expect(step.getByTestId("whatsapp-open")).toHaveCount(0);
  await expect(step.getByRole("button", { name: "Скопировать сообщение" })).toBeVisible();
  if (SHOTS) {
    await step.locator("..").screenshot({ path: `${SHOTS}/whatsapp-message-desktop.png` });
  }

  // Ten minutes passed.
  sql(`update public.whatsapp_login_requests set expires_at = now() - interval '1 second'
    where id = (select id from public.whatsapp_login_requests where status = 'pending' order by created_at desc limit 1)`);
  await expect(step).toContainText("Код устарел.", { timeout: 10_000 });
  // …and the message, if sent now, does nothing.
  await sendCode(code, { phone: NEW_PHONE });
  await page.waitForTimeout(1500);
  await expect(page).toHaveURL(/\/login/);
  await step.getByRole("button", { name: "Получить новый" }).click();
  await expect(step.getByTestId("whatsapp-message-code")).not.toHaveText(code);
  await expect(step).toContainText("Ждём ваше сообщение…");
});

test("an administrator cannot come in by a message", async ({ page }) => {
  const step = await openMessageStep(page);
  const code = await codeOf(step);
  await sendCode(code, { phone: ADMIN_PHONE });
  await expect(step.getByRole("alert")).toContainText(
    "Для этого аккаунта вход через сообщение недоступен — войдите по email, Google или Telegram.",
    { timeout: 10_000 },
  );
  await expect(page).toHaveURL(/\/login/);
  expect(
    sql(
      `select status || ':' || refuse_reason from public.whatsapp_login_requests where phone = '+${ADMIN_PHONE}'`,
    ),
  ).toBe("refused:privileged_account");
  expect(
    sql(
      `select count(*) from public.whatsapp_accounts where user_id = '${ADMIN_ID}' and last_login_at is not null`,
    ),
  ).toBe("0");
});

test("the fallback: «Получить код по номеру» opens the code flow, and the way back", async ({
  page,
}) => {
  const step = await openMessageStep(page);
  await step.getByRole("button", { name: "Не получается? Получить код по номеру" }).click();
  const form = page.getByTestId("whatsapp-phone");
  await expect(form.getByLabel("Номер WhatsApp")).toBeVisible();
  await expect(form.getByRole("button", { name: "Получить код" })).toBeVisible();
  await form.getByRole("button", { name: "← Войти сообщением" }).click();
  await expect(page.getByTestId("whatsapp-message-code")).toHaveText(/^TR-/);
});

test("the profile: another account's number is refused, one's own is linked", async ({ page }) => {
  await signIn(page, EMAIL_USER.email);
  await open(page, "/account/profile");
  const section = page.getByTestId("whatsapp-section").locator("..");
  await section.getByRole("button", { name: "Привязать WhatsApp" }).click();
  const step = section.getByTestId("whatsapp-message");
  await expect(step).toContainText("Отправьте нам сообщение в WhatsApp — и номер привяжется.");
  await expect(step.getByTestId("whatsapp-message-code")).toHaveText(/^TR-/);
  let code = await codeOf(step);
  const web = step.getByRole("link", { name: "Открыть WhatsApp Web" });
  expect(decodeURIComponent((await web.getAttribute("href"))!)).toContain(
    `Подключение WhatsApp к Tourricon: ${code}`,
  );
  if (SHOTS) {
    await expect(step.getByTestId("whatsapp-qr")).toBeVisible();
    await section.screenshot({ path: `${SHOTS}/whatsapp-link-profile.png` });
  }

  await sendCode(code, { phone: OTHER_PHONE }, `Подключение WhatsApp к Tourricon: ${code}`);
  await expect(step.getByRole("alert")).toContainText(
    "Этот номер уже привязан к другому аккаунту.",
    { timeout: 10_000 },
  );
  expect(sql(`select user_id from public.whatsapp_accounts where phone = '+${OTHER_PHONE}'`)).toBe(
    OTHER.id,
  );

  await step.getByRole("button", { name: "Получить новый" }).click();
  await expect(step.getByTestId("whatsapp-message-code")).not.toHaveText(code);
  code = await codeOf(step);
  await sendCode(code, { phone: LINKED_PHONE }, `Подключение WhatsApp к Tourricon: ${code}`);
  await expect(section).toContainText("Привязан номер +996 555 778 002.", { timeout: 10_000 });
  expect(sql(`select user_id from public.whatsapp_accounts where phone = '+${LINKED_PHONE}'`)).toBe(
    EMAIL_USER.id,
  );
  expect(sql(`select phone from public.profiles where id = '${EMAIL_USER.id}'`)).toBe(
    `+${LINKED_PHONE}`,
  );
});

test("nothing is sent back: the Cloud API saw read receipts only", async () => {
  const sent = (
    (await mock("/__mock/state")) as unknown as {
      whatsapp: { status: string | null; type: string | null; messageId: string | null }[];
    }
  ).whatsapp;
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.filter((m) => m.status !== "read" || m.type !== null)).toEqual([]);
  expect(sent.every((m) => /^wamid\.e2e\.\d+$/.test(m.messageId ?? ""))).toBe(true);
});
