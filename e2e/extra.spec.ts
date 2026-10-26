import { devices, expect, test } from "@playwright/test";
import { open, signIn } from "./support/helpers";

// eSIM Travel and Buy Tickets (docs/extra.md): «Сервисы» in the header on
// wide screens; on phones the burger menu (guests) and «Профиль» (signed in)
// have both buttons in one row. Their pages say the service is coming and stay
// out of search.

test.describe("services, desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("«Сервисы» opens eSIM Travel and Buy Tickets in the page's language", async ({ page }) => {
    await open(page, "/");
    const header = page.locator("header");
    await expect(header.getByRole("link", { name: "Направления" })).toHaveCount(0);
    await header.getByRole("button", { name: "Сервисы" }).click();
    await page.getByRole("menuitem", { name: "eSIM Travel" }).click();
    await expect(page).toHaveURL(/\/esim$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("eSIM Travel");
    await expect(page.getByText("Страница в разработке")).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,follow");

    await open(page, "/en/tours");
    await header.getByRole("button", { name: "Services" }).click();
    await page.getByRole("menuitem", { name: "Buy Tickets" }).click();
    await expect(page).toHaveURL(/\/en\/tickets$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Buy Tickets");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
  });
});

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];

test.describe("services, phone", () => {
  test.use(IPHONE);

  test("guests: both buttons in one row above «Войти» in the menu", async ({ page }) => {
    await open(page, "/ky");
    await page.getByRole("button", { name: "Менюну ачуу" }).click();
    const esim = page.getByRole("link", { name: "eSIM Travel" });
    const tickets = page.getByRole("link", { name: "Buy Tickets" });
    const login = page.locator("header").getByRole("link", { name: "Кирүү" });
    const [e, t, l] = await Promise.all([
      esim.boundingBox(),
      tickets.boundingBox(),
      login.boundingBox(),
    ]);
    expect(Math.round(e!.y)).toBe(Math.round(t!.y));
    expect(e!.y + e!.height).toBeLessThanOrEqual(l!.y);
    await tickets.click();
    await expect(page).toHaveURL(/\/ky\/tickets$/);
  });

  test("signed in: EXTRA in «Профиль»", async ({ page }) => {
    // The install prompt of a new account would cover the menu.
    await page.addInitScript(() =>
      localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
    );
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/account");
    await expect(page.getByText("EXTRA", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "eSIM Travel" }).click();
    await expect(page).toHaveURL(/\/esim$/);
  });
});
