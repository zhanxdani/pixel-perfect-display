import { devices, expect, test, type Locator } from "@playwright/test";
import {
  IPHONE_APP,
  PASSWORD,
  SUPABASE_URL,
  goodsLinks,
  open,
  signIn,
  sql,
} from "./support/helpers";

// Trips abroad, «Вокруг света» (docs/world-tours.md): the operator's
// «Куда едем» (countries, cities with nights, own city, activities, the
// package) and «Копировать»; the catalog's parts of the world and countries;
// the tour page's route and eSIM; a collection on the home page; a moderator
// adds an operator's own city to the reference.

const { defaultBrowserType: _browser, ...PHONE } = devices["iPhone 15"];
const id = (n: string) => `e9d00000-0000-0000-0000-0000000000${n}`;
const USER = { id: id("01"), email: "world-operator@e2e.kg" };
const ORG = id("02");
const WORLD = id("c1");
const TRIP = { id: id("03"), slug: "world-e2e-trip", title: "Стамбул и Тбилиси за неделю" };
const ESIM_TR = id("e1");
const COVER = `${SUPABASE_URL}/storage/v1/object/public/tour-media/${USER.id}/cover.jpg`;

test.describe.configure({ mode: "serial" });

let salesWere = "f";

test.beforeAll(() => {
  salesWere = sql("select sales_enabled from public.esim_settings where id");
  sql(`
    insert into public.categories (id, name_ru, name_en, names, slug, icon, sort_order, is_active)
    values ('${WORLD}', 'Вокруг света', 'Around the world', '{"ky": "Дүйнө кыдыруу"}', 'type-agencies',
      'plane', 130, true)
    on conflict (slug) do nothing;
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${USER.id}', '${USER.email}', '${PASSWORD}', '{"name": "Айбек", "initial_mode": "organizer"}',
      now(), now() - interval '30 days');
    update public.profiles set first_name = 'Айбек', last_name = 'Осмонов', username = 'aibek_world',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${USER.id}', 'Мир Тур', 'company',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 200');

    -- A published trip: Turkey (Istanbul 3 nights, an own city), Georgia; flights, all inclusive.
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status, published_at, includes_flight, meal_plan, hotel_stars)
    values ('${TRIP.id}', '${ORG}', '${TRIP.slug}', '${TRIP.title}', 'Босфор и старый Тбилиси.', 'Подробно.',
      90000, 168, 15, 'group', 'published', now(), true, 'ai', 4);
    insert into public.tour_media (tour_id, url, is_cover, sort_order) values ('${TRIP.id}', '${COVER}', true, 0);
    insert into public.tour_categories (tour_id, category_id)
    select '${TRIP.id}', id from public.categories where slug = 'type-agencies';
    insert into public.tour_stops (tour_id, position, country_code, city_id, custom_city, nights) values
      ('${TRIP.id}', 1, 'TR', (select id from public.world_cities where slug = 'istanbul'), null, 3),
      ('${TRIP.id}', 2, 'TR', null, 'Олюдениз', 2),
      ('${TRIP.id}', 3, 'GE', (select id from public.world_cities where slug = 'tbilisi'), null, 2);
    insert into public.tour_activities (tour_id, activity_id)
    select '${TRIP.id}', id from public.travel_activities where slug = 'shopping';

    insert into public.tour_collections (id, name_ru, name_en, emoji, countries, sort_order)
    values ('${id("c2")}', 'Турция e2e', 'Türkiye e2e', '🕌', array['TR'], -1);

    -- eSIM sales on, a package for Turkey.
    update public.esim_settings set sales_enabled = true where id;
    insert into public.esim_packages (id, code, name, destination_code, covered_country_codes,
      data_allowance_type, data_volume_bytes, validity_days, cost_usd, currency, is_available)
    values ('${ESIM_TR}', 'E2E_TR_1GB', 'Turkey 1GB', 'TR', array['TR'], 'Fixed', 1073741824, 7, 2.5,
      'USD', true);
  `);
});

test.afterAll(() => {
  sql(`
    delete from public.tours where organizer_id = '${ORG}';
    delete from auth.users where id = '${USER.id}';
    delete from public.world_cities where slug = 'oludeniz';
    delete from public.tour_collections where id = '${id("c2")}';
    delete from public.esim_packages where id = '${ESIM_TR}';
    update public.esim_settings set sales_enabled = ${salesWere === "t"} where id;
    delete from public.admin_audit_log where action like 'world.%';
    delete from public.categories where id = '${WORLD}';
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

const worldId = () => sql("select id from public.categories where slug = 'type-agencies'");

/** A click on something in the middle of the screen: the fixed header never covers it. */
async function tap(target: Locator) {
  await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await target.click();
}

test("an operator fills «Куда едем» and copies the tour", async ({ page }) => {
  await signIn(page, USER.email);
  await open(page, "/organizer/tours/new");
  // The wizard (docs/tour-wizard.md): «Куда едем» is on «Основное», the price on its step.
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  await page.locator("#tr-title").fill("Анталья и Стамбул");
  await expect(page.getByTestId("world-fields")).toHaveCount(0);
  const region = page.getByRole("combobox", { name: "Регион", exact: true });
  await expect(region).toBeVisible();
  await page.getByRole("radio", { name: "Вокруг света" }).click();
  const world = page.getByTestId("world-fields");
  await expect(world).toBeVisible();
  // Countries and cities only: no regions and places of Kyrgyzstan (docs/world-tours.md).
  await expect(region).toHaveCount(0);

  // A city typed in «Добавить страну или город» brings its country.
  await world.getByRole("combobox", { name: "Добавить страну или город" }).fill("Стамб");
  await world.getByRole("option", { name: /Стамбул/ }).click();
  const turkey = world.locator('[data-testid="world-country"][data-code="TR"]');
  await expect(turkey).toContainText("1. Турция");
  await expect(turkey).toContainText("Стамбул");
  // An own city: Enter adds it as typed.
  const city = turkey.getByRole("combobox", { name: "Добавить город: Турция" });
  await city.fill("Олюдениз");
  await city.press("Enter");
  await expect(turkey).toContainText("Олюдениз");
  await expect(turkey).toContainText("свой");
  await turkey.getByLabel("Ночей в городе Стамбул").fill("3");

  await world.getByRole("combobox", { name: "Добавить страну или город" }).fill("Груз");
  await world
    .getByRole("option", { name: /Грузия/ })
    .first()
    .click();
  await expect(world.locator('[data-testid="world-country"][data-code="GE"]')).toContainText(
    "2. Грузия",
  );

  await tap(world.getByRole("checkbox", { name: "Шопинг" }));
  await world.getByPlaceholder("Своя активность").fill("Полёт на шаре");
  await tap(world.getByRole("button", { name: "Добавить", exact: true }));
  await tap(world.getByRole("checkbox", { name: "Перелёт" }));
  await world.getByLabel("Питание").selectOption("ai");

  await page.getByTestId("step-price").click();
  await page.locator("#tr-price").fill("70000");
  await page.getByTestId("wizard-next").click();
  await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]+\/edit\?step=program$/);
  const tourId = page.url().match(/tours\/([0-9a-f-]+)\/edit/)![1]!;
  expect(
    sql(`select string_agg(concat_ws('/', s.country_code, coalesce(c.slug, s.custom_city), s.nights), ' '
      order by s.position) from public.tour_stops s left join public.world_cities c on c.id = s.city_id
      where s.tour_id = '${tourId}'`),
  ).toBe("TR/istanbul/3 TR/Олюдениз GE");
  expect(
    sql(`select includes_flight || '|' || meal_plan || '|' || array_to_string(custom_activities, ',')
      from public.tours where id = '${tourId}'`),
  ).toBe("true|ai|Полёт на шаре");

  // The saved route is back in the form.
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.getByTestId("step-main").click();
  await expect(page.getByLabel("Ночей в городе Стамбул")).toHaveValue("3");

  // «Копировать» in the cabinet: a draft with the route opens.
  await open(page, "/organizer/tours");
  await page
    .getByRole("article")
    .filter({ hasText: "Анталья и Стамбул" })
    .getByRole("button", { name: "Копировать" })
    .click();
  await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]+\/edit/);
  expect(page.url()).not.toContain(tourId);
  expect(
    sql(`select count(*) from public.tour_stops s join public.tours t on t.id = s.tour_id
      where t.title = 'Анталья и Стамбул (копия)' and t.status = 'draft'`),
  ).toBe("3");
});

test.describe("phone", () => {
  test.use(PHONE);

  test("the catalog: countries, parts of the world, the package; the card's flags", async ({
    page,
  }) => {
    await open(page, `/tours?category=${worldId()}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Туры за границу");
    const card = page.getByRole("link").filter({ hasText: TRIP.title }).first();
    await expect(card).toContainText("Турция, Грузия · Стамбул, Олюдениз, Тбилиси");

    await page
      .getByRole("button", { name: /^Фильтры/ })
      .first()
      .click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: /^Азия, 1 тур/ })).toBeVisible();
    await sheet.getByRole("button", { name: /Турция/ }).click();
    await expect(page).toHaveURL(/country=TR/);
    await sheet.getByRole("button", { name: /С перелётом/ }).click();
    await expect(page).toHaveURL(/flight=(1|true)/);
    await expect(sheet.getByRole("button", { name: "Показать 1 тур" })).toBeVisible();
  });

  test("the tour page: the route with nights, the package and an eSIM for Turkey", async ({
    page,
  }) => {
    await open(page, `/tours/${TRIP.slug}`);
    const details = page.getByTestId("world-details");
    await expect(details.getByRole("heading", { name: "Маршрут" })).toBeVisible();
    await expect(details).toContainText("Стамбул");
    await expect(details).toContainText("3 ночи");
    await expect(details).toContainText("Олюдениз");
    await expect(details).toContainText("Всего: 7 ночей");
    await expect(details).toContainText("Всё включено");
    await expect(details).toContainText("Отель 4★");
    const esim = page.getByTestId("esim-suggestion");
    await expect(esim.getByRole("link", { name: /eSIM: Турция/ })).toHaveAttribute(
      "href",
      /\/esim\?to=TR/,
    );
    // Georgia has no eSIM in the catalogue: no link for it.
    await expect(esim.getByRole("link", { name: /Грузия/ })).toHaveCount(0);

    await open(page, `/en/tours/${TRIP.slug}`);
    await expect(page.getByTestId("world-details")).toContainText("3 nights");
    await expect(page.getByTestId("world-details")).toContainText("Istanbul");
  });

  test("the tour page in the iPhone app offers no eSIM: nothing is sold there", async ({
    browser,
  }) => {
    const context = await browser.newContext(IPHONE_APP);
    const app = await context.newPage();
    await open(app, `/tours/${TRIP.slug}`);
    await expect(app.getByTestId("world-details")).toContainText("Стамбул");
    // The prices of the eSIMs are read by the page itself.
    await app.waitForLoadState("networkidle");
    await expect(app.getByTestId("esim-suggestion")).toHaveCount(0);
    await expect(goodsLinks(app).filter({ visible: true })).toHaveCount(0);
    await context.close();
  });

  test("home: a collection opens the catalog with its countries", async ({ page }) => {
    await open(page, "/");
    const block = page.getByTestId("world-collections");
    await block.scrollIntoViewIfNeeded();
    await block.getByRole("link", { name: /Турция e2e/ }).click();
    await expect(page).toHaveURL(/\/tours\?.*country=TR/);
    await expect(page).toHaveURL(new RegExp(`category=${worldId()}`));
    await expect(page.getByRole("link").filter({ hasText: TRIP.title }).first()).toBeVisible();
  });

  test("home: a country without a collection gets its own tile", async ({ page }) => {
    await open(page, "/");
    const block = page.getByTestId("world-collections");
    await block.scrollIntoViewIfNeeded();
    // Турция is in «Турция e2e»: no tile of its own; Грузия is in none.
    await expect(block.getByRole("link", { name: /^Турция\b/ })).toHaveCount(0);
    const georgia = block.getByRole("link", { name: /Грузия/ });
    await expect(georgia).toContainText("1 тур");
    // After the moderator's collections.
    const names = await block.getByRole("link").allInnerTexts();
    expect(names.findIndex((n) => n.includes("Грузия"))).toBeGreaterThan(
      names.findIndex((n) => n.includes("Турция e2e")),
    );
    await georgia.click();
    await expect(page).toHaveURL(/\/tours\?.*country=GE/);
    await expect(page).toHaveURL(new RegExp(`category=${worldId()}`));
    await expect(page.getByRole("link").filter({ hasText: TRIP.title }).first()).toBeVisible();
  });
});

test("a moderator adds an operator's own city to the reference", async ({ page }) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/world");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Направления");
  await page.getByRole("tab", { name: /От операторов/ }).click();
  const row = page.getByTestId("custom-city-row").filter({ hasText: "Олюдениз" });
  await row.getByRole("button", { name: "В справочник" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Название")).toHaveValue("Олюдениз");
  await dialog.getByLabel("English").fill("Oludeniz");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("custom-city-row").filter({ hasText: "Олюдениз" })).toHaveCount(0);
  expect(
    sql(`select count(*) from public.tour_stops s join public.world_cities c on c.id = s.city_id
      where c.slug = 'oludeniz'`),
  ).not.toBe("0");
  expect(sql(`select count(*) from public.tour_stops where custom_city = 'Олюдениз'`)).toBe("0");
});
