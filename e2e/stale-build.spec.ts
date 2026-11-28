import { expect, test, type Page } from "@playwright/test";
import { open } from "./support/helpers";

// An old tab after a deploy (docs/deploy.md, «Старая вкладка после выкладки»;
// health audit HA-0033): Vite reports a page's code that did not load
// (vite:preloadError). The tab reloads only when that is a new build and
// nothing typed would be lost — not on any failure, not offline, not over a
// message being written.

const MISSING = "Failed to fetch dynamically imported module: https://tourricon.com/assets/x.js";

/** Marks the page, sends the event, and tells whether the page was reloaded. */
async function reloadsOn(page: Page, message: string): Promise<boolean> {
  await page.evaluate(() => {
    (window as unknown as { __mark?: boolean }).__mark = true;
    window.sessionStorage.removeItem("tourricon:stale-build-reload");
  });
  await page.evaluate((text) => {
    const event = new Event("vite:preloadError", { cancelable: true });
    (event as Event & { payload?: unknown }).payload = new Error(text);
    window.dispatchEvent(event);
  }, message);
  // A reload replaces the document: the mark is gone.
  try {
    await page.waitForFunction(() => !(window as unknown as { __mark?: boolean }).__mark, null, {
      timeout: 4_000,
    });
    await page.waitForLoadState("load");
    return true;
  } catch {
    return false;
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test("a page's code is gone after a deploy: the tab reloads once", async ({ page }) => {
  await open(page, "/about");
  expect(await reloadsOn(page, MISSING)).toBe(true);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("another failure of a preload does not reload the tab", async ({ page }) => {
  await open(page, "/about");
  expect(await reloadsOn(page, "Unexpected token '<'")).toBe(false);
});

test("offline is not a new build: the tab stays", async ({ page, context }) => {
  await open(page, "/about");
  await context.setOffline(true);
  try {
    expect(await reloadsOn(page, MISSING)).toBe(false);
  } finally {
    await context.setOffline(false);
  }
});

test("a message being written is not lost: the tab stays until it is sent or cleared", async ({
  page,
}) => {
  await open(page, "/about");
  await page.evaluate(() => {
    const area = document.createElement("textarea");
    area.setAttribute("data-testid", "draft");
    document.body.append(area);
  });
  const draft = page.getByTestId("draft");
  await draft.fill("Здравствуйте! Можно с ребёнком 10 лет?");
  expect(await reloadsOn(page, MISSING)).toBe(false);
  await expect(draft).toHaveValue("Здравствуйте! Можно с ребёнком 10 лет?");
  // Nothing typed any more: the next failure reloads.
  await draft.fill("");
  expect(await reloadsOn(page, MISSING)).toBe(true);
});
