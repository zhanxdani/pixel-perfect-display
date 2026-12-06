import { expect, test } from "@playwright/test";
import { PASSWORD, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// Experience for tours (docs/xp.md, «Опыт за туры, отзывы и конкурсы»): the
// organizer marks the tour «Тур проведён» in the cabinet — the traveller gets
// 100 and «Первый тур» at once. The traveller marks another booking himself —
// no experience yet, the organizer gets the notification, sees «Отметил
// турист» in the list and «Оспорить» on the request; disputed, the mark gives
// nothing even when its week is over.

const id = (n: number) => `e9f50000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const TOURIST = { id: id(1), email: "xp-auto-tourist@e2e.kg" };
const ORG_USER = { id: id(2), email: "xp-auto-organizer@e2e.kg" };
const ORG = id(3);
const TOUR = id(4);
const BY_ORGANIZER = id(5);
const BY_TOURIST = id(6);

type MyXp = { total: number; achievements: { code: string }[] };
const myXp = async () => {
  const r = await rpcAs(TOURIST.email, "get_my_xp", {});
  expect(r.status).toBe(200);
  return r.body as MyXp;
};

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${TOURIST.id}', '${TOURIST.email}', '${PASSWORD}', '{"name": "Айбек"}', now(), now() - interval '30 days'),
      ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Нургуль", "initial_mode": "organizer"}',
        now(), now() - interval '30 days');
    update public.profiles set first_name = 'Айбек', last_name = 'Тестов', username = 'aibek_xp_auto',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${TOURIST.id}';
    update public.profiles set first_name = 'Нургуль', username = 'nurgul_xp_auto', active_mode = 'organizer'
      where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${ORG_USER.id}', 'Опыт Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 551');
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, published_at)
    values ('${TOUR}', '${ORG}', 'xp-auto-ala-archa', 'Ала-Арча за день', 'Коротко.', 'Подробно.',
      3000, 8, 12, 'group', 'published', now());
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
      participants_count, status, status_changed_at)
    values
      ('${BY_ORGANIZER}', '${TOUR}', '${TOURIST.id}', 'Айбек Первый', '+996555000551', current_date - 3, 1,
        'accepted', now()),
      ('${BY_TOURIST}', '${TOUR}', '${TOURIST.id}', 'Айбек Второй', '+996555000552', current_date - 1, 1,
        'accepted', now());
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.booking_emails where booking_id in ('${BY_ORGANIZER}', '${BY_TOURIST}');
    delete from public.telegram_notifications where booking_id in ('${BY_ORGANIZER}', '${BY_TOURIST}');
    delete from public.bookings where id in ('${BY_ORGANIZER}', '${BY_TOURIST}');
    delete from public.tours where id = '${TOUR}';
    delete from public.organizer_profiles where id = '${ORG}';
    delete from auth.users where id in ('${TOURIST.id}', '${ORG_USER.id}');
  `);
});

test("the organizer marks «Тур проведён»: the traveller gets 100 and «Первый тур» at once", async ({
  page,
}) => {
  expect((await myXp()).total).toBe(0);

  await signIn(page, ORG_USER.email);
  await open(page, `/organizer/bookings?id=${BY_ORGANIZER}`);
  await page.getByRole("button", { name: "Тур проведён" }).click();
  await expect(page.getByRole("dialog").getByText("Тур состоялся").first()).toBeVisible();
  // The organizer's own mark: nothing to dispute.
  await expect(page.getByTestId("xp-mark")).toHaveCount(0);
  await signOut(page);

  const xp = await myXp();
  // 100 for the tour and the bonuses of its achievements: «Первый тур», and
  // «Зимний» when the test runs from December to February.
  const codes = xp.achievements.map((a) => a.code);
  expect(codes).toContain("first_tour");
  const bonuses = Number(
    sql(`select coalesce(sum(bonus), 0) from public.xp_achievements
      where code in (${codes.map((c) => `'${c}'`).join(", ")})`),
  );
  expect(xp.total).toBe(100 + bonuses);
  // The organizer gets nothing for his own tour.
  expect(
    sql(`select coalesce(sum(amount), 0) from public.xp_ledger where user_id = '${ORG_USER.id}'`),
  ).toBe("0");
});

test("the traveller marks it himself: no experience yet, the organizer sees «Оспорить» and disputes", async ({
  page,
}) => {
  const before = (await myXp()).total;
  const marked = await rpcAs(TOURIST.email, "change_booking_status", {
    booking_id: BY_TOURIST,
    new_status: "completed",
  });
  expect(marked.status).toBeLessThan(300);
  expect((await myXp()).total).toBe(before);
  // The organizer is told: the email (and Telegram, if linked) with «Оспорить».
  expect(
    sql(`select count(*) from public.booking_emails
      where booking_id = '${BY_TOURIST}' and kind = 'xp_tourist_completed'`),
  ).toBe("1");

  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/bookings");
  const row = page.getByRole("button").filter({ hasText: "Айбек Второй" });
  await expect(row.getByTestId("xp-mark-badge")).toHaveText("Отметил турист");
  await expect(
    page.getByRole("button").filter({ hasText: "Айбек Первый" }).getByTestId("xp-mark-badge"),
  ).toHaveCount(0);

  await row.click();
  const mark = page.getByTestId("xp-mark");
  await expect(mark).toContainText("Турист отметил тур состоявшимся");
  await mark.getByRole("button", { name: "Оспорить" }).click();
  await mark.getByLabel("Что случилось (необязательно)").fill("Турист не приехал");
  await mark.getByRole("button", { name: "Оспорить отметку" }).click();
  await expect(mark.getByTestId("xp-mark-disputed")).toContainText("Вы оспорили отметку");
  await expect(mark.getByRole("button", { name: "Оспорить" })).toHaveCount(0);
  await signOut(page);

  expect(
    sql(
      `select dispute_note from public.xp_booking_completions where booking_id = '${BY_TOURIST}'`,
    ),
  ).toBe("Турист не приехал");

  // The week is over: a disputed mark still gives nothing.
  sql(`update public.xp_booking_completions set award_after = now() - interval '1 minute'
    where booking_id = '${BY_TOURIST}'`);
  sql(`select public.xp_award_due()`);
  expect((await myXp()).total).toBe(before);
});
