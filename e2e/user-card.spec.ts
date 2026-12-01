import { expect, test } from "@playwright/test";
import { PASSWORD, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// The risk card of a person (docs/moderators.md, «Карточка пользователя»):
// the moderator clicks Бакыт's row in /admin/users and the side panel shows
// his account, the three reports about him with their words and decisions,
// the hint «3+ жалобы за 30 дней», the chat restriction and the journal —
// and never the messages attached to a chat report. From a report on
// /admin/chat the link «Карточка» opens the same panel. An ordinary user
// cannot call staff_user_card.

const id = (n: number) => `e9a50000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const MOD = { id: id(1), email: "card-mod@e2e.kg", name: "Модератор Карточки" };
const BAKYT = { id: id(2), email: "card-bakyt@e2e.kg", name: "Бакыт Карточный" };
const R1 = { id: id(3), email: "card-r1@e2e.kg", name: "Жалобщица Айна" };
const R2 = { id: id(4), email: "card-r2@e2e.kg", name: "Жалобщик Эрлан" };
const PEOPLE = [MOD, BAKYT, R1, R2];
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");
const SECRET = "Секретная фраза из переписки 4417";

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '60 days')`).join(", ")};
    ${PEOPLE.map((p) => `update public.profiles set name = '${p.name}', created_at = now() - interval '60 days' where id = '${p.id}';`).join("\n")}
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    insert into public.chat_reports (kind, reporter_id, target_id, reporter_name, target_name, context, reason,
      comment, messages, status, resolution, note, created_at, resolved_at)
    values
      ('friend', '${R1.id}', '${BAKYT.id}', '${R1.name}', '${BAKYT.name}', 'Друзья', 'fraud',
       'Просил перевести деньги на карту',
       '[{"from": "target", "body": "${SECRET}", "created_at": "2026-11-30T10:00:00Z", "flags": ["card"]}]',
       'new', null, null, now() - interval '1 day', null),
      ('friend', '${R2.id}', '${BAKYT.id}', '${R2.name}', '${BAKYT.name}', 'Друзья', 'spam',
       null, '[]', 'resolved', 'warned', 'Первое предупреждение', now() - interval '10 days', now() - interval '9 days');
    insert into public.profile_reports (reporter_id, target_id, reason, comment, created_at)
    values ('${R2.id}', '${BAKYT.id}', 'fake', 'Чужие фото в профиле', now() - interval '2 days');
    insert into public.chat_restrictions (user_id, warned_at, reason) values ('${BAKYT.id}', now() - interval '9 days', 'Первое предупреждение');
    insert into public.user_blocks (blocker_id, blocked_id) values ('${R1.id}', '${BAKYT.id}');
    insert into public.admin_audit_log (admin_id, action, entity, entity_id, old_value, new_value)
    values ('${MOD.id}', 'user.block', 'user', '${BAKYT.id}', '{"status": "active"}',
      '{"status": "blocked", "reason": "Мошенничество в переписке"}'),
      ('${MOD.id}', 'user.unblock', 'user', '${BAKYT.id}', '{"status": "blocked"}', '{"status": "active"}');
  `);
});

test.afterAll(() => {
  sql(`
    delete from public.chat_reports where reporter_id in (${ids}) or target_id in (${ids});
    delete from public.admin_audit_log where entity_id in (${ids});
    delete from auth.users where id in (${ids});
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test("the moderator opens the card from the row: reports, hints, history, no messages", async ({
  page,
}) => {
  await signIn(page, MOD.email);
  await open(page, `/admin/users?q=${encodeURIComponent(BAKYT.email)}`);
  await page.getByTestId("user-row").filter({ hasText: BAKYT.email }).click();
  await expect(page).toHaveURL(new RegExp(`card=${BAKYT.id}`));

  const card = page.getByTestId("user-card");
  await expect(card.getByRole("heading", { name: BAKYT.name })).toBeVisible();
  await expect(card.getByText(BAKYT.email)).toBeVisible();

  // The hint: three reports in 30 days (two about the chat, one about the profile).
  const flags = card.getByTestId("user-card-flags");
  await expect(flags.getByText("3+ жалобы за 30 дней")).toBeVisible();
  await expect(flags.getByText("Аккаунту меньше 7 дней")).toHaveCount(0);

  const safety = card.getByTestId("user-card-safety");
  await expect(safety.getByText("Переписка · Друзья · мошенничество")).toBeVisible();
  await expect(safety.getByText("«Просил перевести деньги на карту»")).toBeVisible();
  await expect(safety.getByText("предупреждение — Первое предупреждение")).toBeVisible();
  await expect(safety.getByText("«Чужие фото в профиле»")).toBeVisible();
  await expect(safety.getByText(/предупреждён/)).toBeVisible();
  await expect(safety.getByText("1 человек", { exact: true })).toBeVisible();
  // Only what the reports say: the messages attached to a chat report stay on /admin/chat.
  await expect(card.getByText(SECRET)).toHaveCount(0);

  const history = card.getByTestId("user-card-history");
  await expect(history.getByText("Пользователь заблокирован")).toBeVisible();
  await expect(history.getByText("Причина: Мошенничество в переписке")).toBeVisible();
  await expect(history.getByText("Пользователь разблокирован")).toBeVisible();

  // Closing the panel takes ?card away and keeps the search.
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);
  await expect(page).not.toHaveURL(/card=/);
  await expect(page).toHaveURL(/q=/);
  await signOut(page);
});

test("from a chat report on /admin/chat, «Карточка» opens the person's card", async ({ page }) => {
  await signIn(page, MOD.email);
  await open(page, "/admin/chat?tab=reports");
  const row = page.getByTestId("chat-report-row").filter({ hasText: BAKYT.name });
  await row.getByTestId("user-card-link").click();
  await expect(page).toHaveURL(new RegExp(`/admin/users\\?card=${BAKYT.id}`));
  await expect(
    page.getByTestId("user-card").getByRole("heading", { name: BAKYT.name }),
  ).toBeVisible();
  await signOut(page);
});

test("an ordinary user cannot read a card", async () => {
  const res = await rpcAs(R1.email, "staff_user_card", { p_user_id: BAKYT.id });
  expect(res.status).toBe(403);
  expect(JSON.stringify(res.body)).toContain("moderator_only");
});
