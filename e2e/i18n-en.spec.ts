import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { open, signIn, sql, pickLanguage } from "./support/helpers";

// The English site, first step (docs/i18n.md): /en and /en/tours in English,
// the language switch, hreflang, search through search_tours. The Russian
// pages stay as they were (the other specs).

const photo = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const CARDS = "main ul li a[href^='/en/tours/']";

async function noUnsplash(page: Page) {
  await page.route("https://images.unsplash.com/**", (route) =>
    route.fulfill({ body: photo, contentType: "image/jpeg" }),
  );
}

const hreflang = (page: Page, lang: string) =>
  page.locator(`head link[rel=alternate][hreflang=${lang}]`);

test.describe("English site", () => {
  test("home: English texts, feed, links and SEO", async ({ page }) => {
    await noUnsplash(page);
    await open(page, "/en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tours in Kyrgyzstan");
    await expect(page.getByRole("button", { name: "Browse tours" })).toBeVisible();
    // The categories' stories under the hero come in English from get_hero_data('en').
    await expect(
      page
        .getByRole("navigation", { name: "Tour categories", exact: true })
        .getByRole("link", { name: /^Mountain tours,/ }),
    ).toBeVisible();

    // Blocks and tabs in English; the carousel keeps the section's full title from get_home_feed('en').
    for (const title of ["Tours on Tourricon", "Popular destinations", "Happening on Tourricon"]) {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    }
    const tours = page.getByRole("region", { name: "Tours on Tourricon", exact: true });
    await expect(tours.getByRole("tab")).toHaveText([
      "Recommended",
      "New",
      "Day trips",
      "Near Bishkek",
    ]);
    await tours.getByRole("tab", { name: "New", exact: true }).click();
    // Cards: English units and links to the English tour page.
    const newTours = tours.getByRole("region", { name: "New on Tourricon", exact: true });
    await expect(newTours.locator("a[href^='/en/tours/']").first()).toBeVisible();
    await expect(newTours.getByText(/\d+ (hours?|days?)$/).first()).toBeVisible();
    await expect(newTours.getByText("per person").first()).toBeVisible();
    // «See all» keeps the English catalog.
    await expect(tours.getByRole("link", { name: "See all" })).toHaveAttribute(
      "href",
      /^\/en\/tours\?sort=new$/,
    );

    // Header and footer in English, catalog links stay English.
    const header = page.locator("header");
    // «Tours» is not in the header: the tours are on the screen (docs/battle.md, «Шапка»).
    await expect(header.getByRole("link", { name: "Tours", exact: true })).toHaveCount(0);
    await expect(header.getByRole("link", { name: "Contests", exact: true })).toHaveAttribute(
      "href",
      "/en/contests",
    );
    await expect(page.locator("footer").getByRole("link", { name: "All tours" })).toHaveAttribute(
      "href",
      "/en/tours",
    );

    // SEO: canonical, hreflang alternates, og:locale.
    await expect(page.locator("head link[rel=canonical]")).toHaveAttribute("href", /\/en$/);
    await expect(hreflang(page, "ru")).toHaveAttribute("href", /:\/\/[^/]+\/$/);
    await expect(hreflang(page, "en")).toHaveAttribute("href", /\/en$/);
    await expect(hreflang(page, "x-default")).toHaveAttribute("href", /:\/\/[^/]+\/$/);
    await expect(page.locator("head meta[property='og:locale']")).toHaveAttribute(
      "content",
      "en_US",
    );
  });

  test("Russian home: unchanged texts, lang and alternates", async ({ page }) => {
    await noUnsplash(page);
    await open(page, "/");
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Туры по Кыргызстану");
    await expect(
      page.getByRole("heading", { name: "Туры на Tourricon", exact: true }),
    ).toBeVisible();
    await expect(page.locator("head link[rel=canonical]")).toHaveAttribute("href", /:\/\/[^/]+\/$/);
    await expect(hreflang(page, "en")).toHaveAttribute("href", /\/en$/);
    await expect(page.locator("head meta[property='og:locale']")).toHaveAttribute(
      "content",
      "ru_RU",
    );
  });

  test("language switch keeps the page and its filters", async ({ page }) => {
    await open(page, "/tours?sort=rating");
    await pickLanguage(page, "English");
    await expect(page).toHaveURL(/\/en\/tours\?sort=rating$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Tours in Kyrgyzstan and abroad",
    );
    await expect(page.getByLabel("Sort by")).toHaveValue("rating");

    await pickLanguage(page, "Русский");
    await expect(page).toHaveURL(/\/tours\?sort=rating$/);
    await expect(page).not.toHaveURL(/\/en\//);

    // Every public page has both languages: the switch stays on it, both ways.
    for (const [path, heading] of [
      // The About h1 is the hero title the admin set (migration 0029).
      ["/about", "Discovering Kyrgyzstan with the people who live here"],
      ["/for-organizers", "Travellers are looking for your tours. Help them find you"],
      ["/privacy", "Privacy policy"],
      ["/terms", "Terms of use"],
    ] as const) {
      await open(page, path);
      await pickLanguage(page, "English");
      await expect(page).toHaveURL(new RegExp(`/en${path}$`));
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await pickLanguage(page, "Русский");
      await expect(page).toHaveURL(new RegExp(`[^n]${path}$`));
    }
    // The footer of an English page leads to the English versions.
    await open(page, "/en/tours");
    await expect(
      page.locator("footer").getByRole("link", { name: "Privacy policy" }),
    ).toHaveAttribute("href", "/en/privacy");
    await expect(page.locator("footer").getByRole("link", { name: "About us" })).toHaveAttribute(
      "href",
      "/en/about",
    );

    // An address with no page at all: English home.
    await open(page, "/no-such-page");
    await pickLanguage(page, "English");
    await expect(page).toHaveURL(/\/en$/);
  });

  test("catalog: English cards and names, search through search_tours", async ({ page }) => {
    await open(page, "/en/tours");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByPlaceholder("Search by tour or place")).toBeVisible();
    // Region names from name_en, on the region schematic.
    await expect(
      page
        .getByRole("complementary", { name: "Filters" })
        .getByRole("button", { name: "Issyk-Kul, 2 tours" }),
    ).toBeVisible();
    await expect(page.locator(CARDS).first()).toBeVisible();

    // English query, Russian tours: found by the region's English name.
    await page.getByPlaceholder("Search by tour or place").fill("Issyk Kul");
    await expect(page).toHaveURL(/\/en\/tours\?q=Issyk(\+|%20)Kul/);
    await expect(page.locator(CARDS)).toHaveCount(2);
    // Best matches first; both tours at Issyk-Kul, whatever their order.
    await expect
      .poll(async () => (await page.locator(CARDS).locator("h3").allInnerTexts()).sort())
      .toEqual(["Каракол за один день", "Конный тур у Иссык-Куля"]);

    // The Russian original is searched too.
    await page.getByPlaceholder("Search by tour or place").fill("Чон-Кемин");
    await expect(page.locator(CARDS).locator("h3")).toHaveText(["Конный тур в Чон-Кемин"]);

    // Nothing found.
    await page.getByPlaceholder("Search by tour or place").fill("zzzz");
    await expect(
      page.getByText("Nothing matches your search. Try changing the filters."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(/\/en\/tours$/);
  });

  test("hero categories open the English catalog", async ({ page }) => {
    await noUnsplash(page);
    await open(page, "/en");
    // A category's story opens the English catalog with it (docs/living-home.md).
    await page
      .getByRole("navigation", { name: "Tour categories", exact: true })
      .getByRole("link", { name: /^Lakes, \d+ tours?/ })
      .click();
    await expect(page).toHaveURL(/\/en\/tours\?category=82b6b7c4-a376-48a7-a066-45b8c9b20e9b$/);
    await expect(page.locator(CARDS).first()).toBeVisible();
  });

  test("a signed-in traveller's choice is saved", async ({ page }) => {
    sql(
      `update public.profiles set preferred_language = 'ru' where id = (select id from auth.users where email = 'aigul@e2e.kg')`,
    );
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/tours");
    await pickLanguage(page, "English");
    await expect(page).toHaveURL(/\/en\/tours$/);
    await expect
      .poll(() =>
        sql(
          `select preferred_language from public.profiles p join auth.users u on u.id = p.id where u.email = 'aigul@e2e.kg'`,
        ),
      )
      .toBe("en");
  });
});
