import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, SUPABASE_URL, open, signIn, sql } from "./support/helpers";

// Comparing versions of a tour on moderation (docs/moderators.md, «Что
// изменилось»): the organizer changes the price and the description of a
// published tour; the moderator sees exactly these changes. Behind the flag
// review_diff (docs/flags.md), switched on for the staff here.

const id = (n: number) => `ee000000-0000-0000-0000-00000000000${n}`;
const MOD = { id: id(1), email: "diff-moderator@e2e.kg" };
const ORG_USER = { id: id(2), email: "diff-organizer@e2e.kg" };
const ORG = id(3);
const TOUR = id(4); // published, then edited by the organizer
const NO_BASE = id(5); // edited, but never compared before
const BEFORE = "Маршрут через сосновый лес к водопаду.";
const AFTER = "Маршрут через еловый лес к водопаду. Обед у реки.";
// The organizer's own upload: save_tour keeps only the organizer's photos.
const PHOTO = `${SUPABASE_URL}/storage/v1/object/public/tour-media/${ORG_USER.id}/cover.jpg`;

const diffTab = (page: Page) => page.getByRole("tab", { name: "Что изменилось" });
const section = (page: Page, key: string) => page.getByTestId(`diff-${key}`);

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Айгуль"}', now(), now() - interval '30 days'),
      ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Нурлан", "initial_mode": "organizer"}',
        now(), now() - interval '30 days');
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    update public.profiles set first_name = 'Нурлан', last_name = 'Асанов', username = 'nurlan_diff',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${ORG_USER.id}', 'Нурлан Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 300');
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${ORG_USER.id}', 700077, 700077, true);
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, edited_after_review)
    values
      ('${TOUR}', '${ORG}', 'diff-tour', 'Поход к водопаду Ак-Сай', 'Однодневный поход.', '${BEFORE}',
        5000, 8, 12, 'group', 'pending_review', false),
      ('${NO_BASE}', '${ORG}', 'diff-tour-no-base', 'Поход без сравнения', 'Однодневный поход.', 'Текст.',
        3000, 8, 12, 'group', 'pending_review', true);
    insert into public.tour_media (tour_id, url, is_cover, sort_order)
    select t, '${PHOTO}', true, 0 from unnest(array['${TOUR}', '${NO_BASE}']::uuid[]) t;
    insert into public.tour_locations (tour_id, location_id)
    select t, 'e2000000-0000-0000-0000-000000000001' from unnest(array['${TOUR}', '${NO_BASE}']::uuid[]) t;
    insert into public.tour_categories (tour_id, category_id)
    select t, 'e3000000-0000-0000-0000-000000000001' from unnest(array['${TOUR}', '${NO_BASE}']::uuid[]) t;
    -- Published by moderation: the version to compare with.
    update public.tours set status = 'published', published_at = now() - interval '3 days' where id = '${TOUR}';
    update public.site_flags set audience = 'staff' where key = 'review_diff';
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    update public.site_flags set audience = 'off' where key = 'review_diff';
    delete from public.telegram_notifications where user_id = '${ORG_USER.id}';
    delete from public.tours where organizer_id = '${ORG}';
    delete from public.admin_audit_log where admin_id = '${MOD.id}';
    delete from auth.users where id in ('${MOD.id}', '${ORG_USER.id}');
  `);
});

test("1) the organizer changes the price and the description of a published tour", async ({
  page,
}) => {
  expect(sql(`select count(*) from public.tour_review_snapshots where tour_id = '${TOUR}'`)).toBe(
    "1",
  );

  await signIn(page, ORG_USER.email);
  await open(page, `/organizer/tours/${TOUR}/edit`);
  await page.getByTestId("step-program").click();
  await page.locator("#tr-descr").fill(AFTER);
  await page.getByTestId("step-price").click();
  await page.locator("#tr-price").fill("6500");
  // A published tour goes back to moderation when saved.
  await page.getByRole("button", { name: "Сохранить изменения" }).click();
  await expect
    .poll(() =>
      sql(
        `select status || ' ' || edited_after_review || ' ' || price_kgs from public.tours where id = '${TOUR}'`,
      ),
    )
    .toBe("pending_review true 6500");
});

test("2) the moderator sees exactly the price and the description", async ({ page }) => {
  await signIn(page, MOD.email);
  await open(page, `/admin/moderation/${TOUR}`);
  await expect(diffTab(page)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("tour-diff")).toContainText("Изменено разделов: 2.");

  // The price: was and is, large.
  await expect(section(page, "details")).toHaveAttribute("data-changed", "true");
  const price = page.getByTestId("diff-price");
  await expect(price.locator("del")).toHaveText(/^5\s000 сом$/);
  await expect(price.locator("ins")).toHaveText(/^6\s500 сом$/);

  // The description: word by word.
  const descriptions = section(page, "descriptions");
  await expect(descriptions).toHaveAttribute("data-changed", "true");
  await expect(descriptions.locator("del")).toHaveText(["сосновый"]);
  await expect(descriptions.locator("ins")).toHaveText(["еловый", " Обед у реки."]);

  // Everything else: folded, «без изменений».
  for (const key of ["title", "kind", "places", "photos", "program", "lists", "translations"]) {
    await expect(section(page, key)).toHaveAttribute("data-changed", "false");
  }
  await section(page, "title").locator("summary").click();
  await expect(section(page, "title")).toContainText("Поход к водопаду Ак-Сай");

  // The whole tour is one tab away.
  await page.getByRole("tab", { name: "Тур целиком" }).click();
  await expect(page.getByTestId("tour-diff")).toHaveCount(0);
  await expect(page.getByText(AFTER).first()).toBeVisible();

  // Published: the new version is what the next comparison starts from.
  await page.getByRole("button", { name: "Опубликовать" }).first().click();
  await expect(page.getByText("Тур опубликован и появился в каталоге.")).toBeVisible();
  expect(
    sql(
      `select snapshot ->> 'price_kgs' from public.tour_review_snapshots where tour_id = '${TOUR}' order by created_at desc limit 1`,
    ),
  ).toBe("6500");
  await expect(diffTab(page)).toHaveCount(0);
});

test("3) a tour never compared: the comparison comes after the next publishing", async ({
  page,
}) => {
  await signIn(page, MOD.email);
  await open(page, `/admin/moderation/${NO_BASE}`);
  await expect(diffTab(page)).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("tour-diff-none")).toHaveText(
    "Сравнение появится после следующей публикации.",
  );
});

test("4) with the flag off there is no tab", async ({ page }) => {
  sql(`update public.site_flags set audience = 'off' where key = 'review_diff'`);
  await signIn(page, MOD.email);
  await open(page, `/admin/moderation/${NO_BASE}`);
  await expect(
    page.getByRole("heading", { level: 1, name: "Поход без сравнения" }).first(),
  ).toBeVisible();
  await expect(diffTab(page)).toHaveCount(0);
  await expect(page.getByTestId("tour-diff-none")).toHaveCount(0);
});
