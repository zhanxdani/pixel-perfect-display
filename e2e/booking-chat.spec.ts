import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, rpcAs, runNotify, signIn, signOut, sql } from "./support/helpers";

// The chat of a booking (docs/booking-chat.md): the traveller writes to the
// organizer from «Мои заявки»; the organizer gets one Telegram message for the
// burst, sees the unread count on «Заявки» and on the booking, answers from
// the chat the Telegram button opens; the traveller sees the answer and
// «Прочитано»; a rejected booking's chat is read-only.

const id = (n: number) => `e9a10000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const TOURIST = { id: id(1), email: "chat-tourist@e2e.kg", chat: 700_061 };
const ORG_USER = { id: id(2), email: "chat-organizer@e2e.kg", chat: 700_062 };
const ORG = id(3);
const TOUR = id(4);
const BOOKING = id(5);

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
const sentTo = async (chat: number) =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === chat,
  );

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${TOURIST.id}', '${TOURIST.email}', '${PASSWORD}', '{"name": "Айжан"}', now(), now() - interval '30 days'),
      ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Бакыт", "initial_mode": "organizer"}',
        now(), now() - interval '30 days');
    update public.profiles set first_name = 'Айжан', last_name = 'Токтогулова', username = 'aizhan_chat',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${TOURIST.id}';
    update public.profiles set first_name = 'Бакыт', last_name = 'Осмонов', username = 'bakyt_chat',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${ORG_USER.id}', 'Ала-Арча Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 261');
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, published_at)
    values ('${TOUR}', '${ORG}', 'chat-ala-kul', 'Поход на Ала-Куль', 'Коротко.', 'Подробно.',
      9000, 48, 12, 'group', 'published', now());
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
      participants_count, status, status_changed_at)
    values ('${BOOKING}', '${TOUR}', '${TOURIST.id}', 'Айжан', '+996555000061', current_date + 14, 2, 'new', now());
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${TOURIST.id}', ${TOURIST.chat}, ${TOURIST.chat}, true),
      ('${ORG_USER.id}', ${ORG_USER.chat}, ${ORG_USER.chat}, true);
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_chat_notifications where booking_id = '${BOOKING}';
    delete from public.bookings where id = '${BOOKING}';
    delete from public.tours where id = '${TOUR}';
    delete from auth.users where id in ('${TOURIST.id}', '${ORG_USER.id}');
  `);
});

test("the traveller writes from «Мои заявки»; one Telegram message for the burst", async ({
  page,
}) => {
  await signIn(page, TOURIST.email);
  await open(page, "/account/bookings");
  await page.getByTestId("chat-open").click();
  const chat = page.getByTestId("booking-chat");
  await expect(chat).toContainText("Ала-Арча Тур");
  await expect(chat).toContainText("«Поход на Ала-Куль»");
  await expect(chat).toContainText("Сообщений пока нет");
  await expect(page).toHaveURL(new RegExp(`chat=${BOOKING}`));

  const input = chat.getByTestId("chat-input");
  await input.fill("Здравствуйте! Можно с ребёнком 10 лет?");
  await input.press("Enter");
  await expect(chat.getByTestId("chat-message")).toHaveCount(1);
  await input.fill("И есть ли трансфер из Бишкека?");
  await chat.getByRole("button", { name: "Отправить" }).click();
  await expect(chat.getByTestId("chat-message")).toHaveCount(2);
  await expect(chat.getByTestId("chat-message").last()).toHaveAttribute("data-mine", "true");
  await expect(input).toHaveValue("");

  // No one runs the mailer here: the site starts it after a message (health audit HA-0026).
  const toOrganizer = async () =>
    (await sentTo(ORG_USER.chat)).filter((m) => m.text?.includes("Новое сообщение по заявке"));
  await expect.poll(async () => (await toOrganizer()).length, { timeout: 20_000 }).toBe(1);
  const chatMessages = await toOrganizer();
  expect(chatMessages).toHaveLength(1);
  expect(chatMessages[0]!.text).toContain("Айжан · «Поход на Ала-Куль»");
  expect(chatMessages[0]!.text).toContain("Здравствуйте! Можно с ребёнком 10 лет?");
  const button = chatMessages[0]!.reply_markup?.inline_keyboard?.flat()[0];
  expect(button?.text).toBe("Открыть чат");
  expect(button?.web_app?.url ?? button?.url).toMatch(
    new RegExp(`/organizer/bookings\\?chat=${BOOKING}$`),
  );
  await signOut(page);
});

test("the organizer: the unread count, the chat from the Telegram link, the answer", async ({
  page,
}) => {
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/bookings");
  // One new booking and two unread messages.
  const nav = page.getByRole("navigation", { name: "Разделы кабинета" });
  await expect(nav.getByRole("link", { name: /Заявки/ })).toContainText("3");
  await expect(page.getByTestId("booking-row-unread")).toContainText("2");

  // The Telegram button's address opens the chat.
  await open(page, `/organizer/bookings?chat=${BOOKING}`);
  const chat = page.getByTestId("booking-chat");
  await expect(chat.getByTestId("chat-message")).toHaveCount(2);
  await expect(chat.getByTestId("chat-message").first()).toHaveAttribute("data-mine", "false");
  await expect(chat).toContainText("Айжан");
  await chat.getByTestId("chat-input").fill("Да, с ребёнком можно. Трансфер есть, 1500 сом.");
  await chat.getByTestId("chat-input").press("Enter");
  await expect(chat.getByTestId("chat-message")).toHaveCount(3);
  // Closing the chat brings the booking's panel; nothing unread there.
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(new RegExp(`id=${BOOKING}`));
  await expect(page.getByRole("dialog")).toContainText("Написать туристу");
  await expect(page.getByTestId("chat-unread")).toHaveCount(0);
  // Read: only the new booking is counted now.
  await page.keyboard.press("Escape");
  await expect(nav.getByRole("link", { name: /Заявки/ })).toContainText("1");
  await expect(page.getByTestId("booking-row-unread")).toHaveCount(0);
  await signOut(page);
});

test("the traveller sees the answer and «Прочитано»; Telegram in their language", async ({
  page,
}) => {
  await runNotify();
  const toTourist = (await sentTo(TOURIST.chat)).filter((m) =>
    m.text?.includes("Новое сообщение по заявке"),
  );
  expect(toTourist).toHaveLength(1);
  expect(toTourist[0]!.text).toContain("Ала-Арча Тур");
  const button = toTourist[0]!.reply_markup?.inline_keyboard?.flat()[0];
  expect(button?.web_app?.url ?? button?.url).toMatch(
    new RegExp(`/account/bookings\\?chat=${BOOKING}$`),
  );

  await signIn(page, TOURIST.email);
  await open(page, "/account/bookings");
  await expect(page.getByTestId("chat-unread")).toHaveText("1");
  await page.getByTestId("chat-open").click();
  const chat = page.getByTestId("booking-chat");
  await expect(chat.getByTestId("chat-message")).toHaveCount(3);
  await expect(chat.getByTestId("chat-message").last()).toContainText("Трансфер есть");
  // The organizer read the traveller's messages before answering.
  await page.keyboard.press("Escape");

  // In English: the button and the panel.
  await open(page, "/en/account/bookings");
  await expect(page.getByTestId("chat-open")).toContainText("Message the operator");
  await expect(page.getByTestId("chat-unread")).toHaveCount(0);
  await signOut(page);
});

test("the traveller blocked the organizer: the chat is read only for both, no Telegram", async ({
  page,
}) => {
  // Health audit HA-0034 (docs/booking-chat.md).
  sql(
    `insert into public.user_blocks (blocker_id, blocked_id) values ('${TOURIST.id}', '${ORG_USER.id}')`,
  );
  const before = (await sentTo(TOURIST.chat)).length;
  const refused = await rpcAs(ORG_USER.email, "send_booking_message", {
    p_booking: BOOKING,
    p_body: "Ответьте, пожалуйста!",
  });
  expect(refused.status).toBeGreaterThanOrEqual(400);
  expect(JSON.stringify(refused.body)).toContain("chat_user_blocked");

  await signIn(page, TOURIST.email);
  await open(page, `/account/bookings?chat=${BOOKING}`);
  const chat = page.getByTestId("booking-chat");
  await expect(chat.getByTestId("chat-message")).toHaveCount(3);
  await expect(chat.getByTestId("chat-closed")).toContainText("Один из вас заблокировал другого");
  await expect(chat.getByTestId("chat-input")).toHaveCount(0);
  await signOut(page);

  await signIn(page, ORG_USER.email);
  await open(page, `/organizer/bookings?chat=${BOOKING}`);
  await expect(chat.getByTestId("chat-message")).toHaveCount(3);
  await expect(chat.getByTestId("chat-closed")).toContainText("Один из вас заблокировал другого");
  await expect(chat.getByTestId("chat-input")).toHaveCount(0);
  await signOut(page);

  await runNotify();
  expect((await sentTo(TOURIST.chat)).length).toBe(before);
  expect(sql(`select count(*) from public.booking_messages where booking_id = '${BOOKING}'`)).toBe(
    "3",
  );

  // Unblocked: the chat opens again.
  sql(`delete from public.user_blocks where blocker_id = '${TOURIST.id}'`);
  await signIn(page, TOURIST.email);
  await open(page, `/account/bookings?chat=${BOOKING}`);
  await expect(chat.getByTestId("chat-input")).toBeVisible();
  await signOut(page);
});

test("«Прочитано» under one's last message; a rejected booking's chat is read-only", async ({
  page,
}) => {
  await signIn(page, TOURIST.email);
  await open(page, `/account/bookings?chat=${BOOKING}`);
  const chat = page.getByTestId("booking-chat");
  await chat.getByTestId("chat-input").fill("Спасибо, бронируем!");
  await chat.getByTestId("chat-input").press("Enter");
  await expect(chat.getByTestId("chat-message")).toHaveCount(4);
  await expect(chat.getByTestId("chat-seen")).toHaveCount(0);
  // The organizer reads it.
  sql(`insert into public.booking_chat_reads (booking_id, user_id, read_at)
       values ('${BOOKING}', '${ORG_USER.id}', clock_timestamp())
       on conflict (booking_id, user_id) do update set read_at = excluded.read_at`);
  await expect(chat.getByTestId("chat-seen")).toHaveText("Прочитано", { timeout: 15_000 });

  sql(`update public.bookings set status = 'rejected', cancel_reason = 'Нет мест',
       status_changed_at = now() where id = '${BOOKING}'`);
  await open(page, `/account/bookings?chat=${BOOKING}`);
  await expect(chat.getByTestId("chat-message")).toHaveCount(4);
  await expect(chat.getByTestId("chat-closed")).toContainText("переписку можно только читать");
  await expect(chat.getByTestId("chat-input")).toHaveCount(0);
  await signOut(page);
});
