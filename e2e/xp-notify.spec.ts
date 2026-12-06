import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { markXpSeen, newTraveller, open, runNotify, signIn, sql } from "./support/helpers";

// Experience events reach people (docs/xp.md, «Уведомления»): the job
// xp-events-deliver puts an achievement into the bell and the Telegram queue,
// telegram-notify sends it; the switch «Батл и опыт» off — nothing goes out.

test.describe.configure({ mode: "serial" });

const P = { email: "xp-notify@e2e.kg", username: "xp_notify", name: "Жылдыз" };
const CHAT = 700011;
let battleBefore = "off";
let uid = "";

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: { inline_keyboard?: { url?: string; web_app?: { url: string } }[][] };
};
const sentTo = async (chat: number) =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === chat,
  );
// The job runs for everybody: what matters is this person's event.
const deliver = (code: string) => {
  sql(`select public.xp_events_deliver()`);
  return sql(`select coalesce(delivery, 'pending') from public.xp_events
              where user_id = '${uid}' and kind = 'achievement_unlocked' and payload ->> 'code' = '${code}'`);
};
const bell = () =>
  sql(
    `select count(*) from public.social_notifications where recipient_id = '${uid}' and kind = 'xp'`,
  );

test.beforeAll(() => {
  newTraveller(P.email, P.username, P.name);
  uid = sql(`select id from auth.users where email = '${P.email}'`);
  sql(`insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
       values ('${uid}', ${CHAT}, ${CHAT}, true)`);
  battleBefore = sql(`select audience from public.site_flags where key = 'battle'`);
  sql(`update public.site_flags set audience = 'all' where key = 'battle'`);
});

test.afterAll(() => {
  sql(`update public.site_flags set audience = '${battleBefore}' where key = 'battle'`);
});

test("an achievement: the bell and Telegram", async ({ page }) => {
  sql(`select public.xp_unlock_achievement('${uid}', 'first_tour')`);
  expect(deliver("first_tour")).toBe("sent");
  expect(bell()).toBe("1");
  expect(
    sql(`select status from public.telegram_social_notifications
         where user_id = '${uid}' and kind = 'xp'`),
  ).toBe("pending");

  await runNotify();
  const sent = await sentTo(CHAT);
  expect(sent).toHaveLength(1);
  expect(sent[0]?.text).toContain("Новое достижение");
  expect(sent[0]?.text).toContain("Первый шаг");
  const button = sent[0]?.reply_markup?.inline_keyboard?.[0]?.[0];
  expect(button?.url ?? button?.web_app?.url).toMatch(/\/account\/xp$/);

  await signIn(page, P.email);
  await open(page, "/account/notifications");
  await expect(page.getByTestId("notification-xp")).toContainText("Первый шаг");
});

test("«Батл и опыт» off: nothing goes out", async ({ page }) => {
  // The congratulation dialog would cover the switch: delivery is not about it.
  markXpSeen(P.email);
  await signIn(page, P.email);
  await open(page, "/account/profile");
  const toggle = page.getByTestId("xp-notify");
  await toggle.scrollIntoViewIfNeeded();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(sql(`select notify_xp from public.profiles where id = '${uid}'`)).toBe("f");

  sql(`select public.xp_unlock_achievement('${uid}', 'tours_5')`);
  expect(deliver("tours_5")).toBe("skipped");
  expect(bell()).toBe("1");
  expect(
    sql(`select count(*) from public.telegram_social_notifications
         where user_id = '${uid}' and kind = 'xp'`),
  ).toBe("1");
  await runNotify();
  expect(await sentTo(CHAT)).toHaveLength(1);
});
