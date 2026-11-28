import { devices, expect, test, type Page } from "@playwright/test";
import { open, signIn, signOut, sql } from "./support/helpers";

// «Профиль» on a phone (ProfileHub) and «Настройки» (/account/settings):
// docs/app-shell.md, «Профиль на телефоне» and «Настройки».

const SHOTS = process.env["E2E_SHOTS"];
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
};
const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];
const hub = (page: Page) => page.getByTestId("profile-hub");
const tabs = (page: Page) => page.getByRole("navigation", { name: "Основная навигация" });
const noInstallPrompt = (page: Page) =>
  page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );

test.describe("phone", () => {
  test.use(IPHONE);

  test("a traveller: the two sides with «Стать организатором», the sections, «Настройки», «Выйти»", async ({
    page,
  }) => {
    await noInstallPrompt(page);
    await signIn(page, "nurbek@e2e.kg");
    await open(page, "/account");
    await expect(hub(page).getByRole("heading", { level: 1 })).toHaveText("Профиль");
    await expect(hub(page)).toContainText("Нурбек Алиев");
    const sides = hub(page).getByRole("group", { name: "Режим аккаунта" });
    await expect(sides.locator('[aria-current="true"]')).toContainText("Путешественник");
    await expect(sides.locator('[aria-current="true"]')).toContainText("Вы здесь");
    await expect(sides.getByRole("link", { name: /^Стать организатором/ })).toHaveAttribute(
      "href",
      "/organizer/onboarding",
    );
    // The old top of the cabinet is gone on phones: no mode badge, no EXTRA, no «Выйти».
    await expect(page.getByText("Режим путешественника")).toBeHidden();
    await expect(page.getByText("EXTRA", { exact: true })).toHaveCount(0);
    await expect(hub(page).getByRole("button", { name: "Выйти" })).toHaveCount(0);
    for (const name of ["Заявки и поездки", "Завершённые туры", "Мои отзывы", "Мои конкурсы"]) {
      await expect(hub(page).getByRole("link", { name: new RegExp(`^${name}`) })).toBeVisible();
    }
    // «Купить eSIM» only while sales are open (e2e/extra.spec.ts); the stand keeps them closed.
    await expect(hub(page).getByRole("link", { name: "Купить eSIM" })).toHaveCount(0);
    await shot(page, "profile-traveller");

    await hub(page).getByRole("link", { name: "Настройки" }).click();
    await expect(page).toHaveURL(/\/account\/settings$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Настройки");
    await expect(tabs(page).getByRole("link", { name: /^Профиль/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
    // «Тарифы» are for tour operators only.
    await expect(page.getByTestId("settings-plan")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Пароль" })).toHaveAttribute(
      "href",
      "/account/profile#password",
    );
    await expect(page.getByRole("link", { name: /^Telegram-бот/ })).toHaveAttribute(
      "href",
      "/account/profile#telegram",
    );
    await page.getByRole("button", { name: "Выйти" }).click();
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    await expect(tabs(page)).toHaveCount(0);
  });

  test("a tour operator: the operator's side, «Мой бизнес», switching with a card both ways; gold «Тарифы»", async ({
    page,
  }) => {
    await noInstallPrompt(page);
    sql(
      `update public.profiles set active_mode = 'organizer' where id = 'e0000000-0000-0000-0000-000000000002'`,
    );
    await signIn(page, "altyn@e2e.kg");
    await open(page, "/account");
    const sides = hub(page).getByRole("group", { name: "Режим аккаунта" });
    await expect(sides.locator('[aria-current="true"]')).toContainText("Организатор");
    await expect(sides.locator('[aria-current="true"]')).toContainText("Алтын Тоо");
    await expect(sides.locator('[aria-current="true"]')).toContainText(/Туров на сайте: \d+/);
    await expect(hub(page).getByRole("heading", { name: /^Мой бизнес · Алтын Тоо/ })).toBeVisible();
    await expect(hub(page).getByRole("link", { name: "Добавить тур" })).toHaveAttribute(
      "href",
      "/organizer/tours/new",
    );
    await expect(tabs(page).getByRole("link", { name: "Сводка" })).toBeVisible();
    // «Стать продавцом» is business; «Снаряжение» is the traveller's.
    await expect(hub(page).getByRole("link", { name: "Стать продавцом" })).toHaveAttribute(
      "href",
      "/shop/sell",
    );
    await expect(hub(page).getByRole("link", { name: "Снаряжение" })).toHaveCount(0);
    await shot(page, "profile-organizer");

    // The traveller card switches here and now: the bar follows, the page stays.
    await sides.getByRole("button", { name: /^Путешественник/ }).click();
    await expect(tabs(page).getByRole("link", { name: "Главная" })).toBeVisible();
    await expect(page).toHaveURL(/\/account$/);
    await expect(sides.locator('[aria-current="true"]')).toContainText("Путешественник");
    await expect(hub(page).getByRole("link", { name: /^Заявки и поездки/ })).toBeVisible();
    await expect(hub(page).getByRole("link", { name: "Снаряжение" })).toBeVisible();
    await expect(hub(page).getByRole("link", { name: "Стать продавцом" })).toHaveCount(0);
    expect(
      sql(
        `select active_mode from public.profiles where id = 'e0000000-0000-0000-0000-000000000002'`,
      ),
    ).toBe("tourist");

    await sides.getByRole("button", { name: /^Организатор/ }).click();
    await expect(tabs(page).getByRole("link", { name: "Сводка" })).toBeVisible();
    await expect(sides.locator('[aria-current="true"]')).toContainText("Организатор");

    await hub(page).getByRole("link", { name: "Настройки" }).click();
    const plan = page.getByTestId("settings-plan");
    await expect(plan).toContainText("Тарифы");
    await expect(plan).toContainText("Сейчас: Бесплатный — ранний доступ");
    await shot(page, "settings-organizer");
    await plan.click();
    await expect(page).toHaveURL(/\/organizer\/plan$/);
  });

  test("a long press on «Профиль» just opens it: no mode sheet", async ({ page }) => {
    await noInstallPrompt(page);
    await signIn(page, "altyn@e2e.kg");
    await open(page, "/");
    const profile = tabs(page).getByRole("link", { name: /^Профиль/ });
    const box = (await profile.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page).toHaveURL(/\/account$/);
    await signOut(page);
  });

  test("Kyrgyz and English: the hub and «Настройки» with the language row", async ({ page }) => {
    await noInstallPrompt(page);
    await signIn(page, "nurbek@e2e.kg");
    await open(page, "/ky/account");
    await expect(hub(page).getByRole("heading", { level: 1 })).toHaveText("Профиль");
    await expect(hub(page).locator('[aria-current="true"]')).toContainText("Саякатчы");
    await expect(hub(page).getByRole("link", { name: /^Уюштуруучу болуу/ })).toBeVisible();
    await hub(page).getByRole("link", { name: "Жөндөөлөр" }).click();
    await expect(page).toHaveURL(/\/ky\/account\/settings$/);
    const language = page.getByRole("group", { name: "Тил" });
    await expect(language.locator('[aria-current="true"]')).toHaveText("KG");
    await language.getByRole("link", { name: "English" }).click();
    await expect(page).toHaveURL(/\/en\/account\/settings$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  });
});

test("a computer keeps the cabinet as it was", async ({ page }) => {
  await signIn(page, "nurbek@e2e.kg");
  await open(page, "/account");
  await expect(page.getByRole("heading", { level: 1, name: /^Здравствуйте/ })).toBeVisible();
  await expect(hub(page)).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Разделы кабинета" })).toBeVisible();
});
