import { expect, test, type Page } from "@playwright/test";
import { IPHONE_APP, open } from "./support/helpers";

// «Какой вы путешественник?» (docs/quiz.md): five questions, the kind of
// traveller, «Подобрать тур» by its kind of tour, the picture for stories.

const HIKING = "e3000000-0000-0000-0000-000000000001";
const HORSES = "e3000000-0000-0000-0000-000000000002";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

async function answer(page: Page, ...texts: string[]) {
  for (const [i, text] of texts.entries()) {
    await expect(page.getByTestId("quiz-question")).toContainText(`${i + 1}`);
    await page.getByRole("button", { name: text, exact: true }).click();
  }
}

test("a nomad: the result, «Подобрать тур» by horse tours, the picture for stories", async ({
  page,
}) => {
  await open(page, "/quiz");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Какой вы путешественник?");
  await page.getByRole("button", { name: "Начать" }).click();
  await answer(
    page,
    "Чай у юрты на рассвете",
    "Тёплую шапку и термос",
    "Лошадь",
    "Бешбармак в юрте",
    "Войлочный шырдак",
  );
  const result = page.getByTestId("quiz-result");
  await expect(result).toHaveAttribute("data-type", "nomad");
  await expect(result.getByRole("heading", { level: 1 })).toHaveText("Вы — Кочевник!");
  await expect(result).toContainText("Сон-Куль, Кочкор, Таш-Рабат");
  await expect(page.getByTestId("quiz-pick")).toHaveAttribute("href", `/tours?category=${HORSES}`);

  // No «Поделиться» in a desktop browser: the picture is downloaded.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Скачать картинку" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("tourricon-nomad.png");
  const path = await file.path();
  const { statSync } = await import("node:fs");
  expect(statSync(path).size).toBeGreaterThan(20_000);

  await page.getByRole("button", { name: "Пройти ещё раз" }).click();
  await expect(page.getByTestId("quiz-question")).toContainText("Вопрос 1 из 5");
});

test("English: a peak hunter goes to hiking tours", async ({ page }) => {
  await open(page, "/en/quiz");
  await page.getByRole("button", { name: "Start" }).click();
  await answer(
    page,
    "Up at 5 for the pass",
    "Trekking poles",
    "On my own feet",
    "Soup by the fire after the climb",
    "A photo from the top",
  );
  await expect(page.getByTestId("quiz-result").getByRole("heading", { level: 1 })).toHaveText(
    "You are a Peak hunter!",
  );
  await expect(page.getByTestId("quiz-pick")).toHaveAttribute(
    "href",
    `/en/tours?category=${HIKING}`,
  );
});

test("inside an app that saves no files: the result is shared as a link, not «downloaded»", async ({
  browser,
}) => {
  // The Android app's web view: no canShare, navigator.share is the app's own.
  const app = await browser.newContext({
    ...IPHONE_APP,
    userAgent: `${IPHONE_APP.userAgent} Android`,
  });
  const page = await app.newPage();
  await page.addInitScript(() => {
    const w = window as unknown as { __shared: unknown[] };
    w.__shared = [];
    Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "share", {
      value: async (data: unknown) => void w.__shared.push(data),
      configurable: true,
    });
  });
  await open(page, "/quiz");
  await page.getByRole("button", { name: "Начать" }).click();
  await answer(
    page,
    "Чай у юрты на рассвете",
    "Тёплую шапку и термос",
    "Лошадь",
    "Бешбармак в юрте",
    "Войлочный шырдак",
  );
  await expect(page.getByRole("button", { name: "Скачать картинку" })).toHaveCount(0);
  await page.getByRole("button", { name: "Поделиться", exact: true }).click();
  expect(
    await page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared),
  ).toEqual([
    {
      text: "Я — Кочевник! А какой путешественник ты? Пройди тест Tourricon:",
      url: "https://tourricon.com/quiz",
    },
  ]);
  await app.close();
});

test("the ram's menu opens the quiz", async ({ page }) => {
  await open(page, "/");
  await page.getByTestId("kochkor-button").click();
  await page
    .getByTestId("kochkor-chips")
    .getByRole("button", { name: "🎲 Какой вы путешественник?", exact: true })
    .click();
  await page
    .getByTestId("kochkor-panel")
    .getByRole("link", { name: /Пройти тест/ })
    .click();
  await expect(page).toHaveURL(/\/quiz$/);
});
