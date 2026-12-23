import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, SUPABASE_URL, open, runNotify, signIn, signOut, sql } from "./support/helpers";

// The trash (docs/trash.md): a deleted tour or shop item waits 14 days in
// «Удалённые» and may be restored; the team sees everything in «Корзина»; two
// days before the end the author gets a Telegram message; then it is wiped
// out together with its photo files — also when Storage fails for a while.

const id = (n: number) => `e9f00000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const MOD = { id: id(1), email: "trash-moderator@e2e.kg" };
const ORG_USER = { id: id(2), email: "trash-organizer@e2e.kg" };
const SHOP_USER = { id: id(3), email: "trash-shop@e2e.kg" };
const ADMIN = { email: "admin@e2e.kg" };
const ORG = id(4);
const TOUR = id(5);
const TOUR2 = id(6);
const SELLER = id(7);
const ITEM = id(8);
const CHAT = 700_051;
const COVER = `${ORG_USER.id}/trash-cover.jpg`;
const STUCK = `${ORG_USER.id}/trash-stuck.jpg`;

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
const telegramCalls = async () =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram;

const entry = (page: import("@playwright/test").Page, title: string) =>
  page.getByTestId("trash-entry").filter({ hasText: title });
/** A tour's card in «Мои туры» (not its entry in «Удалённые»). */
const tourCard = (page: import("@playwright/test").Page, title: string) =>
  page.locator('li:not([data-testid="trash-entry"])').filter({ hasText: title });

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    delete from public.trash;
    delete from public.storage_purge;
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Айгуль"}', now(), now() - interval '30 days'),
      ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Бакыт", "initial_mode": "organizer"}',
        now(), now() - interval '30 days'),
      ('${SHOP_USER.id}', '${SHOP_USER.email}', '${PASSWORD}', '{"name": "Нурлан"}', now(), now() - interval '30 days');
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    update public.profiles set first_name = 'Бакыт', last_name = 'Осмонов', username = 'bakyt_trash',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${ORG_USER.id}', 'Бакыт Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 251');
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${ORG_USER.id}', ${CHAT}, ${CHAT}, true);
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, published_at) values
      ('${TOUR}', '${ORG}', 'trash-ala-kul', 'Поход на Ала-Куль', 'Коротко.', 'Подробно.',
        9000, 8, 12, 'group', 'published', now()),
      ('${TOUR2}', '${ORG}', 'trash-old', 'Старый тур', 'Коротко.', 'Подробно.',
        5000, 8, 12, 'group', 'published', now());
    insert into public.tour_media (tour_id, url, is_cover, sort_order)
    values ('${TOUR}', '${SUPABASE_URL}/storage/v1/object/public/tour-media/${COVER}', true, 0);
    insert into storage.objects (bucket_id, name, owner) values ('tour-media', '${COVER}', '${ORG_USER.id}');
    insert into public.tour_locations (tour_id, location_id)
    values ('${TOUR}', 'e2000000-0000-0000-0000-000000000001'), ('${TOUR2}', 'e2000000-0000-0000-0000-000000000001');
    update public.site_flags set is_on = true where key = 'shop';
    insert into public.shop_sellers (id, slug, name, kind, city, user_id, is_active)
    values ('${SELLER}', 'trash-shop', 'Перевал', 'rental', 'Бишкек', '${SHOP_USER.id}', true);
    insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, photos, is_active, status)
    values ('${ITEM}', '${SELLER}', (select id from public.shop_categories order by sort_order limit 1),
      'lamp', 'Фонарь налобный', 1200, '{/demo/kyrgyzstan.jpg}', true, 'published');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.trash;
    delete from public.storage_purge;
    delete from storage.objects where bucket_id = 'tour-media' and name in ('${COVER}', '${STUCK}');
    delete from public.telegram_notifications where user_id = '${ORG_USER.id}';
    delete from public.tours where organizer_id = '${ORG}';
    delete from public.shop_items where seller_id = '${SELLER}';
    delete from public.shop_sellers where id = '${SELLER}';
    delete from auth.users where id in ('${MOD.id}', '${ORG_USER.id}', '${SHOP_USER.id}');
  `);
});

test("the organizer deletes a tour: warned, it waits in «Удалённые», comes back", async ({
  page,
}) => {
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/tours");
  const card = tourCard(page, "Поход на Ала-Куль");
  await card.getByRole("button", { name: "Удалить" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Через 14 дней он сотрётся насовсем вместе с фото");
  await dialog.getByRole("button", { name: "Удалить" }).click();
  await expect(card).toHaveCount(0);

  const trash = page.getByTestId("owner-trash");
  await expect(trash).toContainText("Удалённые");
  const deleted = entry(page, "Поход на Ала-Куль");
  await expect(deleted.getByTestId("trash-when")).toContainText("Сотрётся насовсем");
  expect(
    sql(
      `select (purge_after - now() > interval '13 days')::text from public.trash where entity_id = '${TOUR}'`,
    ),
  ).toBe("true");

  // Back: on the site and in the list again.
  await deleted.getByRole("button", { name: "Восстановить" }).click();
  await expect(page.getByText("Восстановлено: «Поход на Ала-Куль»")).toBeVisible();
  await expect(tourCard(page, "Поход на Ала-Куль")).toHaveCount(1);
  expect(sql(`select deleted_at is null from public.tours where id = '${TOUR}'`)).toBe("t");

  // Deleted again for the next tests.
  await tourCard(page, "Поход на Ала-Куль").getByRole("button", { name: "Удалить" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
  await expect(entry(page, "Поход на Ала-Куль")).toBeVisible();
  await signOut(page);
});

test("a shop deletes a thing: it waits in «Удалённые» with its photo", async ({ page }) => {
  await signIn(page, SHOP_USER.email);
  await open(page, "/shop-cabinet");
  const row = page.getByTestId("shop-cabinet-item").filter({ hasText: "Фонарь налобный" });
  await row.getByRole("button", { name: "Удалить" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("попадёт в «Удалённые»");
  await dialog.getByRole("button", { name: "Удалить" }).click();
  await expect(row).toHaveCount(0);
  await expect(entry(page, "Фонарь налобный")).toBeVisible();
  expect(sql(`select count(*) from public.shop_items where id = '${ITEM}'`)).toBe("0");
  await signOut(page);
});

test("«Корзина»: the team sees all; a moderator restores, an admin wipes out", async ({ page }) => {
  // A tour deleted by nobody known, as the tours deleted before the trash are
  // (the organizer cannot restore it).
  sql(`update public.tours set deleted_at = now() where id = '${TOUR2}'`);

  await signIn(page, MOD.email);
  await open(page, "/admin/trash");
  await expect(page.getByRole("heading", { level: 1, name: /Корзина/ })).toBeVisible();
  await expect(entry(page, "Поход на Ала-Куль")).toContainText("Бакыт Тур");
  await expect(entry(page, "Поход на Ала-Куль")).toContainText("удалил автор");
  await expect(entry(page, "Фонарь налобный")).toContainText("Перевал");
  await page.getByRole("tab", { name: /Товары/ }).click();
  await expect(page.getByTestId("trash-entry")).toHaveCount(1);
  // A moderator restores; only an admin wipes out.
  await expect(page.getByRole("button", { name: "Стереть сейчас" })).toHaveCount(0);
  await entry(page, "Фонарь налобный").getByRole("button", { name: "Восстановить" }).click();
  await expect(page.getByText("Восстановлено: «Фонарь налобный»")).toBeVisible();
  expect(sql(`select title_ru || ':' || status from public.shop_items where id = '${ITEM}'`)).toBe(
    "Фонарь налобный:published",
  );
  await signOut(page);

  // The organizer sees it without «Восстановить» — and is not told that the
  // team deleted it (health audit HA-0040).
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/tours");
  await expect(entry(page, "Старый тур")).toContainText("Чтобы вернуть, напишите нам");
  await expect(entry(page, "Старый тур")).not.toContainText("команда Tourricon");
  await expect(entry(page, "Старый тур").getByRole("button", { name: "Восстановить" })).toHaveCount(
    0,
  );
  // One the team did delete says so.
  sql(`update public.trash set deleted_by = '${MOD.id}' where entity_id = '${TOUR2}'`);
  await open(page, "/organizer/tours");
  await expect(entry(page, "Старый тур")).toContainText("Удалила команда Tourricon");
  await signOut(page);

  await signIn(page, ADMIN.email);
  await open(page, "/admin/trash");
  await entry(page, "Старый тур").getByRole("button", { name: "Стереть сейчас" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Стереть «Старый тур» насовсем?");
  await dialog.getByRole("button", { name: "Стереть сейчас" }).click();
  await expect(page.getByText("Стёрто: «Старый тур»")).toBeVisible();
  await expect(entry(page, "Старый тур")).toHaveCount(0);
  expect(sql(`select count(*) from public.tours where id = '${TOUR2}'`)).toBe("0");
  await signOut(page);
});

test("two days before: a message in Telegram; then the tour is wiped out with its photo", async () => {
  sql(`update public.trash set purge_after = now() + interval '1 day' where entity_id = '${TOUR}'`);
  expect(sql(`select public.trash_daily() ->> 'warned'`)).toBe("1");
  await runNotify();
  const message = (await telegramCalls()).find(
    (c) => c.method === "sendMessage" && c.chat_id === CHAT && c.text?.includes("скоро сотрётся"),
  );
  expect(message?.text).toContain("«Поход на Ала-Куль» сотрётся вместе с фото");
  expect(message?.text).toContain("«Мои туры» → «Удалённые»");
  const button = message?.reply_markup?.inline_keyboard?.flat()[0];
  expect(button?.text).toBe("Открыть «Удалённые»");
  expect(button?.web_app?.url ?? button?.url).toMatch(/\/organizer\/tours$/);

  // In time: wiped out; the bot removes the photo file.
  sql(
    `update public.trash set purge_after = now() - interval '1 minute' where entity_id = '${TOUR}'`,
  );
  expect(sql(`select public.trash_daily() ->> 'purged'`)).toBe("1");
  expect(sql(`select count(*) from public.tours where id = '${TOUR}'`)).toBe("0");
  expect(sql(`select string_agg(bucket || '/' || path, ',') from public.storage_purge`)).toBe(
    `tour-media/${COVER}`,
  );
  await runNotify();
  expect(sql(`select count(*) from public.storage_purge`)).toBe("0");
  expect(
    sql(
      `select count(*) from storage.objects where bucket_id = 'tour-media' and name = '${COVER}'`,
    ),
  ).toBe("0");
});

test("Storage fails for a while: the file keeps its turn and goes once Storage works", async () => {
  const attempts = () => sql(`select attempts from public.storage_purge where path = '${STUCK}'`);
  // The next attempt's time has come (the schedule: supabase/tests/cc_trash_retry_test.sql).
  const due = () => sql(`update public.storage_purge set next_attempt_at = now()`);
  // The stand-in removes a file by deleting its row: with this it answers 500.
  sql(`
    insert into storage.objects (bucket_id, name, owner) values ('tour-media', '${STUCK}', '${ORG_USER.id}');
    insert into public.storage_purge (bucket, path) values ('tour-media', '${STUCK}');
    create function storage.e2e_down() returns trigger language plpgsql as
      $$ begin raise exception 'e2e: Storage is down'; end $$;
    create trigger e2e_down before delete on storage.objects
      for each row when (old.name = '${STUCK}') execute function storage.e2e_down();
  `);
  try {
    for (let n = 1; n <= 6; n++) {
      due();
      await runNotify();
      expect(attempts()).toBe(String(n));
    }
    // Right after an attempt the file is not due: a run leaves it alone.
    await runNotify();
    expect(attempts()).toBe("6");
  } finally {
    sql(`drop trigger e2e_down on storage.objects; drop function storage.e2e_down()`);
  }

  due();
  await runNotify();
  expect(sql(`select count(*) from storage.objects where name = '${STUCK}'`)).toBe("0");
  expect(sql(`select count(*) from public.storage_purge`)).toBe("0");
});
