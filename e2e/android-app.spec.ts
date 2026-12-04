import { devices, expect, test, type Page } from "@playwright/test";
import { APP_URL, open, signIn } from "./support/helpers";

// The Android app (docs/android-app.md): the site's side of it — the Digital
// Asset Links file that lets the app show tourricon.com without the browser's
// address bar, and «Удаление аккаунта», the page Google Play links to.

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const SHOTS = process.env["E2E_SHOTS"];
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
};

test("/.well-known/assetlinks.json: JSON with the app's packages and certificate fingerprints", async ({
  request,
}) => {
  const res = await request.get(`${APP_URL}/.well-known/assetlinks.json`, { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("application/json");
  const statements = (await res.json()) as {
    relation: string[];
    target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] };
  }[];
  expect(statements.length).toBeGreaterThan(0);
  for (const s of statements) {
    expect(s.relation).toEqual(["delegate_permission/common.handle_all_urls"]);
    expect(s.target.namespace).toBe("android_app");
    expect(s.target.package_name).toMatch(/^com\.tourricon\.app(\.preview)?$/);
    expect(s.target.sha256_cert_fingerprints.length).toBeGreaterThan(0);
    for (const f of s.target.sha256_cert_fingerprints) expect(f).toMatch(FINGERPRINT);
  }
});

test("«Удаление аккаунта» in three languages: the steps, the way without access, what goes and what stays", async ({
  page,
}) => {
  await open(page, "/delete-account");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Удаление аккаунта Tourricon");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "index,follow,max-image-preview:large",
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/delete-account$/);
  await expect(page.locator('link[rel="alternate"][hreflang="ky"]')).toHaveAttribute(
    "href",
    /\/ky\/delete-account$/,
  );
  const steps = page.getByRole("region", { name: "Как удалить аккаунт" }).getByRole("listitem");
  await expect(steps).toHaveCount(3);
  await expect(steps.nth(2)).toContainText("«удалить»");
  await expect(page.getByRole("link", { name: "Перейти к удалению" })).toHaveAttribute(
    "href",
    "/account/profile#delete-account",
  );
  await expect(page.getByRole("link", { name: "support@tourricon.com" })).toHaveAttribute(
    "href",
    "mailto:support@tourricon.com",
  );
  // Closed requests are kept without the person, not deleted (docs/account-deletion.md).
  const deleted = page.getByRole("region", { name: "Что удаляется" });
  await expect(deleted).toContainText("способы входа");
  await expect(deleted).not.toContainText("заявки");
  const kept = page.getByRole("region", { name: "Что остаётся и сколько хранится" });
  await expect(kept).toContainText(
    "закрытые заявки на туры и в магазинах остаются без вашего имени",
  );
  await expect(kept).toContainText("5 лет");
  await expect(page.getByText("Пока есть открытые заявки, аккаунт не удаляется")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Подробнее — в Политике конфиденциальности." }),
  ).toHaveAttribute("href", "/privacy#section-8");

  await open(page, "/en/delete-account");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Delete your Tourricon account");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("link", { name: "Go to account deletion" })).toHaveAttribute(
    "href",
    "/en/account/profile#delete-account",
  );

  await open(page, "/ky/delete-account");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tourricon аккаунтун өчүрүү");
  await expect(page.getByRole("link", { name: "Өчүрүүгө өтүү" })).toHaveAttribute(
    "href",
    "/ky/account/profile#delete-account",
  );

  const sitemap = await (await page.request.get(`${APP_URL}/sitemap-pages.xml`)).text();
  for (const path of ["/delete-account", "/en/delete-account", "/ky/delete-account"]) {
    expect(sitemap).toContain(`${path}</loc>`);
  }
});

test.describe("phone", () => {
  const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];
  test.use(IPHONE);

  test("a signed-in traveller goes from the page to the profile's «Удаление аккаунта»", async ({
    page,
  }) => {
    await page.addInitScript(() =>
      localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
    );
    await signIn(page, "nurbek@e2e.kg");
    await open(page, "/delete-account");
    await shot(page, "delete-account-phone");
    await expect(page.locator("body")).not.toHaveCSS("overflow-x", "scroll");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
    await page.getByRole("link", { name: "Перейти к удалению" }).click();
    await expect(page).toHaveURL(/\/account\/profile#delete-account$/);
    const section = page.locator("#delete-account");
    await expect(section.getByRole("button", { name: "Удалить аккаунт" })).toBeInViewport();
  });
});
