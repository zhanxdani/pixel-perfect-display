import { expect, test } from "@playwright/test";
import { open } from "./support/helpers";

// «≈ $» for foreigners (docs/catalog.md, «Цена в долларах»): the English site
// shows a price in som with dollars by the National Bank's rate of the day
// (the stand-in's 87,45 som for a dollar); the Russian site does not.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test("the rate of the day from the National Bank", async ({ request }) => {
  const res = await request.get("/api/rates");
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ usd: 87.45, eur: 101.2, date: "18.11.2026" });
});

test("English: «≈ $29» by the 2 500 som of the catalog card and on the tour page", async ({
  page,
}) => {
  await open(page, "/en/tours");
  const card = page
    .getByRole("link")
    .filter({ hasText: /2,500 som|2 500 som/ })
    .first();
  await expect(card.getByTestId("usd-price")).toHaveText("≈ $29");

  await open(page, "/en/tours/ala-archa-hike");
  await expect(page.getByTestId("usd-price").first()).toHaveText(
    "≈ $29 at today's National Bank rate",
  );
});

test("Russian and Kyrgyz: no dollars", async ({ page }) => {
  await open(page, "/tours");
  await expect(page.getByRole("link").filter({ hasText: "2 500" }).first()).toBeVisible();
  await expect(page.getByTestId("usd-price")).toHaveCount(0);
  await open(page, "/ky/tours/ala-archa-hike");
  await expect(page.getByTestId("usd-price")).toHaveCount(0);
});
