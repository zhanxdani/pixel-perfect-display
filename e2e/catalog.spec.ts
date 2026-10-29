import { expect, test, type Browser, type Page } from "@playwright/test";
import { open, sql } from "./support/helpers";

// The catalog (/tours, docs/catalog.md): tour-type chips, the region
// schematic, duration, price, format and reviews — a sidebar on a desktop, a
// sheet on a phone — chips of what is chosen, «few results» hints, the
// phone's list / grid / region views, every filter in the URL, and the
// catalog_filter / catalog_view_mode events.
//
// The seed's six tours: Чуйская область — Бурана (8 h, 2 500, rated 4.0),
// Чон-Кемин (8 h, 6 000, horses, 5.0), Ала-Арча (8 h, 2 500, hiking);
// Иссык-Кульская область — Каракол (10 h, 3 000), the Issyk-Kul horse tour
// (48 h, 15 000); Бишкек — the city walk (4 h, 1 500). All are group tours.

const CHUY = "e1000000-0000-0000-0000-000000000001";
const ISSYK = "e1000000-0000-0000-0000-000000000002";
const CARDS = "main section ul li a[href^='/tours/']";

type Captured = [string, Record<string, unknown>][];

/** Catches analytics events: src/lib/analytics.ts sends to window.posthog when it is there. */
async function captureEvents(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __events: unknown[]; posthog: unknown };
    w.__events = [];
    w.posthog = { capture: (event: string, props: unknown) => w.__events.push([event, props]) };
  });
  return () => page.evaluate(() => (window as unknown as { __events: Captured }).__events);
}

const results = (page: Page) => page.locator("#catalog-results");

async function phone(browser: Browser, width = 390) {
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    isMobile: true,
    hasTouch: true,
    locale: "ru-RU",
  });
  await context.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
  return { context, page: await context.newPage() };
}

test.describe("catalog on a desktop", () => {
  test("schematic, duration, price: counts, chips, hints and the URL", async ({ page }) => {
    const events = await captureEvents(page);
    await open(page, "/tours");
    await expect(results(page)).toHaveText("6 туров");
    const side = page.getByRole("complementary", { name: "Фильтры" });

    // A tile per region with its tours; regions the database has not are drawn, not buttons.
    const chuy = side.getByRole("button", { name: "Чуйская область, 3 тура" });
    const issyk = side.getByRole("button", { name: "Иссык-Кульская область, 2 тура" });
    await expect(chuy).toHaveAttribute("aria-pressed", "false");
    await expect(issyk).toBeVisible();
    await expect(side.getByRole("button", { name: "Бишкек, 1 тур" })).toBeVisible();
    await expect(side.getByRole("button", { name: /^Нарын/ })).toHaveCount(0);

    // Tour types with counts.
    const types = page.getByRole("group", { name: "Тип тура" });
    await expect(types.getByRole("button", { name: "Все" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(types.getByRole("button", { name: /^Конные туры 2$/ })).toBeVisible();

    // Two regions at once; each tile keeps counting without its own filter.
    await chuy.click();
    await expect(page).toHaveURL(new RegExp(`region=${CHUY}$`));
    await expect(results(page)).toHaveText("3 тура");
    await expect(side.getByRole("button", { name: "Чуйская область, 3 тура" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await side.getByRole("button", { name: "Иссык-Кульская область, 2 тура" }).click();
    await expect(page).toHaveURL(new RegExp(`region=${CHUY}(%2C|,)${ISSYK}`));
    await expect(results(page)).toHaveText("5 туров");

    // One day: the Issyk-Kul horse tour (48 h) drops out — of the list, the map and the chips.
    await side.getByRole("button", { name: "Один день" }).click();
    await expect(page).toHaveURL(/max_hours=24/);
    await expect(results(page)).toHaveText("4 тура");
    await expect(side.getByRole("button", { name: "Иссык-Кульская область, 1 тур" })).toBeVisible();
    await expect(types.getByRole("button", { name: /^Конные туры 1$/ })).toBeVisible();

    // Price up to 2 600 som: Бурана and Ала-Арча.
    await side.getByLabel("до, сом").fill("2600");
    await side.getByLabel("до, сом").press("Enter");
    await expect(page).toHaveURL(/price_max=2600/);
    await expect(results(page)).toHaveText("2 тура");
    await expect(page.locator(CARDS).locator("h3")).toHaveText([
      "Башня Бурана за один день",
      "Поход в ущелье Ала-Арча",
    ]);

    // What is chosen, as chips.
    for (const name of [
      "Убрать фильтр «Чуйская область»",
      "Убрать фильтр «Иссык-Кульская область»",
      "Убрать фильтр «Один день»",
      /^Убрать фильтр «до 2\s600 сом»$/,
    ])
      await expect(page.getByRole("button", { name })).toBeVisible();

    // Few left: a hint drops the filter that hides the most.
    await expect(page.getByText("Мало вариантов?")).toBeVisible();
    await page.getByRole("button", { name: /^Без «до 2\s600 сом» — ещё 2 тура$/ }).click();
    await expect(page).not.toHaveURL(/price_max/);
    await expect(results(page)).toHaveText("4 тура");

    await page.getByRole("button", { name: "Убрать фильтр «Один день»" }).click();
    await expect(results(page)).toHaveText("5 туров");
    await page.getByRole("main").getByRole("button", { name: "Сбросить всё" }).last().click();
    await expect(page).toHaveURL(/\/tours$/);
    await expect(results(page)).toHaveText("6 туров");

    const filters = (await events()).filter(([e]) => e === "catalog_filter").map(([, p]) => p);
    expect(filters).toEqual(
      expect.arrayContaining([
        { filter: "region", value: "chuy" },
        { filter: "region", value: "issyk-kul" },
        { filter: "duration", value: "day" },
        { filter: "price", value: "max:2600" },
        { filter: "price", value: "drop" },
        { filter: "all", value: "reset" },
      ]),
    );
  });

  test("a type chip, sorting, format and links from the home page", async ({ page }) => {
    await open(page, "/tours");
    const types = page.getByRole("group", { name: "Тип тура" });
    await types.getByRole("button", { name: /^Конные туры/ }).click();
    await expect(page).toHaveURL(/category=e3000000-0000-0000-0000-000000000002/);
    await expect(results(page)).toHaveText("2 тура");
    await expect(types.getByRole("button", { name: /^Конные туры/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    // Counts on the map follow the type.
    const side = page.getByRole("complementary", { name: "Фильтры" });
    await expect(side.getByRole("button", { name: "Бишкек, 0 туров" })).toBeVisible();

    await page.getByLabel("Сортировка").selectOption("price_desc");
    await expect(page).toHaveURL(/sort=price_desc/);
    await expect(page.locator(CARDS).locator("h3").first()).toHaveText("Конный тур у Иссык-Куля");

    // A home carousel's «see all» address: the same filters, read from the URL.
    await open(page, "/tours?min_reviews=3&sort=rating");
    await expect(page.getByLabel("Сортировка")).toHaveValue("rating");
    await expect(page.getByRole("button", { name: "Убрать фильтр «От 3 отзывов»" })).toBeVisible();
    // Only Чон-Кемин has a 5.0 (the rest: 4.0 or no reviews yet).
    await open(page, "/tours?min_rating=4.5");
    await expect(results(page)).toHaveText("1 тур");
    await expect(page.locator(CARDS).locator("h3")).toHaveText(["Конный тур в Чон-Кемин"]);
    await expect(
      page.getByRole("complementary").getByRole("button", { name: "Рейтинг 4,5+" }),
    ).toHaveAttribute("aria-pressed", "true");

    // Nothing of that format: the empty state clears the filters.
    await open(page, "/tours?format=individual");
    await expect(
      page.getByText("По вашему запросу ничего не нашлось. Попробуйте изменить фильтры."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Сбросить фильтры" }).click();
    await expect(page).toHaveURL(/\/tours$/);
    await expect(page.locator(CARDS)).toHaveCount(6);
  });
});

test.describe("catalog on a phone", () => {
  test("rows, grid, the region view and the filters sheet", async ({ browser }) => {
    const { context, page } = await phone(browser);
    const events = await captureEvents(page);
    await open(page, "/tours");
    const cards = page.locator(CARDS);
    await expect(cards).toHaveCount(6);

    // Rows: the photo on the left, several tours on the first screen.
    const first = (await cards.first().boundingBox())!;
    const photo = (await cards.first().locator("img").first().boundingBox())!;
    expect(photo.width).toBeLessThan(first.width / 2);
    let onScreen = 0;
    for (const box of await cards.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().top),
    ))
      if (box < 844) onScreen += 1;
    expect(onScreen).toBeGreaterThanOrEqual(3);

    // Two in a row; remembered on the device.
    await page.getByRole("button", { name: "Плиткой" }).click();
    expect(await events()).toContainEqual(["catalog_view_mode", { mode: "grid" }]);
    const [a, b] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
    await page.reload();
    await expect(page.getByRole("button", { name: "Плиткой" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.getByRole("button", { name: "Списком", exact: true }).click();

    // The region view from the bar over the tab bar.
    const bar = page.locator("[data-catalog-bar]");
    await bar.getByRole("button", { name: "Схема регионов" }).click();
    const regions = page.getByRole("region", { name: "Схема регионов" });
    await expect(regions).toBeVisible();
    expect(await events()).toContainEqual(["catalog_view_mode", { mode: "regions" }]);
    await expect(results(page)).toBeHidden();
    await regions.getByRole("button", { name: "Чуйская область, 3 тура" }).click();
    await expect(page).toHaveURL(new RegExp(`region=${CHUY}`));
    await expect(regions.getByText(/^Чуйская область · 3 тура$/)).toBeVisible();
    await expect(regions.locator("ul li a")).toHaveCount(3);
    // Back from a tour, the view is still the map.
    await page.reload();
    await expect(page.getByRole("region", { name: "Схема регионов" })).toBeVisible();
    await bar.getByRole("button", { name: /Списком\s*3 тура/ }).click();
    await expect(results(page)).toHaveText("3 тура");
    expect(await events()).toContainEqual(["catalog_view_mode", { mode: "list" }]);

    // The sheet: filters apply at once, the button says how many tours there are.
    await page.getByRole("button", { name: "Фильтры: 1" }).click();
    const sheet = page.getByRole("dialog", { name: "Фильтры" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Показать 3 тура" })).toBeVisible();
    await sheet.getByRole("button", { name: "Индивидуальный" }).click();
    await expect(sheet.getByRole("button", { name: "Ничего не найдено" })).toBeVisible();
    await sheet.getByRole("button", { name: "Индивидуальный" }).click();
    await sheet.getByRole("button", { name: "До 4 часов" }).click();
    await expect(sheet.getByRole("button", { name: "Ничего не найдено" })).toBeVisible();
    await sheet.getByRole("button", { name: "Один день" }).click();
    await sheet.getByRole("button", { name: "Показать 3 тура" }).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/max_hours=24/);
    await expect(page.getByRole("button", { name: "Фильтры: 2" })).toBeVisible();
    expect(await events()).toContainEqual(["catalog_filter", { filter: "duration", value: "day" }]);
    await context.close();
  });

  test("nothing wider than a 360 px screen, in every language", async ({ browser }) => {
    const { context, page } = await phone(browser, 360);
    for (const path of ["/tours", "/en/tours", "/ky/tours"]) {
      await open(page, path);
      await expect(page.locator("main section ul li").first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        360,
      );
      const bar = (await page.locator("[data-catalog-bar]").boundingBox())!;
      expect(bar.x).toBeGreaterThanOrEqual(0);
      expect(bar.x + bar.width).toBeLessThanOrEqual(360);
    }
    await context.close();
  });

  test("long place names stay inside the card, in every view", async ({ browser }) => {
    // Like «Джети-Огуз, Иссык-Куль, Сказка (каньон)…» on the live site: the
    // place line is cut with «…», the card keeps the screen's width.
    const KARAKOL = "e5000000-0000-0000-0000-000000000006";
    const places = [
      ["e2000000-0000-0000-0000-00000000f001", "Джети-Огуз", "Jeti-Oguz"],
      ["e2000000-0000-0000-0000-00000000f002", "Сказка (каньон Сказка)", "Skazka Canyon"],
      ["e2000000-0000-0000-0000-00000000f003", "Григорьевское ущелье", "Grigoriev Gorge"],
    ];
    sql(`
      insert into public.locations (id, region_id, name_ru, name_en, slug) values
        ${places.map(([id, ru, en], i) => `('${id}', '${ISSYK}', '${ru}', '${en}', 'e2e-long-place-${i}')`).join(",")};
      insert into public.tour_locations (tour_id, location_id) values
        ${places.map(([id]) => `('${KARAKOL}', '${id}')`).join(",")};
    `);
    const { context, page } = await phone(browser, 360);
    try {
      const inside = async () => {
        const overflow = await page.evaluate(() => {
          const cards = [...document.querySelectorAll("main section ul li a[href*='/tours/']")];
          return cards
            .filter((a) => a.getBoundingClientRect().width > 0)
            .map((a) => Math.round(a.getBoundingClientRect().right))
            .filter((right) => right > innerWidth - 16);
        });
        expect(overflow).toEqual([]);
      };
      for (const path of ["/tours", "/en/tours"]) {
        await open(page, path);
        const card = page
          .locator("main section ul li a")
          .filter({ hasText: /Каракол за один день/ });
        await expect(card).toContainText(/Джети-Огуз|Jeti-Oguz/);
        await inside();
      }
      await page.getByRole("button", { name: "Grid" }).click();
      await inside();
      await page.locator("[data-catalog-bar]").getByRole("button", { name: "Region map" }).click();
      await page.getByRole("button", { name: /^Issyk-Kul, \d+ tours?$/ }).click();
      await expect(page.getByRole("region", { name: "Region map" }).locator("ul li a")).toHaveCount(
        2,
      );
      await inside();
    } finally {
      await context.close();
      sql(`
        delete from public.tour_locations where location_id::text like 'e2000000-0000-0000-0000-00000000f%';
        delete from public.locations where slug like 'e2e-long-place-%';
      `);
    }
  });
});
