import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, rpcAs, runNotify, signIn, signOut, sql } from "./support/helpers";

// The trash and nobody left waiting (docs/trash.md, docs/account-deletion.md;
// health audit 2026-11-28): a tour with an open request is not deleted — by
// its organizer or by the team; a trip friends are gathering for a deleted
// tour is cancelled and its people are told; a tour deleted earlier with an
// open request says so in «Удалённые»; a shop that changed hands restores what
// its former account deleted; a deleted account's seller documents are removed.

const id = (n: number) => `e9f10000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const ORG_USER = { id: id(1), email: "rules-organizer@e2e.kg" };
const HOST = { id: id(2), email: "rules-host@e2e.kg", chat: 700_072 };
const FRIEND = { id: id(3), email: "rules-friend@e2e.kg", chat: 700_073 };
const SHOP_OLD = { id: id(4), email: "rules-shop-old@e2e.kg" };
const SHOP_NEW = { id: id(5), email: "rules-shop-new@e2e.kg" };
const LEAVER = { id: id(6), email: "rules-leaver@e2e.kg" };
const ORG = id(10);
const TOUR_BOOKED = id(11);
const TOUR_TRIP = id(12);
const TOUR_OLD = id(13);
const BOOKING = id(21);
const BOOKING_OLD = id(22);
const TRIP = id(31);
const SELLER = id(41);
const ITEM = id(42);
const DOC = `${LEAVER.id}/patent.pdf`;
const USERS = [ORG_USER, HOST, FRIEND, SHOP_OLD, SHOP_NEW, LEAVER];
const ids = USERS.map((u) => `'${u.id}'`).join(", ");

type Call = { method: string; chat_id?: number; text?: string };
const sentTo = async (chat: number) =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === chat,
  );
const entry = (page: import("@playwright/test").Page, title: string) =>
  page.getByTestId("trash-entry").filter({ hasText: title });
const tourCard = (page: import("@playwright/test").Page, title: string) =>
  page.locator('li:not([data-testid="trash-entry"])').filter({ hasText: title });

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Бакыт", "initial_mode": "organizer"}',
        now(), now() - interval '30 days'),
      ('${HOST.id}', '${HOST.email}', '${PASSWORD}', '{"name": "Айжан"}', now(), now() - interval '30 days'),
      ('${FRIEND.id}', '${FRIEND.email}', '${PASSWORD}', '{"name": "Дана"}', now(), now() - interval '30 days'),
      ('${SHOP_OLD.id}', '${SHOP_OLD.email}', '${PASSWORD}', '{"name": "Нурлан"}', now(), now() - interval '30 days'),
      ('${SHOP_NEW.id}', '${SHOP_NEW.email}', '${PASSWORD}', '{"name": "Асель"}', now(), now() - interval '30 days'),
      ('${LEAVER.id}', '${LEAVER.email}', '${PASSWORD}', '{"name": "Чынгыз"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Бакыт', last_name = 'Осмонов', username = 'bakyt_rules',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${ORG_USER.id}';
    update public.profiles set first_name = 'Айжан', name = 'Айжан', username = 'aizhan_rules',
      profile_completed_at = now(), social_onboarded_at = now() where id = '${HOST.id}';
    update public.profiles set first_name = 'Дана', name = 'Дана', username = 'dana_rules',
      profile_completed_at = now(), social_onboarded_at = now() where id = '${FRIEND.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${ORG_USER.id}', 'Бакыт Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 271');
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, published_at) values
      ('${TOUR_BOOKED}', '${ORG}', 'rules-booked', 'Тур с заявкой', 'Коротко.', 'Подробно.',
        9000, 8, 12, 'group', 'published', now()),
      ('${TOUR_TRIP}', '${ORG}', 'rules-trip', 'Тур с поездкой друзей', 'Коротко.', 'Подробно.',
        7000, 8, 12, 'group', 'published', now()),
      ('${TOUR_OLD}', '${ORG}', 'rules-old', 'Давно удалённый тур', 'Коротко.', 'Подробно.',
        5000, 8, 12, 'group', 'published', now());
    insert into public.tour_locations (tour_id, location_id)
    select t, 'e2000000-0000-0000-0000-000000000001' from unnest(array['${TOUR_BOOKED}', '${TOUR_TRIP}', '${TOUR_OLD}']::uuid[]) t;
    insert into public.bookings (id, tour_id, tourist_id, contact_name, contact_phone, desired_date,
      participants_count, status, status_changed_at) values
      ('${BOOKING}', '${TOUR_BOOKED}', '${HOST.id}', 'Айжан', '+996555000072', current_date + 14, 2, 'new', now()),
      ('${BOOKING_OLD}', '${TOUR_OLD}', '${HOST.id}', 'Айжан', '+996555000072', current_date + 15, 1, 'new', now());
    insert into public.group_trips (id, code, tour_id, host_id, desired_date, seats)
    values ('${TRIP}', 'e9f1000000000000ab31', '${TOUR_TRIP}', '${HOST.id}', current_date + 20, 3);
    insert into public.group_trip_members (trip_id, user_id, status)
    values ('${TRIP}', '${HOST.id}', 'joined'), ('${TRIP}', '${FRIEND.id}', 'joined');
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${HOST.id}', ${HOST.chat}, ${HOST.chat}, true),
      ('${FRIEND.id}', ${FRIEND.chat}, ${FRIEND.chat}, true);
    -- A tour deleted while it had an open request, as could happen before the rule.
    alter table public.tours disable trigger tours_trash;
    update public.tours set deleted_at = now() - interval '2 days' where id = '${TOUR_OLD}';
    alter table public.tours enable trigger tours_trash;
    insert into public.trash (kind, entity_id, title, owner_id, deleted_by, by_owner, deleted_at)
    values ('tour', '${TOUR_OLD}', 'Давно удалённый тур', '${ORG_USER.id}', '${ORG_USER.id}', true, now() - interval '2 days');
    update public.site_flags set is_on = true where key = 'shop';
    insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active)
    values ('${SELLER}', 'rules-shop', 'Перевал', 'rental', 'Бишкек', '${SHOP_OLD.id}', true);
    insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, photos, is_active, status)
    values ('${ITEM}', '${SELLER}', (select id from public.shop_categories order by sort_order limit 1),
      'rules-stove', 'Горелка газовая', 2500, '{/demo/kyrgyzstan.jpg}', true, 'published');
    insert into storage.objects (bucket_id, name, owner) values ('shop-documents', '${DOC}', '${LEAVER.id}');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.trash where entity_id in ('${TOUR_BOOKED}', '${TOUR_TRIP}', '${TOUR_OLD}', '${ITEM}');
    delete from public.storage_purge where path = '${DOC}';
    delete from storage.objects where bucket_id = 'shop-documents' and name = '${DOC}';
    delete from public.telegram_social_notifications where user_id in (${ids});
    delete from public.bookings where id in ('${BOOKING}', '${BOOKING_OLD}');
    delete from public.tours where organizer_id = '${ORG}';
    delete from public.shop_items where seller_id = '${SELLER}';
    delete from public.shop_sellers where id = '${SELLER}';
    delete from auth.users where id in (${ids});
  `);
});

test("a tour with an open request is not deleted — by its organizer or by the team", async ({
  page,
}) => {
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/tours");
  const card = tourCard(page, "Тур с заявкой");
  await card.getByRole("button", { name: "Удалить" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
  await expect(page.getByText("На тур есть открытые заявки")).toBeVisible();
  await expect(card).toHaveCount(1);
  await expect(entry(page, "Тур с заявкой")).toHaveCount(0);
  expect(sql(`select deleted_at is null from public.tours where id = '${TOUR_BOOKED}'`)).toBe("t");

  // The team is refused too.
  const refused = await rpcAs("admin@e2e.kg", "admin_delete_tour", { _tour_id: TOUR_BOOKED });
  expect(refused.status).toBeGreaterThanOrEqual(400);
  expect(JSON.stringify(refused.body)).toContain("tour_open_bookings");

  // One deleted before the rule says that requests wait, and comes back.
  const old = entry(page, "Давно удалённый тур");
  await expect(old.getByTestId("trash-open-bookings")).toContainText(
    "Открытых заявок: 1. Восстановите тур, чтобы ответить на них",
  );
  await old.getByRole("button", { name: "Восстановить" }).click();
  await expect(page.getByText("Восстановлено: «Давно удалённый тур»")).toBeVisible();
  await expect(tourCard(page, "Давно удалённый тур")).toHaveCount(1);
  await signOut(page);
});

test("a trip gathering for the tour is cancelled when the tour is deleted; its people are told", async ({
  page,
}) => {
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/tours");
  await tourCard(page, "Тур с поездкой друзей").getByRole("button", { name: "Удалить" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
  await expect(entry(page, "Тур с поездкой друзей")).toBeVisible();
  await signOut(page);
  expect(sql(`select status from public.group_trips where id = '${TRIP}'`)).toBe("cancelled");

  // The friend who joined: the bell and Telegram.
  await signIn(page, FRIEND.email);
  await open(page, "/account/friends");
  await page.locator("[data-testid=notifications-bell]:visible").click();
  await expect(
    page.getByTestId("notification").filter({ hasText: "Тур с поездкой друзей" }),
  ).toContainText("отменена: тур снят с сайта");
  await signOut(page);
  await runNotify();
  for (const who of [HOST, FRIEND]) {
    const told = (await sentTo(who.chat)).filter((m) => m.text?.includes("Поездка отменена"));
    expect(told, who.email).toHaveLength(1);
    expect(told[0]!.text).toContain("Тур с поездкой друзей");
  }
});

test("a shop that changed hands: its present account restores what the former one deleted", async ({
  page,
}) => {
  expect((await rpcAs(SHOP_OLD.email, "seller_delete_shop_item", { p_id: ITEM })).status).toBe(200);
  sql(`update public.shop_sellers set user_id = '${SHOP_NEW.id}' where id = '${SELLER}'`);

  await signIn(page, SHOP_NEW.email);
  await open(page, "/shop-cabinet");
  const deleted = entry(page, "Горелка газовая");
  await deleted.getByRole("button", { name: "Восстановить" }).click();
  await expect(page.getByText("Восстановлено: «Горелка газовая»")).toBeVisible();
  await expect(
    page.getByTestId("shop-cabinet-item").filter({ hasText: "Горелка газовая" }),
  ).toHaveCount(1);
  await signOut(page);
  expect(sql(`select count(*) from public.shop_items where id = '${ITEM}'`)).toBe("1");
});

test("an account deleted: the document of its «Стать продавцом» form is removed", async () => {
  expect((await rpcAs(LEAVER.email, "delete_own_account", {})).status).toBeLessThan(300);
  expect(sql(`select count(*) from auth.users where id = '${LEAVER.id}'`)).toBe("0");
  expect(sql(`select string_agg(bucket || '/' || path, ',') from public.storage_purge`)).toBe(
    `shop-documents/${DOC}`,
  );
  // The bot removes the file on its next run.
  await runNotify();
  expect(sql(`select count(*) from public.storage_purge`)).toBe("0");
  expect(
    sql(
      `select count(*) from storage.objects where bucket_id = 'shop-documents' and name = '${DOC}'`,
    ),
  ).toBe("0");
});
