import { expect, test, type Page } from "@playwright/test";

/*
 * What a page downloads (docs/i18n.md, «Что загружается»; health audit
 * HA-0082): the texts of its own language, and another one's only when it is
 * picked. The built files — their sizes, no staff texts on a public page —
 * are checked by scripts/first-load.mjs.
 */

/** The text files the browser asks for: "ru", "en", "ky". */
function textFiles(page: Page): Set<string> {
  const files = new Set<string>();
  page.on("request", (r) => {
    const m = /\/src\/i18n\/(ru|en|ky)\.ts/.exec(new URL(r.url()).pathname);
    if (m) files.add(m[1]!);
  });
  return files;
}

for (const [lang, path] of [
  ["ru", "/"],
  ["en", "/en/tours"],
  ["ky", "/ky/shop"],
] as const) {
  test(`${path}: the texts of its language only`, async ({ page }) => {
    const files = textFiles(page);
    await page.goto(path);
    // The page is taken over by the browser: the ram's button is drawn there only.
    // The first page of a run waits for the dev server to build it.
    await expect(page.getByTestId("kochkor-button")).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    expect([...files]).toEqual([lang]);
  });
}

test("a page without a language brings the remembered one too, for the parts that speak it", async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([{ name: "tourricon_lang", value: "ky", url: baseURL! }]);
  const files = textFiles(page);
  await page.goto("/auth/google");
  await expect(page.getByRole("alert")).toBeVisible();
  expect([...files].sort()).toEqual(["ky", "ru"]);
});

test("the page's texts do not load: the server's page stays, and comes alive when they do", async ({
  page,
}) => {
  let refused = 0;
  let opened = 0;
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.method() === "GET") opened++;
  });
  await page.route(/\/src\/i18n\/en\.ts/, (r) => {
    refused++;
    return r.abort();
  });
  await page.goto("/en/tours");
  // Asked for again; then the page is opened again, once: Safari asks for a file that failed no more.
  await expect.poll(() => opened, { timeout: 20_000 }).toBe(2);
  const before = refused;
  expect(before).toBeGreaterThan(1);
  await expect.poll(() => refused, { timeout: 20_000 }).toBeGreaterThan(before + 1);
  expect(opened).toBe(2);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(/Tourricon/);
  await expect(page.getByTestId("kochkor-button")).toHaveCount(0);

  await page.unroute(/\/src\/i18n\/en\.ts/);
  // In Safari with the next opening: no sooner than 30 seconds after the first.
  await expect(page.getByTestId("kochkor-button")).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("no connection: the page is not opened again, the server's one stays to be read", async ({
  page,
}) => {
  let opened = 0;
  let refused = 0;
  await page.route(/\/src\/i18n\/en\.ts/, (r) => {
    refused++;
    return r.abort();
  });
  // The first answer comes, everything asked of the site after it does not.
  await page.route(/\/en\/tours$/, (r) => (opened++ ? r.abort() : r.continue()));
  await page.goto("/en/tours");
  await expect.poll(() => refused, { timeout: 20_000 }).toBeGreaterThan(2);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(page.url()).toContain("/en/tours");
});

test("the language menu: the texts of the others come when it opens", async ({ page }) => {
  const files = textFiles(page);
  await page.goto("/en/tours");
  await expect(page.getByTestId("kochkor-button")).toBeVisible();
  expect([...files]).toEqual(["en"]);
  await page.getByTestId("lang-currency").first().click();
  await expect.poll(() => [...files].sort()).toEqual(["en", "ky", "ru"]);
});

test("the remembered language does not load: a page without a language works in Russian", async ({
  page,
  context,
  baseURL,
}) => {
  await context.addCookies([{ name: "tourricon_lang", value: "ky", url: baseURL! }]);
  await page.route(/\/src\/i18n\/ky\.ts/, (r) => r.abort());
  await page.goto("/auth/google");
  await expect(page.getByRole("alert")).toBeVisible();
});

test("the ram's other language: loaded when picked; without it the ram says it cannot answer", async ({
  page,
}) => {
  const files = textFiles(page);
  await page.route(/\/src\/i18n\/ky\.ts/, (r) => r.abort());
  await page.goto("/");
  await page.getByTestId("kochkor-button").click();
  const pick = async (lang: string) => {
    await page.getByTestId("kochkor-lang").click();
    await page.getByTestId(`kochkor-lang-${lang}`).click();
  };
  await expect(page.getByTestId("kochkor-lang")).toHaveAttribute("data-lang", "ru");

  await pick("en");
  await expect(page.getByTestId("kochkor-lang")).toHaveAttribute("data-lang", "en");
  expect(files.has("en")).toBe(true);

  // No connection for the Kyrgyz texts: the chat stays in the language it has.
  await pick("ky");
  await expect(page.getByTestId("kochkor-messages")).toContainText("Something went wrong");
  await expect(page.getByTestId("kochkor-lang")).toHaveAttribute("data-lang", "en");
});
