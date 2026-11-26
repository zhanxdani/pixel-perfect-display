import { expect, test, type Page } from "@playwright/test";
import { open, sql } from "./support/helpers";

// Prices in other currencies (docs/catalog.md, «Цены в других валютах»): a
// price in som gets «≈ 13 100 ₸» beside it in the currency picked in the
// header, by the National Bank's rate of the day (the stand-in's 87,45 som
// for a dollar, 101,2 for a euro, 0,1907 for a tenge, 1,0639 for a ruble,
// 13,103 for a yuan). Until the visitor picks one, the currency follows their
// country (CF-IPCountry); an unknown country — dollars on the English site,
// som alone on the others.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

/** Page loads come from `country`, as Cloudflare would say; the rest is untouched. */
async function fromCountry(page: Page, country: string) {
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.resourceType() !== "document") return route.continue();
    return route.continue({ headers: { ...req.headers(), "cf-ipcountry": country } });
  });
}

/** The catalog card of «Ала-Арча» (2 500 som). */
const alaArcha = (page: Page) =>
  page
    .getByRole("link")
    .filter({ hasText: /2[\s,]500 (som|сом)/ })
    .first();

const sign = (page: Page) => page.locator("header").getByTestId("currency-sign");

/** Opens the globe's menu: pressed until it opens (hydration, the last menu still closing). */
async function openMenu(page: Page) {
  const item = page.getByTestId("currency-KGS");
  await expect(async () => {
    if (!(await item.isVisible()))
      await page.locator("header").getByTestId("lang-currency").click();
    await expect(item).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
}

async function pickCurrency(page: Page, code: string) {
  await openMenu(page);
  await page.getByTestId(`currency-${code}`).click();
}

test("the rates of the day from the National Bank", async ({ request }) => {
  const res = await request.get("/api/rates");
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({
    usd: 87.45,
    eur: 101.2,
    kzt: 0.1907,
    rub: 1.0639,
    cny: 13.103,
    date: "18.11.2026",
  });
});

test("English, unknown country: «≈ $29» by the 2 500 som of the catalog card and on the tour page", async ({
  page,
}) => {
  await open(page, "/en/tours");
  await expect(sign(page)).toHaveText("· $");
  await expect(alaArcha(page).getByTestId("approx-price")).toHaveText("≈ $29");

  await open(page, "/en/tours/ala-archa-hike");
  await expect(page.getByTestId("approx-price").first()).toHaveText(
    "≈ $29 at today's National Bank rate",
  );
});

test("Russian and Kyrgyz, unknown country: som alone", async ({ page }) => {
  await open(page, "/tours");
  await expect(page.getByRole("link").filter({ hasText: "2 500" }).first()).toBeVisible();
  await expect(sign(page)).toHaveText("· сом");
  await expect(page.getByTestId("approx-price")).toHaveCount(0);
  await open(page, "/ky/tours/ala-archa-hike");
  await expect(page.getByTestId("approx-price")).toHaveCount(0);
});

test("the visitor's country: tenge from Kazakhstan, rubles from Russia, euros from Germany, som at home", async ({
  page,
}) => {
  const cases = [
    ["KZ", "₸", "≈ 13 100 ₸"],
    ["RU", "₽", "≈ 2 350 ₽"],
    ["DE", "€", "≈ 25 €"],
    ["US", "$", "≈ 29 $"],
  ] as const;
  for (const [country, mark, approx] of cases) {
    await page.unrouteAll({ behavior: "wait" });
    await fromCountry(page, country);
    await open(page, "/tours");
    await expect(sign(page)).toHaveText(`· ${mark}`);
    await expect(alaArcha(page).getByTestId("approx-price")).toHaveText(approx);
  }

  await page.unrouteAll({ behavior: "wait" });
  await fromCountry(page, "KG");
  await open(page, "/en/tours");
  await expect(sign(page)).toHaveText("· som");
  await expect(page.getByTestId("approx-price")).toHaveCount(0);
});

test("the pick in the header: at once, kept after a reload, above the country; som takes it away", async ({
  page,
}) => {
  await fromCountry(page, "KZ");
  await open(page, "/tours");
  await expect(alaArcha(page).getByTestId("approx-price")).toHaveText("≈ 13 100 ₸");

  await pickCurrency(page, "CNY");
  await expect(sign(page)).toHaveText("· ¥");
  await expect(alaArcha(page).getByTestId("approx-price")).toHaveText("≈ 190 ¥");
  // The menu says which one is on.
  await openMenu(page);
  await expect(page.getByTestId("currency-CNY")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("menu")).toContainText("Оплата — в сомах");
  await page.keyboard.press("Escape");

  // The server renders the pick too: no tenge for a moment after a reload.
  await open(page, "/tours/ala-archa-hike");
  await expect(sign(page)).toHaveText("· ¥");
  await expect(page.getByTestId("approx-price").first()).toHaveText(
    "≈ 190 ¥ по курсу Нацбанка на сегодня",
  );

  await pickCurrency(page, "KGS");
  await expect(sign(page)).toHaveText("· сом");
  await expect(page.getByTestId("approx-price")).toHaveCount(0);
  await open(page, "/tours");
  await expect(sign(page)).toHaveText("· сом");
  await expect(page.getByTestId("approx-price")).toHaveCount(0);
});

// The shop shows the same «≈» as the tours (health audit HA-0010: prices in
// other currencies were checked only in the catalog and on the tour page).
test("the shop: «≈ 2 100 ₸» by a rent of 400 som a day, on the card and on the thing's page", async ({
  page,
}) => {
  const seller = "e9b00000-0000-0000-0000-0000000000c1";
  const item = "e9b00000-0000-0000-0000-0000000000c2";
  const clean = () =>
    sql(`delete from public.shop_items where id = '${item}';
      delete from public.shop_sellers where id = '${seller}';`);
  clean();
  sql(`
    insert into public.shop_sellers (id, slug, name, kind, city, is_active, sort_order) values
      ('${seller}', 'currency-gear', 'Валюта', 'rental', 'Бишкек', true, 1);
    insert into public.shop_items (id, seller_id, category_id, slug, title_ru, photos,
      rent_price_day, rent_deposit, is_active, sort_order) values
      ('${item}', '${seller}', (select id from public.shop_categories where slug = 'tents'),
        'currency-tent', 'Палатка в тенге', '{/demo/kyrgyzstan.jpg?currency}', 400, 5000, true, 1);`);
  try {
    await fromCountry(page, "KZ");
    await open(page, "/shop/sellers/currency-gear");
    const card = page.getByRole("link").filter({ hasText: "Палатка в тенге" }).first();
    await expect(card.getByTestId("approx-price")).toHaveText("≈ 2 100 ₸");
    await open(page, "/shop/currency-gear/currency-tent");
    await expect(page.getByTestId("approx-price").first()).toHaveText("≈ 2 100 ₸");
  } finally {
    clean();
  }
});
