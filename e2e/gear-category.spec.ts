import { expect, test } from "@playwright/test";
import { PASSWORD, open, signIn, signOut, sql } from "./support/helpers";

// «Снаряжение» among the kinds of tours (docs/shop.md, «Снаряжение среди видов
// туров»): the category type-gear (once «Все для туриста») is the shop's place
// in the row. Its tile on the home page and its chip in the catalog lead to
// /shop; the tour form does not offer it; with the shop hidden, both are gone.
// The stand's categories come from the seed, so the test adds it as it is on
// the live site after supabase/migrations/20261127100000_cc_gear_category.sql.

const GEAR = "e9e00000-0000-0000-0000-0000000000a1";
/** An organizer with a complete profile: the tour form opens straight away. */
const ORG_USER = { id: "e9e00000-0000-0000-0000-0000000000b1", email: "gear-org@e2e.kg" };

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.beforeAll(() => {
  sql(`
    insert into public.categories (id, name_ru, name_en, names, slug, icon, sort_order, is_active)
    values ('${GEAR}', 'Снаряжение', 'Gear', '{"ky": "Жабдуулар"}', 'type-gear', 'backpack', 120, true);
    update public.site_flags set is_on = true where key = 'shop';
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Гульнара", "initial_mode": "organizer"}',
      now(), now() - interval '30 days');
    update public.profiles set first_name = 'Гульнара', last_name = 'Асанова', username = 'gear_org',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (user_id, display_name, type, region_id, city, phone)
    values ('${ORG_USER.id}', 'Гульнара Тур', 'individual', 'e1000000-0000-0000-0000-000000000001',
      'Бишкек', '+996 555 900 200');
  `);
});

test.afterAll(() => {
  sql(`
    delete from public.categories where id = '${GEAR}';
    delete from auth.users where id = '${ORG_USER.id}';
    update public.site_flags set is_on = true where key = 'shop';
  `);
});

const gearTile = (page: import("@playwright/test").Page) =>
  page.getByTestId("story-strip").locator("a[data-shop]");

test("the home page: the «Снаряжение» tile leads to the shop", async ({ page }) => {
  await open(page, "/");
  const tile = gearTile(page);
  await expect(tile).toHaveAttribute("href", "/shop");
  await expect(tile).toContainText("Снаряжение");
  await expect(tile).toContainText("продажа и прокат");
  await tile.click();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByRole("heading", { level: 1, name: "Снаряжение" })).toBeVisible();

  // In English and Kyrgyz too.
  await open(page, "/en");
  await expect(gearTile(page)).toHaveAttribute("href", "/en/shop");
  await expect(gearTile(page)).toContainText("Gear");
  await open(page, "/ky");
  await expect(gearTile(page)).toHaveAttribute("href", "/ky/shop");
  await expect(gearTile(page)).toContainText("Жабдуулар");
});

test("rent off on the whole site: the tile does not promise it", async ({ page }) => {
  // Health audit HA-0036 (docs/shop.md, «Прокат выключен»).
  sql(`update public.site_flags set is_on = false where key = 'shop_rent'`);
  try {
    await open(page, "/");
    await expect(gearTile(page)).toContainText("от магазинов Кыргызстана");
    await expect(gearTile(page)).not.toContainText("прокат");
    await open(page, "/en");
    await expect(gearTile(page)).toContainText("from local shops");
    await expect(gearTile(page)).not.toContainText("rent");
    await open(page, "/ky");
    await expect(gearTile(page)).toContainText("жергиликтүү дүкөндөрдөн");
    await expect(gearTile(page)).not.toContainText("ижара");
  } finally {
    sql(`update public.site_flags set is_on = true where key = 'shop_rent'`);
  }
});

test("the catalog: a link to the shop after the kinds, not a filter", async ({ page }) => {
  await open(page, "/tours");
  const kinds = page.getByRole("group", { name: "Тип тура" });
  await expect(kinds.getByRole("button", { name: /Снаряжение/ })).toHaveCount(0);
  const link = page.getByTestId("catalog-gear");
  await expect(link).toHaveAttribute("href", "/shop");
  await expect(link).toHaveText("Снаряжение");
  await open(page, "/en/tours");
  await expect(page.getByTestId("catalog-gear")).toHaveAttribute("href", "/en/shop");
});

test("the tour form does not offer «Снаряжение» as a kind", async ({ page }) => {
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/tours/new");
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  const kinds = page.getByRole("radiogroup", { name: "Вид тура" });
  await expect(kinds.getByRole("radio").first()).toBeVisible();
  await expect(kinds.getByRole("radio", { name: "Снаряжение" })).toHaveCount(0);
  await signOut(page);
});

test("the shop hidden: no tile, no link", async ({ page }) => {
  sql(`update public.site_flags set is_on = false where key = 'shop'`);
  try {
    await open(page, "/");
    await expect(page.getByTestId("story-strip")).toBeVisible();
    await expect(gearTile(page)).toHaveCount(0);
    await open(page, "/tours");
    await expect(page.getByRole("group", { name: "Тип тура" })).toBeVisible();
    await expect(page.getByTestId("catalog-gear")).toHaveCount(0);
  } finally {
    sql(`update public.site_flags set is_on = true where key = 'shop'`);
  }
});
