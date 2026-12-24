import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import { markXpSeen, newTraveller, open, runNotify, signIn, sql, setFlag } from "./support/helpers";

// Experience events reach people (docs/xp.md, «Уведомления»): the job
// xp-events-deliver puts an achievement into the bell and the Telegram queue,
// telegram-notify sends it; the switch «Батл и опыт» off — nothing goes out.

test.describe.configure({ mode: "serial" });

const P = { email: "xp-notify@e2e.kg", username: "xp_notify", name: "Жылдыз" };
const CHAT = 700011;
let battleBefore = "off";
let uid = "";
// What the person has got so far: the last test sees that nothing is added.
let sent = 1;
let bells = 1;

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
  setFlag("battle", "all");
});

test.afterAll(() => {
  setFlag("battle", battleBefore);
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

// What a person reads in Telegram and in the bell about an event with this payload.
async function told(page: Page, kind: string, payload: Record<string, unknown>) {
  // One news of the battle a day: the one before is of the day before.
  sql(`update public.xp_events set delivered_at = delivered_at - interval '25 hours',
         created_at = created_at - interval '25 hours'
       where user_id = '${uid}' and kind like 'battle\\_%'`);
  sql(`insert into public.xp_events (user_id, kind, payload)
       values ('${uid}', '${kind}', '${JSON.stringify(payload)}'::jsonb)`);
  sql(`select public.xp_events_deliver()`);
  await runNotify();
  await open(page, "/account/notifications");
  return {
    telegram: (await sentTo(CHAT)).at(-1)?.text ?? "",
    bell: page.getByTestId("notification-xp").first(),
  };
}

test("the end of the season and a claim looked at again: in words", async ({ page }) => {
  markXpSeen(P.email);
  await signIn(page, P.email);
  const second = await told(page, "battle_season_ending", {
    region: "naryn",
    place: 2,
    days_left: 3,
    points_needed: 24,
  });
  expect(second.telegram).toContain("До конца сезона дней: 3");
  expect(second.telegram).toContain("до места выше не хватает очков: 24");
  await expect(second.bell).toContainText("до места выше не хватает очков: 24");

  const first = await told(page, "battle_season_ending", {
    region: "naryn",
    place: 1,
    days_left: 2,
    points_needed: 0,
  });
  expect(first.telegram).toContain("До конца сезона дней: 2");
  expect(first.telegram).toContain("на первом месте");
  expect(first.telegram).not.toContain("не хватает");
  await expect(first.bell).toContainText("на первом месте");

  const place = await told(page, "battle_region_place", { region: "naryn", place: 2 });
  expect(place.telegram).toContain("«Нарынская область» теперь на 2-м месте");
  await expect(place.bell).toContainText("«Нарынская область» теперь на 2-м месте в батле");

  const claim = await told(page, "claim_decided", { claim_id: "x", decision: "reopened" });
  expect(claim.telegram).toContain("Заявка на поход снова на проверке");
  await expect(claim.bell).toContainText("Заявка на поход снова на проверке");
  sent = (await sentTo(CHAT)).length;
  bells = Number(bell());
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
  expect(bell()).toBe(String(bells));
  expect(
    sql(`select count(*) from public.telegram_social_notifications
         where user_id = '${uid}' and kind = 'xp'`),
  ).toBe(String(sent));
  await runNotify();
  expect(await sentTo(CHAT)).toHaveLength(sent);
});
