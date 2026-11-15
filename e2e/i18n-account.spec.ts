import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, open, signIn, signOut, pickLanguage, languageButton } from "./support/helpers";

// The traveller's cabinet in English and the language switch around it
// (docs/i18n.md): /en/account/… mirrors /account/…, the switch keeps the
// page, sign-in from an English page lands in the English cabinet, and the
// Russian-only tour operator's cabinet and admin panel have no switch.

const TRAVELLER = "nurbek@e2e.kg"; // two completed trips in the seed

async function signInEnglish(page: Page, email: string, path = "/en/login") {
  await open(page, path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.locator("form button[type=submit]").click();
  await expect(page).not.toHaveURL(/\/login/);
  await page.waitForLoadState("networkidle");
}

const header = (page: Page) => page.locator("header");

test.describe("traveller's cabinet in English", () => {
  test("sign-in from /en lands in /en/account; sections, statuses and dates are English; the switch keeps the page", async ({
    page,
  }) => {
    await signInEnglish(page, TRAVELLER);
    await expect(page).toHaveURL(/\/en\/account$/);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hello, Нурбек Алиев!");

    const nav = page.getByRole("navigation", { name: "Dashboard sections" });
    await expect(nav.getByRole("link", { name: "My requests" })).toHaveAttribute(
      "href",
      "/en/account/bookings",
    );
    await nav.getByRole("link", { name: "My requests" }).click();
    await expect(page).toHaveURL(/\/en\/account\/bookings$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("My requests");
    await expect(page.getByRole("radio", { name: /^All/ })).toBeVisible();
    await expect(page.getByText("Tour took place").first()).toBeVisible();
    // English dates: "October 12, 2026", no Russian month names.
    await expect(page.locator("article").first()).toContainText(
      /(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/,
    );

    await pickLanguage(page, "Русский");
    await expect(page).toHaveURL(/[^n]\/account\/bookings$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Мои заявки");
    await expect(page.getByText("Тур состоялся").first()).toBeVisible();

    await open(page, "/account/profile");
    await pickLanguage(page, "English");
    await expect(page).toHaveURL(/\/en\/account\/profile$/);
    await expect(page.getByRole("heading", { name: "Personal details" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Change password" })).toBeVisible();
  });

  test("a guest on an English cabinet page signs in in English and comes back", async ({
    page,
  }) => {
    await open(page, "/en/account/reviews");
    await expect(page).toHaveURL(/\/en\/login\?redirect=/);
    await page.getByLabel("Email").fill(TRAVELLER);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.locator("form button[type=submit]").click();
    await expect(page).toHaveURL(/\/en\/account\/reviews$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("My reviews");
  });

  test("the tour operator's cabinet and the admin panel are Russian only: no language switch", async ({
    page,
  }) => {
    await signIn(page, "altyn@e2e.kg");
    await open(page, "/organizer");
    await expect(languageButton(page)).toHaveCount(0);
    await signOut(page);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin");
    await expect(languageButton(page)).toHaveCount(0);
    // A public page has it again.
    await open(page, "/tours");
    await expect(languageButton(page)).toBeVisible();
  });
});

test.describe("traveller's cabinet in English, phone", () => {
  test.use({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });

  test("the tab bar and the cabinet menu stay in English", async ({ page }) => {
    await signInEnglish(page, TRAVELLER);
    const tabs = page.getByRole("navigation", { name: "Main navigation" });
    await expect(tabs.getByRole("link", { name: /^Trips/ })).toHaveAttribute(
      "href",
      "/en/account/bookings",
    );
    await tabs.getByRole("link", { name: /^Profile/ }).click();
    await expect(page).toHaveURL(/\/en\/account$/);
    // «Profile» (ProfileHub): the sections, then «Settings» (docs/app-shell.md).
    const hub = page.getByTestId("profile-hub");
    await expect(hub.getByRole("heading", { level: 1 })).toHaveText("Profile");
    await expect(hub.getByRole("link", { name: "My reviews" })).toHaveAttribute(
      "href",
      "/en/account/reviews",
    );
    await hub.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/en\/account\/settings$/);
    await page.getByRole("link", { name: "Personal details and photo" }).click();
    await expect(page).toHaveURL(/\/en\/account\/profile$/);
  });
});
