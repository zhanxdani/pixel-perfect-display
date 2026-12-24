import { devices, expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, runNotify, signIn, signOut, sql } from "./support/helpers";

// The chat with the Tourricon team (docs/team-chat.md): an organizer writes
// to the team from his cabinet on a phone — even under a pause on writing;
// the moderator learns of it in Telegram, answers in «Переписка» → «Чаты»
// and writes first to a traveller found by her nickname; the traveller gets
// the message in Telegram, reads the gold bubble and answers; in English.

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];
const id = (n: number) => `e9b10000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const ALTYN = { id: "e0000000-0000-0000-0000-000000000002", email: "altyn@e2e.kg", chat: 700_101 };
const MOD = { id: id(1), email: "team-mod@e2e.kg", name: "Айгуль", chat: 700_102 };
const ZARINA = {
  id: id(2),
  email: "zarina-tc@e2e.kg",
  name: "Зарина",
  username: "zarina_tc",
  chat: 700_103,
};
const PEOPLE = [MOD, ZARINA];
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");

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
const buttonOf = (c: Call) => {
  const b = c.reply_markup?.inline_keyboard?.flat()[0];
  return { text: b?.text, url: b?.web_app?.url ?? b?.url };
};

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    update public.profiles set first_name = '${MOD.name}', is_moderator = true where id = '${MOD.id}';
    update public.profiles set first_name = '${ZARINA.name}', name = '${ZARINA.name} Асанова',
      username = '${ZARINA.username}', profile_completed_at = now() where id = '${ZARINA.id}';
    update public.profiles set active_mode = 'organizer' where id = '${ALTYN.id}';
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${ALTYN.id}', ${ALTYN.chat}, ${ALTYN.chat}, true),
      ('${MOD.id}', ${MOD.chat}, ${MOD.chat}, true),
      ('${ZARINA.id}', ${ZARINA.chat}, ${ZARINA.chat}, true);
    -- A pause from «Переписка» does not close the chat with the team.
    insert into public.chat_restrictions (user_id, muted_until, reason)
    values ('${ALTYN.id}', now() + interval '7 days', 'Тест');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.chat_restrictions where user_id = '${ALTYN.id}';
    delete from public.team_chats where user_id in ('${ALTYN.id}', ${ids});
    delete from public.telegram_chat_notifications where user_id in ('${ALTYN.id}', ${ids});
    delete from public.telegram_accounts where user_id = '${ALTYN.id}' and telegram_id = ${ALTYN.chat};
    delete from auth.users where id in (${ids});
  `);
});

test.describe("phone", () => {
  test.use(IPHONE);

  test("an organizer writes to the team from his cabinet, even under a pause", async ({ page }) => {
    await signIn(page, ALTYN.email);
    await open(page, "/account");
    await page
      .getByTestId("profile-hub")
      .getByRole("link", { name: /^Сообщения/ })
      .click();
    await expect(page).toHaveURL(/\/organizer\/messages$/);
    // On top, always: the gold chat with the team.
    const row = page.getByTestId("team-chat-row");
    await expect(row).toContainText("Команда Tourricon");
    await expect(row).toContainText("Официально");
    await expect(row).toContainText("Вопрос, жалоба или идея — напишите нам");
    await row.click();
    await expect(page).toHaveURL(/\/organizer\/messages\?with=team$/);
    await expect(page.getByTestId("team-chat-header")).toContainText("Команда Tourricon");
    await expect(page.getByTestId("chat-safety")).toContainText(
      "Официальная переписка с командой Tourricon",
    );
    await expect(page.getByText("Напишите нам: ответим здесь")).toBeVisible();
    // The pause stops friends' chats, not this one.
    await expect(page.getByTestId("chat-restricted")).toHaveCount(0);
    const input = page.getByTestId("chat-input");
    await input.fill("Здравствуйте! Не приходят заявки в Telegram");
    await page.getByRole("button", { name: "Отправить" }).click();
    await expect(page.getByTestId("chat-message")).toHaveCount(1);
    await input.fill("Тур «Сон-Куль» тоже не виден в каталоге");
    await input.press("Enter");
    await expect(page.getByTestId("chat-message")).toHaveCount(2);
    await expect(page.getByTestId("chat-message").last()).toHaveAttribute("data-mine", "true");
    await signOut(page);

    // The team learns of it once, with the company and the text.
    await runNotify();
    const inbox = (await sentTo(MOD.chat)).filter((c) =>
      c.text?.includes("Новое сообщение команде"),
    );
    expect(inbox).toHaveLength(1);
    expect(inbox[0]!.text).toContain("От: Айбек");
    expect(inbox[0]!.text).toContain("Организатор «Алтын Тоо»");
    expect(inbox[0]!.text).toContain("Здравствуйте! Не приходят заявки в Telegram");
    expect(buttonOf(inbox[0]!)).toEqual({
      text: "Открыть переписку",
      url: expect.stringMatching(new RegExp(`/admin/chat\\?tab=chats&with=${ALTYN.id}$`)) as string,
    });
  });
});

test("the moderator answers in «Чаты» and writes first to a traveller", async ({ page }) => {
  await signIn(page, MOD.email);
  await open(page, "/admin");
  const nav = page.getByRole("navigation").filter({ hasText: "Переписка" }).first();
  await expect(nav.getByRole("link", { name: /Переписка/ })).toContainText("1");
  await open(page, "/admin/chat");
  // «Чаты» is the first tab and opens by default.
  await expect(page.getByRole("tab", { name: /Чаты/ })).toHaveAttribute("aria-selected", "true");
  const item = page.getByTestId("team-chat-item").filter({ hasText: "Айбек" });
  await expect(item).toContainText("Организатор · Алтын Тоо");
  await expect(item.getByTestId("team-chat-item-unread")).toHaveText("2");
  await item.click();
  await expect(page).toHaveURL(new RegExp(`with=${ALTYN.id}`));
  const card = page.getByTestId("team-person-card");
  await expect(card).toContainText(ALTYN.email);
  await expect(card.getByTestId("team-organizer")).toHaveAttribute("href", /\/organizers\//);
  await expect(page.getByTestId("chat-message")).toHaveCount(2);
  const input = page.getByTestId("chat-input");
  await input.fill("Проверили: заявки снова приходят. Тур виден в каталоге.");
  await input.press("Enter");
  const answer = page.getByTestId("chat-message").last();
  await expect(answer).toHaveAttribute("data-team", "true");
  await expect(answer).toHaveAttribute("data-mine", "true");
  // The team sees who of them wrote.
  await expect(page.getByText(MOD.name, { exact: true })).toBeVisible();
  await expect(item.getByTestId("team-chat-item-unread")).toHaveCount(0);

  // A traveller found by her nickname: no chat yet — the moderator writes first.
  await page.getByLabel("Найти человека").fill("@zarina");
  const person = page.getByTestId("team-person").filter({ hasText: ZARINA.name });
  await expect(person).toContainText(ZARINA.email);
  await expect(person).toContainText("Написать");
  await person.click();
  await expect(page.getByText("Сообщений пока нет. Напишите первым")).toBeVisible();
  await input.fill("Здравствуйте, Зарина! Ваш отзыв опубликован.");
  await input.press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(1);
  await signOut(page);

  await runNotify();
  // Each one of them gets «Сообщение от команды Tourricon» with «Ответить».
  for (const [chat, text] of [
    [ALTYN.chat, "Проверили: заявки снова приходят."],
    [ZARINA.chat, "Здравствуйте, Зарина! Ваш отзыв опубликован."],
  ] as const) {
    const sent = (await sentTo(chat)).filter((c) => c.text?.includes("команды Tourricon"));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("🛡");
    expect(sent[0]!.text).toContain(text);
    expect(buttonOf(sent[0]!)).toEqual({
      text: "Ответить",
      url: expect.stringMatching(/\/account\/messages\?with=team$/) as string,
    });
    // Not the moderator's name: only «the team».
    expect(sent[0]!.text).not.toContain(MOD.name);
  }
});

test("the traveller reads the gold message and answers; in English", async ({ page }) => {
  await signIn(page, ZARINA.email);
  await open(page, "/account");
  const nav = page.getByRole("navigation", { name: "Разделы кабинета" });
  await expect(nav.getByRole("link", { name: /Сообщения/ })).toContainText("1");
  await open(page, "/account/messages?with=team");
  const fromTeam = page.getByTestId("chat-message").first();
  await expect(fromTeam).toHaveAttribute("data-team", "true");
  await expect(fromTeam).toHaveAttribute("data-mine", "false");
  await expect(fromTeam).toContainText("Ваш отзыв опубликован");
  await expect(page.getByText(MOD.name, { exact: true })).toHaveCount(0);
  await page.getByTestId("chat-input").fill("Спасибо!");
  await page.getByTestId("chat-input").press("Enter");
  await expect(page.getByTestId("chat-message")).toHaveCount(2);
  await expect(nav.getByRole("link", { name: /Сообщения/ })).not.toContainText("1");
  await expect(page.getByTestId("team-chat-row")).toContainText("Вы: Спасибо!");

  await open(page, "/en/account/messages");
  const row = page.getByTestId("team-chat-row");
  await expect(row).toContainText("Tourricon team");
  await expect(row).toContainText("Official");
  await signOut(page);

  // The moderator learns of the answer: the team had read the chat.
  await runNotify();
  const inbox = (await sentTo(MOD.chat)).filter((c) => c.text?.includes("Новое сообщение команде"));
  expect(inbox.at(-1)!.text).toContain("Зарина");
  expect(inbox.at(-1)!.text).toContain("Спасибо!");
});

test("a blocked traveller is told why the chat with the team is closed", async ({ page }) => {
  await signIn(page, ZARINA.email);
  await open(page, "/account/messages?with=team");
  const box = page.getByTestId("chat-input");
  await box.fill("Почему меня заблокировали?");
  sql(`update public.profiles set status = 'blocked' where id = '${ZARINA.id}'`);
  await box.press("Enter");
  await expect(page.getByText("Аккаунт заблокирован: переписка закрыта.").first()).toBeVisible();
});
