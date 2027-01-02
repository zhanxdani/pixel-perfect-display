import { devices, expect, test, type Page } from "@playwright/test";
import {
  APP_URL,
  expectNoSideScroll,
  open,
  signIn,
  sql,
  SUPABASE_URL,
  setFlag,
} from "./support/helpers";

// The Android app (docs/android-app.md): the site's side of it — the Digital
// Asset Links file that lets the app show tourricon.com without the browser's
// address bar, «Удаление аккаунта», the page Google Play links to, and /app,
// where people take the app from, with the ways to it.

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
  // Both apps, the sign-in the iPhone app has, and the phones notifications go to.
  const main = page.getByRole("main");
  await expect(main).toContainText("в приложениях Tourricon для iPhone и Android");
  await expect(steps.nth(0)).toContainText("Google, Apple, Telegram или WhatsApp");
  await expect(main).toContainText("подписки на уведомления в браузере и на телефоне");
  await expect(page.getByRole("link", { name: "Перейти к удалению" })).toHaveAttribute(
    "href",
    "/account/profile#delete-account",
  );
  await expect(page.getByRole("link", { name: "support@tourricon.com" })).toHaveAttribute(
    "href",
    "mailto:support@tourricon.com",
  );
  // Closed requests are kept without the person, not deleted; only those to
  // become a partner go (docs/account-deletion.md).
  const deleted = page.getByRole("region", { name: "Что удаляется" });
  await expect(deleted).toContainText("способы входа");
  await expect(deleted.getByRole("listitem").filter({ hasText: "заявки" })).toHaveText([
    /^заявки «Стать партнёром»: .*файлы — в течение суток/,
  ]);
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
  await expect(main).toContainText("in the Tourricon apps for iPhone and Android");
  await expect(main).toContainText("Google, Apple, Telegram or WhatsApp");
  await expect(main).toContainText("notification subscriptions in the browser and on the phone");

  await open(page, "/ky/delete-account");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tourricon аккаунтун өчүрүү");
  await expect(page.getByRole("link", { name: "Өчүрүүгө өтүү" })).toHaveAttribute(
    "href",
    "/ky/account/profile#delete-account",
  );
  await expect(main).toContainText("iPhone жана Android үчүн Tourricon тиркемелеринде");
  await expect(main).toContainText("Google, Apple, Telegram же WhatsApp");
  await expect(main).toContainText("браузердеги жана телефондогу билдирүүлөргө жазылуулар");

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

/* «Tourricon для Android» (/app): behind the flag «android_app», with the file from the storage. */
test.describe("the app's page", () => {
  test.describe.configure({ mode: "serial" });

  const RELEASE = {
    versionCode: 3,
    versionName: "1.2.0",
    minSdk: 26,
    file: "tourricon-1.2.0.apk",
    size: 4_160_730,
    sha256: "ab".repeat(32),
    date: "2027-01-10",
    oldestGood: 0,
    notes: { ru: ["Новое для туристов"], en: ["New for travellers"], ky: ["Саякатчыларга жаңы"] },
  };
  const storage = (method: "POST" | "DELETE") =>
    fetch(`${SUPABASE_URL}/storage/v1/object/app/android.json`, {
      method,
      headers: { "content-type": "application/json" },
      ...(method === "POST" ? { body: JSON.stringify(RELEASE) } : {}),
    });
  const footer = (page: Page) =>
    page.locator("footer").getByRole("link", { name: "Приложение для Android" });

  test.afterAll(async () => {
    setFlag("android_app", "off");
    sql("delete from storage.objects where bucket_id = 'app'");
  });

  test("closed: no page, no link; opened before the first version: «скоро»", async ({ page }) => {
    await open(page, "/app");
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Tourricon для Android");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,follow");
    await expect(footer(page)).toHaveCount(0);

    // Open in Russian only: search is told of no other language.
    setFlag("android_app", "all");
    sql("update public.site_flags set langs = array['ru'] where key = 'android_app'");
    await open(page, "/app");
    const versions = page.locator("link[rel='alternate'][hreflang]");
    await expect(versions).toHaveCount(2);

    setFlag("android_app", "all");
    await open(page, "/app");
    await expect(versions).toHaveCount(4);
    await open(page, "/");
    await footer(page).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tourricon для Android");
    await expect(
      page.getByRole("heading", { name: "Приложение скоро появится здесь" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: /Скачать приложение/ })).toHaveCount(0);
  });

  test("a computer: the file, its version and a code for the phone, in three languages", async ({
    page,
  }) => {
    expect((await storage("POST")).status).toBe(200);
    await open(page, "/app");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
      "content",
      "index,follow,max-image-preview:large",
    );
    const download = page.getByRole("link", { name: "Скачать приложение 4,2 МБ" });
    await expect(download).toHaveAttribute(
      "href",
      `${SUPABASE_URL}/storage/v1/object/public/app/tourricon-1.2.0.apk`,
    );
    await expect(
      page.getByText("Бесплатно · Android 8.0 и новее · Версия 1.2.0 от 10 января 2027"),
    ).toBeVisible();
    await expect(page.getByTestId("app-qr")).toBeVisible();
    await expect(page.getByRole("region", { name: "Что нового в версии 1.2.0" })).toContainText(
      "Новое для туристов",
    );
    await expect(
      page.getByRole("region", { name: "Как установить" }).getByRole("listitem"),
    ).toHaveCount(3);
    await shot(page, "app-page");
    await page.getByRole("button", { name: "Это безопасно?" }).click();
    await expect(page.getByText("Он подписан ключом Tourricon")).toBeVisible();
    await expect(page.getByText(RELEASE.sha256)).toBeVisible();

    await open(page, "/en/app");
    await expect(page.getByRole("link", { name: "Download the app 4.2 MB" })).toBeVisible();
    await expect(page.getByText("New for travellers")).toBeVisible();
    await expect(page.getByAltText("App screen: the list of tours").first()).toHaveAttribute(
      "src",
      "/media/app/tours-en.webp",
    );
    await open(page, "/ky/app");
    await expect(page.getByRole("link", { name: "Тиркемени жүктөп алуу 4,2 МБ" })).toBeVisible();
    await shot(page, "app-page-ky");

    const sitemap = await (await page.request.get(`${APP_URL}/sitemap-pages.xml`)).text();
    for (const path of ["/app", "/en/app", "/ky/app"]) expect(sitemap).toContain(`${path}</loc>`);
  });

  test("a computer: the code did not load — the page does without it", async ({ page }) => {
    let asked = 0;
    await page.route(/\/components\/QrCode\.tsx/, (r) => {
      asked++;
      return r.abort("internetdisconnected");
    });
    await open(page, "/app");
    await expect.poll(() => asked).toBeGreaterThan(0);
    await page.waitForTimeout(1_500);
    await expect(page.getByText("Страница не загрузилась")).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tourricon для Android");
    await expect(page.getByTestId("app-qr")).toHaveCount(0);
  });

  test.describe("an Android phone", () => {
    const { defaultBrowserType: _browser, ...PIXEL } = devices["Pixel 7"];
    test.use(PIXEL);

    test("the card and the settings lead to the page; no code for a camera", async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("tourricon:visits", "5"));
      await signIn(page, "nurbek@e2e.kg");
      await open(page, "/tours");
      const card = page.getByRole("region", { name: /Tourricon теперь и приложением/ });
      await shot(page, "app-card");
      await card.getByRole("link", { name: "Подробнее" }).click();
      await expect(page.getByRole("link", { name: /Скачать приложение/ })).toBeVisible();
      await expect(page.getByTestId("app-qr")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "У вас iPhone?" })).toHaveCount(0);
      // Opened anew: coming by a link, the page still slides in.
      await open(page, "/app");
      await expectNoSideScroll(page, "/app");
      await shot(page, "app-page-phone");
      // Seen once: the card does not come back on the next page.
      await open(page, "/tours");
      await expect(card).toHaveCount(0);

      await open(page, "/account/settings");
      await page.getByRole("main").getByRole("link", { name: "Приложение для Android" }).click();
      await expect(page).toHaveURL(/\/app$/);
    });
  });

  test.describe("an iPhone", () => {
    const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];
    test.use(IPHONE);

    test("says that the file is not for it", async ({ page }) => {
      await open(page, "/app");
      await expect(page.getByRole("heading", { name: "У вас iPhone?" })).toBeVisible();
      await expect(page.getByTestId("app-qr")).toHaveCount(0);
    });
  });

  test.describe("inside the app", () => {
    const { defaultBrowserType: _browser, ...PIXEL } = devices["Pixel 7"];
    test.use({ ...PIXEL, userAgent: `${PIXEL.userAgent} TourriconApp/1.2.0 NativeTabs/1` });

    test("has nothing to download", async ({ page }) => {
      await open(page, "/app");
      await expect(page.getByRole("heading", { name: "Вы уже в приложении" })).toBeVisible();
      await expect(page.getByRole("link", { name: /Скачать приложение/ })).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Как установить" })).toHaveCount(0);
    });
  });
});
