import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import {
  PASSWORD,
  completeProfileSql,
  open,
  runMailer,
  runNotify,
  signIn,
  sql,
} from "./support/helpers";

// Reminders about unanswered requests (docs/booking-emails.md, «Напоминания»):
// booking_nudges() — the hourly job — queues «Заявка ждёт ответа» 12 and 36
// hours after a request; telegram-notify writes it with «Подтвердить» /
// «Отклонить», booking-emails sends the email. The admin's filter «Без ответа
// > 24 ч» lists the old request, the overview counts those over 48 hours, and
// the organizer's cabinet shows the average time to answer.

const ORG = {
  id: "a3e00000-0000-0000-0000-000000000001",
  email: "nudge-org@e2e.kg",
  chat: 500_301,
};
const PROFILE = "a3e00000-0000-0000-0000-000000000011";
const TOUR = "a3e00000-0000-0000-0000-000000000021";
/** 13 hours old, 50 hours old, 1 hour old, answered after 3 hours. */
const B13 = "a3e00000-0000-0000-0000-0000000000b1";
const B50 = "a3e00000-0000-0000-0000-0000000000b2";
const FRESH = "a3e00000-0000-0000-0000-0000000000b3";
const ANSWERED = "a3e00000-0000-0000-0000-0000000000b4";
const IN_WEEK = "((now() at time zone 'Asia/Bishkek')::date + 7)";

type Button = { text: string; callback_data?: string; url?: string; web_app?: { url: string } };
type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: { inline_keyboard?: Button[][] };
};
const toOrganizer = async () =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === ORG.chat,
  );
const buttons = (c: Call) => (c.reply_markup?.inline_keyboard ?? []).flat();

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
    values ('${ORG.id}', '${ORG.email}', '${PASSWORD}', '{"name": "Нурлан", "initial_mode": "organizer"}', now());
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${ORG.id}', ${ORG.chat}, ${ORG.chat}, true);
    insert into public.organizer_profiles (id, user_id, display_name, type, slug)
    values ('${PROFILE}', '${ORG.id}', 'Жайлоо Трек', 'company', 'nudge-org');
    insert into public.tours (id, organizer_id, slug, title, price_kgs, duration_hours, format, status, published_at)
    values ('${TOUR}', '${PROFILE}', 'nudge-tour', 'Поход на Сон-Куль', 4000, 24, 'group', 'published', now());
    insert into public.bookings (id, tour_id, contact_name, contact_phone, desired_date, status, language, created_at)
    values ('${B13}', '${TOUR}', 'Асель Ждёт', '+996 700 301 013', ${IN_WEEK}, 'new', 'ru', now() - interval '13 hours'),
           ('${B50}', '${TOUR}', 'Бакыт Давно', '+996 700 301 050', ${IN_WEEK}, 'new', 'ru', now() - interval '50 hours'),
           ('${FRESH}', '${TOUR}', 'Чынара Свежая', '+996 700 301 001', ${IN_WEEK}, 'new', 'ru', now() - interval '1 hour'),
           ('${ANSWERED}', '${TOUR}', 'Данияр Ответ', '+996 700 301 003', ${IN_WEEK}, 'new', 'ru', now() - interval '3 hours');
    update public.bookings set status = 'accepted' where id = '${ANSWERED}';
    -- «Новая заявка» from the inserts is not what these tests are about.
    delete from public.telegram_notifications where user_id = '${ORG.id}';
    -- Nor are the letters another spec left: the mailer's answer counts all it sent.
    delete from public.booking_emails where id is not null;
  `);
  completeProfileSql(ORG.email, "nudge_org");
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_notifications where user_id = '${ORG.id}';
    delete from public.booking_emails where booking_id in ('${B13}', '${B50}', '${FRESH}', '${ANSWERED}');
    delete from public.bookings where tour_id = '${TOUR}';
    delete from public.tours where id = '${TOUR}';
    delete from public.organizer_profiles where id = '${PROFILE}';
    delete from public.telegram_accounts where user_id = '${ORG.id}';
    delete from auth.users where id = '${ORG.id}';
  `);
});

test("the hourly job reminds the organizer in Telegram with the buttons, and by email, once", async () => {
  expect(JSON.parse(sql("select public.booking_nudges()")) as Record<string, number>).toMatchObject(
    { reminder12: 1, reminder36: 1, unanswered48: 1 },
  );
  // The next hour: nothing more.
  expect(JSON.parse(sql("select public.booking_nudges()")) as Record<string, number>).toEqual({
    reminder12: 0,
    reminder36: 0,
    unanswered48: 0,
  });

  await runNotify();
  const messages = await toOrganizer();
  expect(messages).toHaveLength(2);
  const first = messages.find((c) => c.text?.includes("Заявка ждёт ответа"));
  expect(first?.text).toContain("Асель Ждёт хочет поехать с вами: «Поход на Сон-Куль»");
  expect(first?.text).toContain("Ждёт ответа: 13 ч");
  expect(first?.text).toContain("+996 700 301 013");
  expect(buttons(first!).map((b) => b.callback_data)).toEqual(
    expect.arrayContaining([`b:a:${B13}`, `b:r:${B13}`]),
  );
  const second = messages.find((c) => c.text?.includes("Турист всё ещё ждёт ответа"));
  expect(second?.text).toContain("Бакыт Давно оставил заявку на «Поход на Сон-Куль»");
  expect(second?.text).toContain("Ждёт ответа: 50 ч");
  expect(buttons(second!).map((b) => b.callback_data)).toEqual(
    expect.arrayContaining([`b:a:${B50}`, `b:r:${B50}`]),
  );
  // A second run writes nothing twice.
  await runNotify();
  expect(await toOrganizer()).toHaveLength(2);

  expect(await runMailer()).toMatchObject({ sent: 2, failed: 0 });
  const emails = (await mock("/__mock/state")).emails.filter((e) => e.to === ORG.email);
  expect(emails).toHaveLength(2);
  const mail = emails.find((e) => e.idempotencyKey === `reminder12:${B13}`);
  expect(mail?.subject).toBe("Заявка ждёт ответа: Поход на Сон-Куль");
  expect(mail?.text).toContain("Асель Ждёт ждёт ответа на заявку «Поход на Сон-Куль»");
  expect(mail?.text).toContain("/organizer/bookings");
  expect(emails.map((e) => e.idempotencyKey)).toContain(`reminder36:${B50}`);
});

test("the admin's filter «Без ответа > 24 ч» lists the old request, the overview counts it", async ({
  page,
}) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/bookings?q=%2B996%20700%20301");
  await expect(page.getByText("Чынара Свежая")).toBeVisible();
  await page
    .getByRole("combobox", { name: /^Без ответа/ })
    .selectOption({ label: "Без ответа > 24 ч" });
  await expect(page).toHaveURL(/unanswered=24/);
  await expect(page.getByText("Бакыт Давно")).toBeVisible();
  await expect(page.getByText("Ждёт ответа 50 ч")).toBeVisible();
  await expect(page.getByText("Чынара Свежая")).toHaveCount(0);
  await expect(page.getByText("Асель Ждёт")).toHaveCount(0);
  await expect(page.getByText("Данияр Ответ")).toHaveCount(0);

  await open(page, "/admin");
  const stat = page.getByRole("link", { name: /Без ответа > 48 ч/ });
  await expect(stat).toBeVisible();
  await stat.click();
  await expect(page).toHaveURL(/\/admin\/bookings\?unanswered=48/);
  await expect(page.getByText("Бакыт Давно")).toBeVisible();
});

test("the organizer's cabinet: the average time to answer and the requests waiting over a day", async ({
  page,
}) => {
  await signIn(page, ORG.email);
  await open(page, "/organizer");
  const card = page.getByTestId("response-time");
  await expect(card).toContainText("Среднее время ответа за 30 дней");
  // One answered request, three hours after it came.
  await expect(card).toContainText("3 ч");
  await expect(card).toContainText("Ждут ответа больше суток: 1");
  await expect(card.getByRole("link", { name: "Открыть заявки" })).toHaveAttribute(
    "href",
    "/organizer/bookings",
  );
});
