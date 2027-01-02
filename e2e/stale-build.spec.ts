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

test("the file that did not load stays a failure while the tab reloads, not an empty module", async ({
  page,
}) => {
  await open(page, "/about");
  // What Vite does with the event in a built site (handlePreloadError): a
  // prevented one turns the failed import into an import of nothing, and the
  // router read «component» of it — the error page before the reload and a
  // false error in the log. The dev server has no such code.
  await page.evaluate((text) => {
    window.sessionStorage.removeItem("tourricon:stale-build-reload");
    const event = new Event("vite:preloadError", { cancelable: true });
    (event as Event & { payload?: unknown }).payload = new Error(text);
    window.dispatchEvent(event);
    window.sessionStorage.setItem("e2e:import", event.defaultPrevented ? "nothing" : "failed");
    (window as unknown as { __mark?: boolean }).__mark = true;
  }, MISSING);
  await page.waitForFunction(() => !(window as unknown as { __mark?: boolean }).__mark);
  expect(await page.evaluate(() => window.sessionStorage.getItem("e2e:import"))).toBe("failed");
});

test("the tab is on its way to reload: the page's loader, not the error for a moment", async ({
  page,
}) => {
  // The page's file went with the old build until the tab is taken anew; the
  // site answers the reload slowly.
  let asked = 0;
  let answered = false;
  await page.route(/\/AboutPage\.tsx/, async (route) => {
    if (answered) return route.fallback();
    // Asked for ahead by the link to the page: its failure is not looked at here.
    if (new URL(page.url()).pathname !== "/about") return route.fulfill({ status: 404, body: "" });
    asked++;
    // The dev server does not tell of a file that did not load: the test does.
    await page.evaluate((text) => {
      const event = new Event("vite:preloadError", { cancelable: true });
      (event as Event & { payload?: unknown }).payload = new Error(text);
      window.dispatchEvent(event);
    }, MISSING);
    await route.fulfill({ status: 404, body: "" });
  });
  await open(page, "/tours");
  await page.route(
    (url) => /^\/(?:about|tours)\/?$/.test(url.pathname),
    async (route) => {
      if (!route.request().isNavigationRequest()) return route.fallback();
      await new Promise((done) => setTimeout(done, 3_000));
      answered = true;
      return route.fallback();
    },
  );
  await page.evaluate(() => {
    window.sessionStorage.removeItem("tourricon:stale-build-reload");
    // What the person sees until the new page is here.
    new MutationObserver(() => {
      const seen = document.body.textContent?.includes("Страница не загрузилась") ? "error" : "";
      if (seen) window.sessionStorage.setItem("e2e:seen", seen);
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.locator('a[href="/about"]').last().click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Открываем Кыргызстан", {
    timeout: 20_000,
  });
  expect(asked).toBeGreaterThan(0);
  expect(answered).toBe(true);
  expect(await page.evaluate(() => window.sessionStorage.getItem("e2e:seen"))).toBeNull();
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
