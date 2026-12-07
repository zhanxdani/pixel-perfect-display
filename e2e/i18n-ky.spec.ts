import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, open, signIn, signOut, pickLanguage, languageButton } from "./support/helpers";

// The Kyrgyz site (docs/i18n.md): /ky/… mirrors the English one — public
// pages, sign-in and the traveller's cabinet in Kyrgyz, the RU / EN / KG
// switch, Kyrgyz reference names (names.ky), hreflang. Tour texts without a
// Kyrgyz translation are shown in Russian with a note.

const photo = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const TRAVELLER = "nurbek@e2e.kg"; // two completed trips in the seed
const KG = "Кыргызча"; // its name in the language menu ("KG" on the globe)

async function noUnsplash(page: Page) {
  await page.route("https://images.unsplash.com/**", (route) =>
    route.fulfill({ body: photo, contentType: "image/jpeg" }),
  );
}

async function signInKyrgyz(page: Page, email: string, path = "/ky/login") {
  await open(page, path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Сырсөз", { exact: true }).fill(PASSWORD);
  await page.locator("form button[type=submit]").click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.waitForLoadState("networkidle");
}

const header = (page: Page) => page.locator("header");
const hreflang = (page: Page, lang: string) =>
  page.locator(`head link[rel=alternate][hreflang=${lang}]`);

test.describe("Kyrgyz site", () => {
  test("home: Kyrgyz texts, feed, names, links and SEO", async ({ page }) => {
    await noUnsplash(page);
    await open(page, "/ky");
    await expect(page.locator("html")).toHaveAttribute("lang", "ky");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Кыргызстан боюнча турлар");
    await expect(page.getByRole("button", { name: "Турларды көрүү" })).toBeVisible();
    // The categories' stories: Kyrgyz names from names.ky (get_hero_data('ky')).
    await expect(
      page
        .getByRole("navigation", { name: "Турлардын категориялары", exact: true })
        .getByRole("link", { name: /^Тоо турлары,/ }),
    ).toBeVisible();

    // Blocks and tabs in Kyrgyz; the carousel keeps the section's full Kyrgyz title.
    for (const title of [
      "Tourricon'догу турлар",
      "Популярдуу багыттар",
      "Tourricon'до эмне болуп жатат",
    ]) {
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    }
    const tours = page.getByRole("region", { name: "Tourricon'догу турлар", exact: true });
    await expect(tours.getByRole("tab")).toHaveText([
      "Сунуштайбыз",
      "Жаңылар",
      "1 күндүк",
      "Бишкекке жакын",
    ]);
    await tours.getByRole("tab", { name: "Жаңылар", exact: true }).click();
    const newTours = tours.getByRole("region", { name: "Tourricon'догу жаңы турлар", exact: true });
    await expect(newTours.locator("a[href^='/ky/tours/']").first()).toBeVisible();
    // Kyrgyz units: «9 саат», «3 күн» — the word does not change after a number.
    await expect(newTours.getByText(/\d+ (саат|күн)$/).first()).toBeVisible();
    await expect(newTours.getByText("бир кишиге").first()).toBeVisible();
    await expect(tours.getByRole("link", { name: "Баарын көрүү" })).toHaveAttribute(
      "href",
      /^\/ky\/tours\?sort=new$/,
    );
    // Reviews (here the only tab, so no pills) and «Показать все» in Kyrgyz.
    const life = page.getByRole("region", { name: "Tourricon'до эмне болуп жатат", exact: true });
    await expect(life.getByRole("region", { name: "Саякатчылар эмне дейт" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Бардык багыттарды көрсөтүү \(\d+\)$/ }),
    ).toBeVisible();

    // «Турлар» is not in the header: the tours are on the screen (docs/battle.md, «Шапка»).
    await expect(header(page).getByRole("link", { name: "Турлар", exact: true })).toHaveCount(0);
    await expect(header(page).getByRole("link", { name: "Сынактар", exact: true })).toHaveAttribute(
      "href",
      "/ky/contests",
    );
    await expect(
      page.locator("footer").getByRole("link", { name: "Бардык турлар" }),
    ).toHaveAttribute("href", "/ky/tours");
    await expect(
      page.locator("footer").getByRole("link", { name: "Купуялык саясаты" }),
    ).toHaveAttribute("href", "/ky/privacy");

    // SEO: canonical, alternates in all three languages, og:locale.
    await expect(page.locator("head link[rel=canonical]")).toHaveAttribute("href", /\/ky$/);
    await expect(hreflang(page, "ky")).toHaveAttribute("href", /\/ky$/);
    await expect(hreflang(page, "en")).toHaveAttribute("href", /\/en$/);
    await expect(hreflang(page, "ru")).toHaveAttribute("href", /:\/\/[^/]+\/$/);
    await expect(page.locator("head meta[property='og:locale']")).toHaveAttribute(
      "content",
      "ky_KG",
    );
  });

  test("RU / EN / KG switch keeps the page and its filters", async ({ page }) => {
    await open(page, "/tours?sort=rating");
    // The globe shows the page's language (and the currency: «RU · сом»,
    // docs/catalog.md); the menu names each language in itself.
    await expect(languageButton(page)).toHaveText("RU · сом");
    await pickLanguage(page, KG);
    await expect(languageButton(page)).toHaveText("KG · сом");
    await expect(page).toHaveURL(/\/ky\/tours\?sort=rating$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Кыргызстан боюнча жана чет өлкөгө турлар",
    );
    await expect(page.getByLabel("Иреттөө")).toHaveValue("rating");

    // Kyrgyz → English directly, then back to Russian.
    await pickLanguage(page, "English");
    await expect(page).toHaveURL(/\/en\/tours\?sort=rating$/);
    await pickLanguage(page, KG);
    await expect(page).toHaveURL(/\/ky\/tours\?sort=rating$/);
    await pickLanguage(page, "Русский");
    await expect(page).toHaveURL(/:\/\/[^/]+\/tours\?sort=rating$/);

    for (const [path, heading] of [
      // The About h1 is the hero title the admin set (migration 0029).
      ["/about", "Кыргызстанды ушул жерде жашагандар менен ачабыз"],
      [
        "/for-organizers",
        "Саякатчылар сиздин турларыңызды издеп жатышат. Аларга сизди табууга жардам бериңиз",
      ],
      ["/privacy", "Купуялык саясаты"],
      ["/terms", "Колдонуу шарттары"],
      ["/contests", "Tourricon сынактары"],
      ["/tutorials", "Tourricon кантип колдонулат"],
    ] as const) {
      await open(page, path);
      await pickLanguage(page, KG);
      await expect(page).toHaveURL(new RegExp(`/ky${path}$`));
      await expect(page.locator("html")).toHaveAttribute("lang", "ky");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(heading);
      await pickLanguage(page, "Русский");
      await expect(page).toHaveURL(new RegExp(`://[^/]+${path}$`));
    }

    // An address with no page at all: Kyrgyz home.
    await open(page, "/no-such-page");
    await pickLanguage(page, KG);
    await expect(page).toHaveURL(/\/ky$/);
  });

  test("catalog and tour page: Kyrgyz names, Russian texts with a note", async ({ page }) => {
    await noUnsplash(page);
    await open(page, "/ky/tours");
    // Regions by their Kyrgyz names (names.ky) on the schematic; the filter works with them.
    await page
      .getByRole("complementary", { name: "Чыпкалар" })
      .getByRole("button", { name: /^Чүй облусу, \d+ тур$/ })
      .click();
    await expect(page).toHaveURL(/region=/);
    await expect(page.locator("#catalog-results")).toHaveText(/^\d+ тур$/);
    const card = page.locator("main ul li a[href^='/ky/tours/']").first();
    await expect(card).toBeVisible();
    await card.click();
    await expect(page).toHaveURL(/\/ky\/tours\/[^/]+$/);
    // No Kyrgyz translation yet: the original, with a note in Kyrgyz.
    await expect(page.getByText("Түп нускасы көрсөтүлдү (орусча)").first()).toBeVisible();
    await expect(page.getByText("Узактыгы").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Өтүнмө калтыруу" }).first()).toBeVisible();
  });
});

test.describe("traveller's cabinet in Kyrgyz", () => {
  test("sign-in from /ky lands in /ky/account; sections, statuses and dates are Kyrgyz; the switch keeps the page", async ({
    page,
  }) => {
    await signInKyrgyz(page, TRAVELLER);
    await expect(page).toHaveURL(/\/ky\/account$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ky");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Салам, Нурбек Алиев!");

    const nav = page.getByRole("navigation", { name: "Кабинеттин бөлүмдөрү" });
    await nav.getByRole("link", { name: "Менин өтүнмөлөрүм" }).click();
    await expect(page).toHaveURL(/\/ky\/account\/bookings$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Менин өтүнмөлөрүм");
    await expect(page.getByRole("radio", { name: /^Баары/ })).toBeVisible();
    await expect(page.getByText("Тур өттү").first()).toBeVisible();
    // Kyrgyz dates: «2026-ж., 12-октябрь».
    await expect(page.locator("article").first()).toContainText(/\d{4}-ж\., \d{1,2}-[а-яө]+/);

    await pickLanguage(page, "Русский");
    await expect(page).toHaveURL(/:\/\/[^/]+\/account\/bookings$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Мои заявки");

    await open(page, "/account/profile");
    await pickLanguage(page, KG);
    await expect(page).toHaveURL(/\/ky\/account\/profile$/);
    await expect(page.getByRole("heading", { name: "Жеке маалымат" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Сырсөздү өзгөртүү" })).toBeVisible();
  });

  test("a guest on a Kyrgyz cabinet page signs in in Kyrgyz and comes back", async ({ page }) => {
    await open(page, "/ky/account/reviews");
    await expect(page).toHaveURL(/\/ky\/login\?redirect=/);
    await page.getByLabel("Email").fill(TRAVELLER);
    await page.getByLabel("Сырсөз", { exact: true }).fill(PASSWORD);
    await page.locator("form button[type=submit]").click();
    await expect(page).toHaveURL(/\/ky\/account\/reviews$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Менин пикирлерим");
  });

  test("the tour operator's cabinet and the admin panel have no switch", async ({ page }) => {
    await signIn(page, "altyn@e2e.kg");
    await open(page, "/organizer");
    await expect(languageButton(page)).toHaveCount(0);
    await signOut(page);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin");
    await expect(languageButton(page)).toHaveCount(0);
  });
});

test.describe("traveller's cabinet in Kyrgyz, phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test("the tab bar and the cabinet menu stay in Kyrgyz", async ({ page }) => {
    await signInKyrgyz(page, TRAVELLER);
    const tabs = page.getByRole("navigation", { name: "Негизги навигация" });
    await expect(tabs.getByRole("link", { name: /^Сапарлар/ })).toHaveAttribute(
      "href",
      "/ky/account/bookings",
    );
    await tabs.getByRole("link", { name: /^Профиль/ }).click();
    await expect(page).toHaveURL(/\/ky\/account$/);
    const hub = page.getByTestId("profile-hub");
    await expect(hub.locator('[aria-current="true"]')).toContainText("Саякатчы");
    await expect(hub.getByRole("link", { name: "Менин пикирлерим" })).toHaveAttribute(
      "href",
      "/ky/account/reviews",
    );
    await hub.getByRole("link", { name: "Жөндөөлөр" }).click();
    await expect(page).toHaveURL(/\/ky\/account\/settings$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Жөндөөлөр");
    await page.getByRole("link", { name: "Жеке маалымат жана сүрөт" }).click();
    await expect(page).toHaveURL(/\/ky\/account\/profile$/);
    // The globe with the page's language fits in the top bar and opens the other two.
    await expect(languageButton(page)).toBeVisible();
    await expect(languageButton(page)).toHaveText("KG · сом");
    await languageButton(page).click();
    for (const name of ["Русский", "English"]) {
      await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
    }
  });
});

// docs/i18n.md, «Запомненный язык»: the language last read is a cookie, and
// an address without a language opens in it.
test.describe("the remembered language", () => {
  test("an address without a language opens in Kyrgyz after Kyrgyz pages; «Русский» brings Russian back", async ({
    page,
  }) => {
    await noUnsplash(page);
    // Nothing remembered: the address as it is.
    await open(page, "/tours");
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");

    await open(page, "/ky");
    const cookies = await page.context().cookies();
    expect(cookies.find((c) => c.name === "tourricon_lang")?.value).toBe("ky");

    // A link from a letter, a friend or the app's icon: the server answers with the Kyrgyz page.
    const answer = await page.request.get("/tours?sort=new", { maxRedirects: 0 });
    expect(answer.status()).toBe(307);
    expect(answer.headers()["location"]).toMatch(/\/ky\/tours\?sort=new$/);
    await open(page, "/tours?sort=new#top");
    await expect(page).toHaveURL(/\/ky\/tours\?sort=new#top$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ky");
    await open(page, "/?source=pwa");
    await expect(page).toHaveURL(/\/ky\?source=pwa$/);

    // Pages without translations stay where they are.
    await open(page, "/no-such-page");
    await expect(page).toHaveURL(/:\/\/[^/]+\/no-such-page$/);

    // The person chooses Russian: it is remembered before the page changes.
    await open(page, "/ky/tours");
    await pickLanguage(page, "Русский");
    await expect(page).toHaveURL(/:\/\/[^/]+\/tours$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    await open(page, "/about");
    await expect(page).toHaveURL(/:\/\/[^/]+\/about$/);
  });

  test("a link inside the site from the Russian-only cabinet comes back in Kyrgyz", async ({
    page,
  }) => {
    await noUnsplash(page);
    await signIn(page, "altyn@e2e.kg");
    await open(page, "/ky/tours");
    await open(page, "/organizer");
    await expect(page).toHaveURL(/:\/\/[^/]+\/organizer$/);
    // The logo leads to «/»: the router takes it to the Kyrgyz home page without a page load.
    await page
      .locator("header")
      .getByRole("link", { name: "Tourricon", exact: true })
      .first()
      .click();
    await expect(page).toHaveURL(/\/ky$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "ky");
  });
});
