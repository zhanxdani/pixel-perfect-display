import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, rpcAs, runNotify, signIn, signOut, sql } from "./support/helpers";

// Chat safety, step 1 (docs/chat-safety.md): a pinned line in both chats;
// under a risky message of the other side — the warnings its flags call for
// (between friends: «call your friend first»; in a booking: «pay after the
// confirmation»), none under one's own; Telegram does not repeat a risky text;
// a profile can be reported for fraud, and the team sees the reason.

const id = (n: number) => `e9a30000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const DANA = {
  id: id(1),
  email: "dana-safety@e2e.kg",
  username: "dana_safe",
  name: "Дана",
  chat: 700_081,
};
const NURLAN = {
  id: id(2),
  email: "nurlan-safety@e2e.kg",
  username: "nurlan_safe",
  name: "Нурлан",
  chat: 700_082,
};
const BAKYT = {
  id: id(3),
  email: "bakyt-safety@e2e.kg",
  username: "bakyt_safe",
  name: "Бакыт",
  chat: 0,
};
const PEOPLE = [DANA, NURLAN, BAKYT];
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");
const ORG = id(4);
const TOUR = id(5);
const BOOKING = id(6);

type Call = { method: string; chat_id?: number; text?: string };
const sentTo = async (chat: number) =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === chat,
  );

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    ${PEOPLE.map(
      (p) => `update public.profiles set first_name = '${p.name}', last_name = 'Тестова',
        name = '${p.name} Тестова', username = '${p.username}', avatar_url = '/demo/kyrgyzstan.jpg',
        profile_completed_at = now(), social_onboarded_at = now() where id = '${p.id}';`,
    ).join("\n")}
    insert into public.friendships (user_low, user_high, requested_by, status, accepted_at)
    values (least('${DANA.id}'::uuid, '${NURLAN.id}'::uuid), greatest('${DANA.id}'::uuid, '${NURLAN.id}'::uuid),
      '${DANA.id}', 'accepted', now());
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${DANA.id}', ${DANA.chat}, ${DANA.chat}, true),
      ('${NURLAN.id}', ${NURLAN.chat}, ${NURLAN.chat}, true);
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${BAKYT.id}', 'Сон-Куль Трек', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 281');
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, published_at)
    values ('${TOUR}', '${ORG}', 'safety-son-kul', 'Сон-Куль на конях', 'Коротко.', 'Подробно.',
      12000, 48, 10, 'group', 'published', now());
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
      participants_count, status, status_changed_at)
    values ('${BOOKING}', '${TOUR}', '${DANA.id}', 'Дана', '+996555000081', current_date + 14, 2, 'accepted', now());
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.profile_reports where reporter_id in (${ids}) or target_id in (${ids});
    delete from public.telegram_chat_notifications where user_id in (${ids});
    delete from public.bookings where id = '${BOOKING}';
    delete from public.tours where id = '${TOUR}';
    delete from auth.users where id in (${ids});
  `);
});

test("a friend asks for money and a code: Telegram hides the text, the chat warns", async ({
  page,
}) => {
  await rpcAs(NURLAN.email, "send_friend_message", {
    p_username: DANA.username,
    p_body: "Дана, срочно займи 5000, верну завтра. Скинь код из смс, который придёт",
  });
  await runNotify();
  const toDana = (await sentTo(DANA.chat)).filter((m) => m.text?.includes("Сообщение от"));
  expect(toDana).toHaveLength(1);
  expect(toDana[0]!.text).toContain("Откройте чат, чтобы прочитать сообщение.");
  expect(toDana[0]!.text).not.toContain("займи");

  await signIn(page, DANA.email);
  await open(page, `/account/messages?with=${NURLAN.username}`);
  await expect(page.getByTestId("chat-safety")).toContainText(
    "Друг просит денег — сначала позвоните ему",
  );
  const warning = page.getByTestId("chat-warning");
  await expect(warning).toHaveCount(1);
  await expect(warning.locator("[data-warning]")).toHaveCount(2);
  await expect(warning.locator('[data-warning="code"]')).toContainText(
    "Никому не сообщайте коды из SMS",
  );
  await expect(warning.locator('[data-warning="payFriend"]')).toContainText(
    "Аккаунты друзей иногда взламывают",
  );

  // Her own message, risky or not, carries no warning for her.
  await page.getByTestId("chat-input").fill("Это точно ты? Позвоню тебе. Займи у кого-нибудь ещё");
  await page.getByTestId("chat-input").press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(2);
  await expect(page.getByTestId("chat-warning")).toHaveCount(1);
  // An ordinary message: no warning.
  await rpcAs(NURLAN.email, "send_friend_message", {
    p_username: DANA.username,
    p_body: "Прости, это был не я — аккаунт взломали. Сменил пароль",
  });
  await expect(page.getByTestId("chat-message")).toHaveCount(3, { timeout: 15_000 });
  await expect(page.getByTestId("chat-warning")).toHaveCount(1);
  await signOut(page);
});

test("a booking: the operator's card and prepayment, the traveller is reminded when to pay", async ({
  page,
}) => {
  await rpcAs(BAKYT.email, "send_booking_message", {
    p_booking: BOOKING,
    p_body: "Предоплата 3000 сом на карту 4111 1111 1111 1111, остальное на месте",
  });
  await signIn(page, DANA.email);
  await open(page, `/account/bookings?chat=${BOOKING}`);
  const chat = page.getByTestId("booking-chat");
  await expect(chat.getByTestId("chat-safety")).toContainText("Tourricon не берёт оплату за туры");
  await expect(
    chat.getByTestId("chat-warning").locator('[data-warning="payBooking"]'),
  ).toContainText("Платите только после того, как организатор подтвердил заявку");
  await page.keyboard.press("Escape");

  // In English.
  await open(page, `/en/account/bookings?chat=${BOOKING}`);
  await expect(chat.getByTestId("chat-safety")).toContainText(
    "Tourricon takes no payment for tours",
  );
  await expect(chat.getByTestId("chat-warning")).toContainText(
    "Pay only after the operator has confirmed your booking",
  );
  await signOut(page);
});

test("Telegram keeps an ordinary text", async () => {
  // Нурлан read the chat: the next message is a new Telegram message.
  sql(`insert into public.friend_chat_reads (user_low, user_high, user_id, read_at)
       values (least('${DANA.id}'::uuid, '${NURLAN.id}'::uuid), greatest('${DANA.id}'::uuid, '${NURLAN.id}'::uuid),
         '${NURLAN.id}', clock_timestamp())
       on conflict (user_low, user_high, user_id) do update set read_at = excluded.read_at`);
  await rpcAs(DANA.email, "send_friend_message", {
    p_username: NURLAN.username,
    p_body: "Хорошо, что всё в порядке! Едем на Сон-Куль в июле?",
  });
  await runNotify();
  const last = (await sentTo(NURLAN.chat)).filter((m) => m.text?.includes("Сообщение от")).at(-1);
  expect(last?.text).toContain("Едем на Сон-Куль в июле?");
});

test("a profile reported for fraud: the team sees the reason", async ({ page }) => {
  await signIn(page, DANA.email);
  await open(page, `/u/${NURLAN.username}`);
  await page.getByRole("button", { name: "Ещё" }).click();
  await page.getByRole("menuitem", { name: "Пожаловаться" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Отправить" })).toBeDisabled();
  await dialog.getByLabel("Мошенничество: просит деньги, коды или данные карты").check();
  await dialog.getByLabel("Что не так").fill("Просил деньги и код из СМС");
  await dialog.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByText("Спасибо, модераторы посмотрят")).toBeVisible();
  await signOut(page);

  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/users");
  await expect(page.getByText("Мошенничество: Просил деньги и код из СМС")).toBeVisible();
  await signOut(page);
});
