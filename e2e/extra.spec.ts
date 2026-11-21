import { devices, expect, test } from "@playwright/test";
import { open, signIn, sql } from "./support/helpers";

// «Купить eSIM» (docs/extra.md): «Сервисы» in the header on wide screens; on
// phones the burger menu (guests) and «Профиль» (signed in) have the row while
// sales are open, and drop it while they are closed.
// Buy Tickets is not linked anywhere until the service exists: its page only
// answers a typed address and stays out of search.

test.describe("services, desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("«Сервисы» opens «Купить eSIM» in the page's language; Buy Tickets is not linked", async ({
    page,
  }) => {
    await open(page, "/");
    const header = page.locator("header");
    await expect(header.getByRole("link", { name: "Направления" })).toHaveCount(0);
    await header.getByRole("button", { name: "Сервисы" }).click();
    await page.getByRole("menuitem", { name: "Купить eSIM" }).click();
    await expect(page).toHaveURL(/\/esim$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("eSIM от TransitPay");
    await expect(page.getByText("Страница в разработке")).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,follow");

    await open(page, "/en/tours");
    await header.getByRole("button", { name: "Services" }).click();
    await expect(page.getByRole("menuitem", { name: "Buy eSIM" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Buy Tickets" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    // The page itself still answers a typed address, in the page's language.
    await open(page, "/en/tickets");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Buy Tickets");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,follow");
  });
});

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];

const salesOpen = (on: boolean) =>
  sql(`update public.esim_settings set sales_enabled = ${on} where id`);

test.describe("services, phone", () => {
  test.use(IPHONE);
  test.describe.configure({ mode: "serial" });
  test.beforeAll(() => salesOpen(true));
  // Closed again, as the stand has it (e2e/esim.spec.ts starts from there).
  test.afterAll(() => salesOpen(false));

  test("guests: «О нас» and «Купить eSIM» above «Войти» in the menu, no Buy Tickets", async ({
    page,
  }) => {
    await open(page, "/ky");
    await page.getByRole("button", { name: "Менюну ачуу" }).click();
    const menu = page.locator("header nav");
    await expect(menu.getByRole("link")).toHaveText([
      "Турлар",
      "Сынактар",
      "Уюштуруучуларга",
      "Биз жөнүндө",
      // «Магазин для туристов» (docs/shop.md): the stand runs with the section on; «Жаңы» by it for a month.
      /^Туристтер үчүн дүкөн/,
      "eSIM сатып алуу",
      "Кирүү же катталуу",
    ]);
    await expect(menu.getByRole("link", { name: "Биз жөнүндө" })).toHaveAttribute(
      "href",
      "/ky/about",
    );
    const esim = page.getByRole("link", { name: "eSIM сатып алуу" });
    await expect(page.getByRole("link", { name: "Buy Tickets" })).toHaveCount(0);
    const login = page.locator("header").getByRole("link", { name: "Кирүү" });
    const [e, l] = await Promise.all([esim.boundingBox(), login.boundingBox()]);
    expect(e!.y + e!.height).toBeLessThanOrEqual(l!.y);
    await esim.click();
    await expect(page).toHaveURL(/\/ky\/esim$/);
  });

  test("signed in: «Купить eSIM» in «Профиль»", async ({ page }) => {
    // The install prompt of a new account would cover the menu.
    await page.addInitScript(() =>
      localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
    );
    await signIn(page, "aigul@e2e.kg");
    await open(page, "/account");
    const hub = page.getByTestId("profile-hub");
    await expect(page.getByRole("link", { name: "Buy Tickets" })).toHaveCount(0);
    await hub.getByRole("link", { name: "Купить eSIM" }).click();
    await expect(page).toHaveURL(/\/esim$/);
  });

  test("sales closed: no «Купить eSIM» in the menu nor in «Профиль»", async ({ page }) => {
    salesOpen(false);
    try {
      await open(page, "/");
      await page.getByRole("button", { name: "Открыть меню" }).click();
      const menu = page.locator("header nav");
      await expect(menu.getByRole("link", { name: "О нас" })).toBeVisible();
      await expect(menu.getByRole("link", { name: "Купить eSIM" })).toHaveCount(0);
      await page.addInitScript(() =>
        localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
      );
      await signIn(page, "aigul@e2e.kg");
      await open(page, "/account");
      const hub = page.getByTestId("profile-hub");
      await expect(hub.getByRole("link", { name: "Настройки" })).toBeVisible();
      await expect(hub.getByRole("link", { name: "Купить eSIM" })).toHaveCount(0);
    } finally {
      salesOpen(true);
    }
  });
});
