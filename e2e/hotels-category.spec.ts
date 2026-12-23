import { expect, test } from "@playwright/test";
import { PASSWORD, open, signIn, signOut, sql } from "./support/helpers";

// «Отели» among the kinds of tours (docs/hotels-plan.md): the category
// type-hotels is the tile of /hotels, not a kind of tour: on the home page with
// the flag «hotels» only, and never in the tour form.

const HOTELS = "e9f50000-0000-0000-0000-0000000000a1";
/** An organizer with a complete profile: the tour form opens straight away. */
const ORG_USER = { id: "e9f50000-0000-0000-0000-0000000000b1", email: "hotels-org@e2e.kg" };

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

const flag = (audience: "off" | "all") =>
  sql(`update public.site_flags set audience = '${audience}' where key = 'hotels'`);

const clean = () =>
  sql(`
    update public.site_flags set audience = 'off' where key = 'hotels';
    delete from public.categories where slug = 'type-hotels';
    delete from auth.users where id = '${ORG_USER.id}';
  `);

test.beforeAll(() => {
  // After a failed test Playwright runs this again in a new worker.
  clean();
  sql(`
    insert into public.categories (id, name_ru, name_en, names, slug, icon, sort_order, is_active)
    values ('${HOTELS}', 'Отели', 'Hotels', '{"ky": "Мейманканалар"}', 'type-hotels', 'tent', 110, true);
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${ORG_USER.id}', '${ORG_USER.email}', '${PASSWORD}', '{"name": "Мээрим", "initial_mode": "organizer"}',
      now(), now() - interval '30 days');
    update public.profiles set first_name = 'Мээрим', last_name = 'Асанова', username = 'hotels_org',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${ORG_USER.id}';
    insert into public.organizer_profiles (user_id, display_name, type, region_id, city, phone)
    values ('${ORG_USER.id}', 'Мээрим Тур', 'individual', 'e1000000-0000-0000-0000-000000000001',
      'Бишкек', '+996 555 900 501');
  `);
});

test.afterAll(clean);

const HOME = [
  ["/", "Отели", "/hotels"],
  ["/en", "Hotels", "/en/hotels"],
  ["/ky", "Мейманканалар", "/ky/hotels"],
] as const;

test("the home page, the flag off: no «Отели» tile, in any language", async ({ page }) => {
  // The database does give it to the page: hiding it is the site's doing.
  expect(sql(`select public.get_hero_data('ru')::text like '%type-hotels%'`)).toBe("t");
  for (const [path, name] of HOME) {
    await open(page, path);
    const strip = page.getByTestId("story-strip");
    await expect(strip.getByRole("link").nth(1)).toBeVisible();
    await expect(strip.getByRole("link", { name })).toHaveCount(0);
  }
});

test("the flag on: the tile leads to /hotels", async ({ page }) => {
  flag("all");
  for (const [path, name, href] of HOME) {
    await open(page, path);
    const tile = page.getByTestId("story-strip").getByRole("link", { name });
    await expect(tile).toHaveAttribute("href", href);
  }
});

test("the tour form does not offer «Отели» as a kind", async ({ page }) => {
  await signIn(page, ORG_USER.email);
  await open(page, "/organizer/tours/new");
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  const kinds = page.getByRole("radiogroup", { name: "Вид тура" });
  await expect(kinds.getByRole("radio").first()).toBeVisible();
  await expect(kinds.getByRole("radio", { name: "Отели" })).toHaveCount(0);
  await signOut(page);
});
