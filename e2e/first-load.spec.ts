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
    await expect(page.getByTestId("kochkor-button")).toBeVisible();
    expect(files).toContain(lang);
    // The dev server gives whole modules, the staff's Russian ones among them:
    // that no Russian texts come with a translated page is seen in the build.
    for (const other of ["en", "ky"]) if (other !== lang) expect(files).not.toContain(other);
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
