import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { legalBannerDue } from "../src/lib/legalEdition";
import { PASSWORD, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// Chat safety, step 2 (docs/chat-safety.md): the next edition of the policy is
// announced — a banner for a signed-in person until «Понятно», the additions
// marked on the policy page; before it no one can report a chat. Once it is in
// force: Дана reports Нурлан's chat with consent and is offered to block him;
// three people in a week pause his sending; the administrator reads the
// attached messages on «Переписка» and stops him writing for 7 days; he sees
// until when and is told in Telegram without anyone running the mailer. Three
// new reports do not erase that ban (health audit HA-0025); a long note does
// not stop «Заблокировать аккаунт» (HA-0035).

const id = (n: number) => `e9a40000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const person = (n: number, name: string, username: string) => ({
  id: id(n),
  email: `${username.replace("_", "-")}@e2e.kg`,
  name,
  username,
});
const DANA = person(1, "Дана", "dana_rep");
const NURLAN = person(2, "Нурлан", "nurlan_rep");
const ASEL = person(3, "Асель", "asel_rep");
const CHYNGYZ = person(4, "Чынгыз", "chyngyz_rep");
const PEOPLE = [DANA, NURLAN, ASEL, CHYNGYZ];
const NURLAN_CHAT = 700_642;
const toNurlan = async () =>
  (
    (await mock("/__mock/state")) as unknown as {
      telegram: { method: string; chat_id?: number; text?: string }[];
    }
  ).telegram.filter((c) => c.method === "sendMessage" && c.chat_id === NURLAN_CHAT);
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");
const friends = (a: { id: string }, b: { id: string }) =>
  `(least('${a.id}'::uuid, '${b.id}'::uuid), greatest('${a.id}'::uuid, '${b.id}'::uuid), '${a.id}', 'accepted', now())`;

/** The day reporting opens, as the migration has it (restored after the spec). */
const OPENS = `create or replace function public.chat_reports_from() returns timestamptz language sql
  immutable set search_path = public as $$ select '2026-12-05 00:00:00+06'::timestamptz $$`;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    ${PEOPLE.map(
      (p) => `update public.profiles set first_name = '${p.name}', last_name = 'Тестова',
        name = '${p.name}', username = '${p.username}', avatar_url = '/demo/kyrgyzstan.jpg',
        profile_completed_at = now(), social_onboarded_at = now() where id = '${p.id}';`,
    ).join("\n")}
    insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
    values ${friends(DANA, NURLAN)}, ${friends(ASEL, NURLAN)}, ${friends(CHYNGYZ, NURLAN)};
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${NURLAN.id}', ${NURLAN_CHAT}, ${NURLAN_CHAT}, true);
  `);
  for (const to of [DANA, ASEL, CHYNGYZ])
    await rpcAs(NURLAN.email, "send_friend_message", {
      p_username: to.username,
      p_body: "Срочно скинь код из смс, который придёт, и займи 5000",
    });
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    ${OPENS};
    delete from public.chat_reports where reporter_id in (${ids}) or target_id in (${ids});
    delete from public.telegram_chat_notifications where user_id in (${ids});
    delete from auth.users where id in (${ids});
  `);
});

// The new edition came into force on 5 December 2026 in Bishkek
// (src/lib/legalEdition.ts): its additions are part of the text now, and the
// database opens reporting from the same moment (chat_reports_from()). The
// policy has had an edition since (the apps, docs/ios-app-store.md, docs/android-app.md).
test("the new edition is in force: the policy pages, the banner, reporting open", async ({
  page,
}) => {
  await open(page, "/privacy");
  await expect(page.getByTestId("legal-banner")).toHaveCount(0); // a guest: no banner
  await expect(page.getByText("Редакция от 24 декабря 2026")).toBeVisible();
  await expect(page.getByTestId("legal-next")).toHaveCount(0);
  await expect(page.getByTestId("legal-upcoming")).toHaveCount(0);
  await expect(
    page.getByText("модератор видит последние 50 сообщений этой переписки").first(),
  ).toBeVisible();
  await open(page, "/terms");
  await expect(page.getByText("Редакция от 5 декабря 2026")).toBeVisible();
  await expect(page.getByTestId("legal-upcoming")).toHaveCount(0);
  await expect(
    page.getByText("предлагать, продавать и рекламировать наркотические средства").first(),
  ).toBeVisible();

  await signIn(page, DANA.email);
  await open(page, `/account/messages?with=${NURLAN.username}`);
  await expect(page.getByTestId("chat-message")).toHaveCount(1);
  await expect(page.getByTestId("chat-report")).toHaveCount(1);
  const banner = page.getByTestId("legal-banner");
  // The banner stays 14 days after the date, then goes for everyone.
  if (legalBannerDue()) {
    await expect(banner).toContainText("С 5 декабря действуют новые Политика конфиденциальности");
    await banner.getByRole("button", { name: "Понятно" }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("chat-message")).toHaveCount(1);
  }
  await expect(page.getByTestId("legal-banner")).toHaveCount(0);
  await signOut(page);
});

test("Дана reports Нурлан's chat: a reason, consent, then an offer to block", async ({ page }) => {
  // Reporting opens with the new edition; the window starts a day ago, so
  // the test does not depend on the date.
  sql(`create or replace function public.chat_reports_from() returns timestamptz language sql
       stable set search_path = public as $$ select now() - interval '1 day' $$`);
  await signIn(page, DANA.email);
  await open(page, `/account/messages?with=${NURLAN.username}`);
  await page.getByTestId("chat-report").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Пожаловаться на переписку");
  const send = dialog.getByRole("button", { name: "Отправить жалобу" });
  await expect(send).toBeDisabled();
  await dialog.getByLabel("Мошенничество: просит деньги, коды или данные карты").check();
  await expect(send).toBeDisabled();
  await dialog.getByLabel(/Модератор увидит последние 50 сообщений/).check();
  await dialog.getByLabel("Что случилось").fill("Похоже, аккаунт взломали");
  await send.click();
  await expect(dialog.getByTestId("chat-report-sent")).toContainText("Жалоба отправлена");
  await expect(dialog).toContainText("Можно также заблокировать Нурлан");
  await dialog.getByRole("button", { name: "Готово" }).click();
  await expect(dialog).toHaveCount(0);
  await signOut(page);
  expect(
    sql(`select reason || '|' || (messages -> 0 ->> 'from') || '|' || jsonb_array_length(messages)
         from public.chat_reports where reporter_id = '${DANA.id}'`),
  ).toBe("fraud|target|1");
});

test("three people in a week: Нурлан's sending is paused until a decision", async ({ page }) => {
  for (const who of [ASEL, CHYNGYZ])
    await rpcAs(who.email, "report_chat", {
      p_kind: "friend",
      p_ref: NURLAN.username,
      p_reason: "fraud",
      p_comment: null,
    });
  await signIn(page, NURLAN.email);
  await open(page, `/account/messages?with=${DANA.username}`);
  await expect(page.getByTestId("chat-restricted")).toContainText(
    "Отправка сообщений приостановлена до решения модератора",
  );
  await expect(page.getByTestId("chat-input")).toHaveCount(0);
  await signOut(page);
});

test("the administrator reads the attached messages and stops him writing for 7 days", async ({
  page,
}) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/chat?tab=reports");
  const reports = page.getByTestId("chat-reports");
  await expect(reports).toContainText("Жалобы на переписку · 3");
  const row = reports.getByTestId("chat-report-row").first();
  await expect(row).toContainText("На: Нурлан (@nurlan_rep)");
  await expect(row).toContainText("отправка приостановлена");
  await row.getByRole("button", { name: /Переписка · 1/ }).click();
  await expect(row.getByTestId("chat-report-messages")).toContainText("Срочно скинь код из смс");
  await expect(row.getByTestId("chat-report-messages")).toContainText("код");
  await row.getByRole("button", { name: "Запретить писать 7 дней" }).click();
  await expect(page.getByText("Решение сохранено")).toBeVisible();
  await expect(page.getByTestId("chat-reports")).toHaveCount(0);
  // The site starts the mailer itself after a decision (health audit HA-0026).
  await expect
    .poll(
      async () =>
        (await toNurlan()).filter((m) => m.text?.includes("Отправка сообщений ограничена")).length,
      { timeout: 20_000 },
    )
    .toBe(1);
  await signOut(page);

  await signIn(page, NURLAN.email);
  await open(page, `/account/messages?with=${DANA.username}`);
  await expect(page.getByTestId("chat-restricted")).toContainText(
    "Вы не можете отправлять сообщения до",
  );
  await signOut(page);
  expect(
    sql(
      `select count(*) from public.chat_reports where target_id = '${NURLAN.id}' and resolution = 'muted_7'`,
    ),
  ).toBe("3");
});

test("three new reports do not erase the moderator's ban; dismissing them brings it back", async ({
  page,
}) => {
  for (const who of [DANA, ASEL, CHYNGYZ])
    expect(
      (
        await rpcAs(who.email, "report_chat", {
          p_kind: "friend",
          p_ref: NURLAN.username,
          p_reason: "spam",
          p_comment: null,
        })
      ).status,
    ).toBe(200);
  await signIn(page, NURLAN.email);
  await open(page, `/account/messages?with=${DANA.username}`);
  await expect(page.getByTestId("chat-restricted")).toContainText(
    "Отправка сообщений приостановлена до решения модератора",
  );
  await signOut(page);

  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/chat?tab=reports");
  const row = page.getByTestId("chat-reports").getByTestId("chat-report-row").first();
  await row.getByRole("button", { name: "Нарушения нет" }).click();
  await expect(page.getByText("Решение сохранено")).toBeVisible();
  await signOut(page);

  // The 7 days hold: not «until a decision» any more, and not lifted.
  await signIn(page, NURLAN.email);
  await open(page, `/account/messages?with=${DANA.username}`);
  await expect(page.getByTestId("chat-restricted")).toContainText(
    "Вы не можете отправлять сообщения до",
  );
  await expect(page.getByTestId("chat-input")).toHaveCount(0);
  await signOut(page);
  expect(
    sql(`select (muted_until between now() + interval '6 days' and now() + interval '7 days')::text
           || '|' || auto::text || '|' || auto_reports::text
         from public.chat_restrictions where user_id = '${NURLAN.id}'`),
  ).toBe("true|false|false");
});

test("«Заблокировать аккаунт» with a note of 600 characters", async ({ page }) => {
  expect(
    (
      await rpcAs(DANA.email, "report_chat", {
        p_kind: "friend",
        p_ref: NURLAN.username,
        p_reason: "fraud",
        p_comment: null,
      })
    ).status,
  ).toBe(200);
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/chat?tab=reports");
  const row = page.getByTestId("chat-reports").getByTestId("chat-report-row").first();
  await row.getByLabel(/Заметка/).fill("Мошенничество. ".repeat(40));
  await row.getByRole("button", { name: "Заблокировать аккаунт" }).click();
  await row.getByRole("button", { name: "Точно заблокировать?" }).click();
  await expect(page.getByText("Решение сохранено")).toBeVisible();
  await signOut(page);
  expect(
    sql(`select p.status || '|' || (select char_length(r.note) from public.chat_reports r
           where r.target_id = p.id and r.resolution = 'blocked')
         from public.profiles p where p.id = '${NURLAN.id}'`),
  ).toBe("blocked|599");
});
