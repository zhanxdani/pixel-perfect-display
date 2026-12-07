import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, runNotify, signIn, signOut, sql } from "./support/helpers";

// The Telegram message about the new edition of the policy (docs/chat-safety.md,
// «Новая редакция»): the administrator sees how many people it will reach,
// confirms, and each gets one message in their language with «Что меняется»
// to the policy; pressing again sends nobody a second one.

const id = (n: number) => `e9a60000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const RU = { id: id(1), email: "legal-ru@e2e.kg", name: "Айгуль", chat: 700_091, lang: "ru" };
const EN = { id: id(2), email: "legal-en@e2e.kg", name: "Emma", chat: 700_092, lang: "en" };
const PEOPLE = [RU, EN];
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

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    ${PEOPLE.map((p) => `update public.profiles set preferred_language = '${p.lang}' where id = '${p.id}';`).join("\n")}
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ${PEOPLE.map((p) => `('${p.id}', ${p.chat}, ${p.chat}, true)`).join(", ")};
  `);
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_chat_notifications where kind = 'legal_update';
    delete from auth.users where id in (${ids});
  `);
});

test("the administrator sends it once; each gets it in their language", async ({ page }) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/switches");
  const card = page.getByTestId("legal-notice");
  await expect(card).toContainText("Рассылка о новой Политике");
  const recipients = Number(
    /Получателей: (\d+)/.exec(
      (await card.getByTestId("legal-notice-stats").textContent()) ?? "",
    )?.[1],
  );
  expect(recipients).toBeGreaterThanOrEqual(2);
  await card.getByRole("button", { name: `Разослать: ${recipients}` }).click();
  await card.getByRole("button", { name: `Точно отправить ${recipients}?` }).click();
  await expect(page.getByText(`В очереди: ${recipients}`)).toBeVisible();

  // Only this spec's people reach the bot's stand-in: the seed's others are marked sent.
  sql(`update public.telegram_chat_notifications set status = 'sent', sent_at = now()
       where kind = 'legal_update' and user_id not in (${ids})`);
  await runNotify();
  const ru = await sentTo(RU.chat);
  expect(ru).toHaveLength(1);
  expect(ru[0]!.text).toContain(
    "Обновляются Политика конфиденциальности и Пользовательское соглашение",
  );
  expect(ru[0]!.text).toContain("С 5 декабря 2026 г. действует новая редакция.");
  expect(ru[0]!.text).toContain("модератор видит её, только если участник пожаловался");
  const button = ru[0]!.reply_markup?.inline_keyboard?.flat()[0];
  expect(button?.text).toBe("Что меняется");
  expect(button?.web_app?.url ?? button?.url).toMatch(/\/privacy$/);
  const en = await sentTo(EN.chat);
  expect(en).toHaveLength(1);
  expect(en[0]!.text).toContain("The Privacy Policy and the Terms of Use are changing");
  const enButton = en[0]!.reply_markup?.inline_keyboard?.flat()[0];
  expect(enButton?.web_app?.url ?? enButton?.url).toMatch(/\/en\/privacy$/);

  // Everyone has it: no button, nothing waits.
  await open(page, "/admin/switches");
  await expect(card.getByTestId("legal-notice-stats")).toContainText(`поставлено: ${recipients}`);
  await expect(card.getByRole("button")).toHaveCount(0);
  await signOut(page);
});
