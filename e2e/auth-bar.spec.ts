import { devices, expect, test, type Page } from "@playwright/test";
import { open, signIn } from "./support/helpers";

// «Войти» / «Регистрация» at the bottom of a phone for guests (GuestAuthBar,
// docs/app-shell.md «Баннер входа»).

const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];
const bar = (page: Page) => page.getByTestId("auth-bar");

test.describe("phone", () => {
  test.use(IPHONE);

  test("a guest gets the card in the page's language; its buttons sign in and come back", async ({
    page,
  }) => {
    await open(page, "/partners");
    await expect(bar(page)).toBeVisible();
    await expect(bar(page)).toContainText("Твоё приключение начинается здесь");
    // In capitals on screen, centred, and no ×: the card stays until the person signs in.
    const title = bar(page).locator("#auth-bar-title");
    await expect(title).toHaveCSS("text-transform", "uppercase");
    await expect(title).toHaveCSS("text-align", "center");
    await expect(bar(page).getByRole("button")).toHaveCount(0);
    // The page ends above the card: its bottom offset is the card's height and more.
    const card = await bar(page).boundingBox();
    const offset = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.body).paddingBottom),
    );
    expect(offset).toBeGreaterThanOrEqual(card!.height + 24);

    await bar(page).getByRole("link", { name: "Регистрация" }).click();
    await expect(page).toHaveURL(/\/register\?redirect=%2Fpartners$/);
    await expect(bar(page)).toHaveCount(0);
    await page.goBack();
    await bar(page).getByRole("link", { name: "Войти" }).click();
    await expect(page).toHaveURL(/\/login\?redirect=%2Fpartners$/);
    await page.getByLabel("Email").fill("nurbek@e2e.kg");
    await page.getByLabel("Пароль", { exact: true }).fill("password123");
    await page.locator("form button[type=submit]").click();
    // Signed in: back on the page, the tab bar instead of the card.
    await expect(page).toHaveURL(/\/partners$/);
    await expect(page.getByRole("navigation", { name: "Основная навигация" })).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
  });

  test("three languages", async ({ page }) => {
    await open(page, "/en");
    await expect(bar(page)).toContainText("Your adventure starts here");
    await expect(bar(page).getByRole("link", { name: "Sign up" })).toHaveAttribute(
      "href",
      "/en/register?redirect=%2Fen",
    );
    await open(page, "/ky");
    await expect(bar(page)).toContainText("Саякатың ушул жерден башталат");
    await expect(bar(page).getByRole("link", { name: "Кирүү" })).toHaveAttribute(
      "href",
      "/ky/login?redirect=%2Fky",
    );
    await expect(bar(page).getByRole("link", { name: "Катталуу" })).toBeVisible();
  });

  test("where the card is not (a tour), the menu has the way in", async ({ page }) => {
    await open(page, "/tours/burana-day");
    await expect(bar(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Открыть меню" }).click();
    const menuLink = page.locator("header nav").getByRole("link", {
      name: "Войти или зарегистрироваться",
    });
    await expect(menuLink).toBeVisible();
    await menuLink.click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("not on the catalog, a tour, the sign-in pages, nor while typing", async ({ page }) => {
    for (const path of ["/tours", "/tours/burana-day", "/login", "/register"]) {
      await open(page, path);
      await expect(bar(page), path).toHaveCount(0);
    }
    await open(page, "/");
    await expect(bar(page)).toBeVisible();
    // The keyboard is up: the card steps aside, and comes back after.
    await page.getByRole("searchbox").first().focus();
    await expect(bar(page)).toHaveCount(0);
    await page.getByRole("searchbox").first().blur();
    await expect(bar(page)).toBeVisible();
  });

  test("signed in: no card", async ({ page }) => {
    await signIn(page, "nurbek@e2e.kg");
    await open(page, "/");
    await expect(page.getByRole("navigation", { name: "Основная навигация" })).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
  });
});

test("a computer: no card (the header has «Войти»)", async ({ page }) => {
  await open(page, "/");
  await expect(page.locator("header").getByRole("link", { name: "Войти" })).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
});
