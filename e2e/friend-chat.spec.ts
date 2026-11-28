import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, rpcAs, runNotify, signIn, signOut, sql } from "./support/helpers";

// Messages between friends (docs/friend-chat.md): Дана writes to her friend
// Нурлан from his profile; he gets one Telegram message for the burst, sees
// the unread count on «Сообщения» and on «Друзья», answers from the address
// the Telegram button opens; Дана sees the answer and «Прочитано»; the page
// on a phone and in English; no longer friends — read only; a stranger has
// nothing to open; a block hides the chat from both.

const id = (n: number) => `e9a20000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const DANA = {
  id: id(1),
  email: "dana-dm@e2e.kg",
  username: "dana_dm",
  name: "Дана",
  chat: 700_071,
};
const NURLAN = {
  id: id(2),
  email: "nurlan-dm@e2e.kg",
  username: "nurlan_dm",
  name: "Нурлан",
  chat: 700_072,
};
const ASEL = { id: id(3), email: "asel-dm@e2e.kg", username: "asel_dm", name: "Асель", chat: 0 };
const PEOPLE = [DANA, NURLAN, ASEL];
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");
const pair = `least('${DANA.id}'::uuid, '${NURLAN.id}'::uuid), greatest('${DANA.id}'::uuid, '${NURLAN.id}'::uuid)`;

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
const fromFriend = async (chat: number) =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === chat && c.text?.includes("Сообщение от"),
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
    values (${pair}, '${DANA.id}', 'accepted', now());
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${DANA.id}', ${DANA.chat}, ${DANA.chat}, true),
      ('${NURLAN.id}', ${NURLAN.chat}, ${NURLAN.chat}, true);
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_chat_notifications where user_id in (${ids});
    delete from auth.users where id in (${ids});
  `);
});

test("Дана writes from Нурлан's profile; one Telegram message for the burst", async ({ page }) => {
  await signIn(page, DANA.email);
  await open(page, `/u/${NURLAN.username}`);
  await page.getByTestId("profile-write").click();
  await expect(page).toHaveURL(new RegExp(`/account/messages\\?with=${NURLAN.username}$`));
  await expect(page.getByTestId("friend-chat-peer")).toContainText("Нурлан");
  await expect(page.getByText("Сообщений пока нет")).toBeVisible();

  const input = page.getByTestId("chat-input");
  await input.fill("Едем на Сон-Куль в июле?");
  await input.press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(1);
  await input.fill("Я нашла конный тур на три дня");
  await page.getByRole("button", { name: "Отправить" }).click();
  await expect(page.getByTestId("chat-message")).toHaveCount(2);
  await expect(page.getByTestId("chat-message").last()).toHaveAttribute("data-mine", "true");
  await expect(input).toHaveValue("");
  // The conversation is in her list, her last message with «Вы:».
  const row = page.getByTestId("friend-chat-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Вы: Я нашла конный тур на три дня");

  // No one runs the mailer here: the site starts it after a message (health audit HA-0026).
  await expect
    .poll(async () => (await fromFriend(NURLAN.chat)).length, { timeout: 20_000 })
    .toBe(1);
  const sent = await fromFriend(NURLAN.chat);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.text).toContain("Сообщение от Дана");
  expect(sent[0]!.text).toContain("Едем на Сон-Куль в июле?");
  const button = sent[0]!.reply_markup?.inline_keyboard?.flat()[0];
  expect(button?.text).toBe("Ответить");
  expect(button?.web_app?.url ?? button?.url).toMatch(
    new RegExp(`/account/messages\\?with=${DANA.username}$`),
  );
  await signOut(page);
});

test("Нурлан: the unread counts, the chat from the Telegram link, the answer", async ({ page }) => {
  await signIn(page, NURLAN.email);
  await open(page, "/account/friends?tab=friends");
  const nav = page.getByRole("navigation", { name: "Разделы кабинета" });
  await expect(nav.getByRole("link", { name: /Сообщения/ })).toContainText("2");
  const write = page.getByTestId("friends-list").getByTestId("friend-write");
  await expect(write).toContainText("2");
  await expect(write).toHaveAttribute("aria-label", "Написать Дана");

  // The Telegram button's address.
  await open(page, `/account/messages?with=${DANA.username}`);
  await expect(page.getByTestId("chat-message")).toHaveCount(2);
  await expect(page.getByTestId("chat-message").first()).toHaveAttribute("data-mine", "false");
  await expect(nav.getByRole("link", { name: /Сообщения/ })).not.toContainText("2");
  await expect(page.getByTestId("friend-chat-unread")).toHaveCount(0);
  await page.getByTestId("chat-input").fill("Да! Давай собирать поездку");
  await page.getByTestId("chat-input").press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(3);

  // The peer's name opens the profile.
  await page.getByTestId("friend-chat-peer").click();
  await expect(page).toHaveURL(new RegExp(`/u/${DANA.username}$`));
  await signOut(page);
});

test("Дана sees the answer and «Прочитано»; the page on a phone and in English", async ({
  page,
}) => {
  await runNotify();
  const toDana = await fromFriend(DANA.chat);
  expect(toDana).toHaveLength(1);
  expect(toDana[0]!.text).toContain("Да! Давай собирать поездку");

  await signIn(page, DANA.email);
  await open(page, "/account/messages");
  await expect(page.getByText("Выберите переписку слева.")).toBeVisible();
  const row = page.getByTestId("friend-chat-row");
  await expect(row).toContainText("Да! Давай собирать поездку");
  await expect(row.getByTestId("friend-chat-unread")).toHaveText("1");
  await row.click();
  await expect(page).toHaveURL(new RegExp(`\\?with=${NURLAN.username}$`));
  await expect(page.getByTestId("chat-message")).toHaveCount(3);
  await expect(page.getByTestId("chat-message").last()).toHaveAttribute("data-mine", "false");
  await expect(row.getByTestId("friend-chat-unread")).toHaveCount(0);

  // Нурлан read hers before answering: «Прочитано» once she writes again and he reads it.
  await page.getByTestId("chat-input").fill("Супер, вечером обсудим");
  await page.getByTestId("chat-input").press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(4);
  await expect(page.getByTestId("chat-seen")).toHaveCount(0);
  sql(`insert into public.friend_chat_reads (user_low, user_high, user_id, read_at)
       values (${pair}, '${NURLAN.id}', clock_timestamp())
       on conflict (user_low, user_high, user_id) do update set read_at = excluded.read_at`);
  await expect(page.getByTestId("chat-seen")).toHaveText("Прочитано", { timeout: 15_000 });

  // A phone: the list first, then the conversation with a way back.
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "/account/messages");
  await expect(page.getByTestId("chat-input")).toHaveCount(0);
  await page.getByTestId("friend-chat-row").click();
  await expect(page.getByTestId("chat-input")).toBeVisible();
  await expect(page.getByTestId("friend-chats")).toBeHidden();
  await page.getByRole("button", { name: "Все переписки" }).click();
  await expect(page).toHaveURL(/\/account\/messages$/);
  await expect(page.getByTestId("friend-chats")).toBeVisible();

  // In English.
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, `/en/account/messages?with=${NURLAN.username}`);
  await expect(page.getByRole("heading", { name: "Messages" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
  await expect(page.getByTestId("chat-seen")).toHaveText("Read");
  await signOut(page);
});

test("an account blocked by the team reads neither the list of chats nor the counters", async () => {
  // Health audit HA-0032: the session of a blocked account is still alive.
  const lists = ["my_friend_chats", "my_friend_unread", "my_chat_unread"];
  for (const fn of lists) expect((await rpcAs(NURLAN.email, fn, {})).status).toBe(200);
  sql(`update public.profiles set status = 'blocked' where id = '${NURLAN.id}'`);
  try {
    for (const fn of lists) {
      const answer = await rpcAs(NURLAN.email, fn, {});
      expect(answer.status, fn).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(answer.body), fn).toContain("account_blocked");
      expect(JSON.stringify(answer.body), fn).not.toContain("Супер, вечером обсудим");
    }
  } finally {
    sql(`update public.profiles set status = 'active' where id = '${NURLAN.id}'`);
  }
});

test("no longer friends: read only; a stranger and a block have nothing to open", async ({
  page,
}) => {
  sql(`delete from public.friendships where (user_low, user_high) = (${pair})`);
  await signIn(page, NURLAN.email);
  await open(page, `/account/messages?with=${DANA.username}`);
  await expect(page.getByTestId("chat-message")).toHaveCount(4);
  await expect(page.getByTestId("chat-closed")).toContainText("переписку можно только читать");
  await expect(page.getByTestId("chat-input")).toHaveCount(0);
  await open(page, `/u/${DANA.username}`);
  await expect(page.getByTestId("profile-add-friend")).toBeVisible();
  await expect(page.getByTestId("profile-write")).toHaveCount(0);

  // Асель was never his friend: there is no conversation to open.
  await open(page, `/account/messages?with=${ASEL.username}`);
  await expect(page.getByText("Переписка не найдена.")).toBeVisible();
  await expect(page.getByTestId("chat-input")).toHaveCount(0);

  // Дана blocks him: the conversation leaves his list.
  sql(
    `insert into public.user_blocks (blocker_id, blocked_id) values ('${DANA.id}', '${NURLAN.id}')`,
  );
  await open(page, "/account/messages");
  await expect(page.getByTestId("friend-chat-row")).toHaveCount(0);
  await expect(page.getByText("Переписок пока нет")).toBeVisible();
  await signOut(page);
});
