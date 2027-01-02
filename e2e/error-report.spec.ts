import { expect, test, type Page } from "@playwright/test";
import { APP_URL, open, sql } from "./support/helpers";

// The site's error log (docs/errors.md): an error in the browser lands in
// app_errors through report_client_error — source «client», the path without
// its query string, tokens replaced by «[token]». An extension's error, a
// cancelled request and an error while offline are not reported; a tab sends
// at most 10.
//
// The errors come from a small script the test serves from the site's own
// origin (a stack from another origin is an extension's and is left out).

const HELPERS = "/e2e-error-report/helpers.js";
const HELPERS_JS = `
window.__e2eThrow = function (message) { setTimeout(function () { throw new Error(message); }); };
window.__e2eReject = function (message, name) {
  var error = new Error(message);
  if (name) error.name = name;
  Promise.reject(error);
};
window.__e2eThrowTwice = function (message, wrapper, plain) {
  var reason = plain ? { code: "P0001", message: message } : new Error(message);
  setTimeout(function () { throw new Error(wrapper, { cause: reason }); });
  setTimeout(function () { throw reason; });
};
`;

/**
 * A made-up JWT ({"alg":"HS256"}.{"sub":"1"}."signature"), put together at run
 * time so that secret scanners do not take the file for a leak.
 */
const FAKE_JWT = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxIn0", "c2lnbmF0dXJl"].join(".");

/** A mark no other run shares. */
const markOf = (what: string) => `E2E-${what}-${Date.now()}-${Math.floor(Math.random() * 1e4)}`;

/** The rows whose message carries the mark, as objects. */
function rowsWith(mark: string) {
  const out = sql(`
    select coalesce(json_agg(json_build_object(
      'source', source, 'path', path, 'message', message, 'stack', stack, 'release', release,
      'lang', lang, 'user_agent', user_agent, 'user_id', user_id, 'fingerprint', fingerprint) order by id), '[]')
    from public.app_errors where message like '%${mark}%'`);
  return JSON.parse(out) as {
    source: string;
    path: string | null;
    message: string;
    stack: string | null;
    release: string | null;
    lang: string | null;
    user_agent: string | null;
    user_id: string | null;
    fingerprint: string;
  }[];
}

/**
 * The hydration errors (React #418) reported from a page. Other pages have
 * their own: a signed-in visitor's row from an earlier spec stays in the table.
 */
function hydrationRows(path: string) {
  return JSON.parse(
    sql(`select coalesce(json_agg(json_build_object('source', source, 'path', path, 'message', message) order by id), '[]')
         from public.app_errors where message ~* 'hydrat|#418' and path = '${path}'`),
  ) as { source: string; path: string | null; message: string }[];
}

/** Opens a page of the site with the helpers script loaded from the site's origin. */
async function openWithHelpers(page: Page, path: string) {
  await page.route(`${APP_URL}${HELPERS}`, (route) =>
    route.fulfill({ contentType: "application/javascript", body: HELPERS_JS }),
  );
  await open(page, path);
  await page.addScriptTag({ url: HELPERS });
}

const throwIn = (page: Page, message: string) =>
  page.evaluate(
    (m) => (window as unknown as { __e2eThrow: (m: string) => void }).__e2eThrow(m),
    message,
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
  // A guest's reports are limited by the sender — 10 in 10 minutes, and here
  // every test is the same one (20261201160000_cc_app_errors_limits.sql): each
  // test starts with none.
  sql(`delete from public.app_errors where source = 'client' and user_id is null`);
});

test("an uncaught error in the browser lands in app_errors: source client, the path without its query, no token", async ({
  page,
}) => {
  const mark = markOf("uncaught");
  await openWithHelpers(page, `/about?token=secret-${mark}#team`);
  await throwIn(page, `${mark} ${FAKE_JWT}`);

  await expect.poll(() => rowsWith(mark).length, { timeout: 10_000 }).toBe(1);
  const [row] = rowsWith(mark);
  expect(row?.source).toBe("client");
  expect(row?.path).toBe("/about");
  expect(row?.message).toBe(`Error: ${mark} [token]`);
  expect(row?.stack).toContain(`${APP_URL}${HELPERS}`);
  expect(row?.stack).not.toContain("eyJ");
  expect(row?.release).toBe("dev");
  expect(row?.lang).toBe("ru");
  expect(row?.user_agent).toContain("Mozilla");
  expect(row?.user_id).toBeNull();
  // The query string is nowhere: not in the path, not in the message or the stack.
  expect(
    sql(`select count(*) from public.app_errors
         where path like '%?%' or message like '%secret-${mark}%' or stack like '%secret-${mark}%'`),
  ).toBe("0");
});

test("a page the browser draws differently from the server (React #418) lands in app_errors", async ({
  page,
}) => {
  // A text of the page's root (the «skip to content» link, next to FlagsProbe —
  // outside the route's own content) is changed before React hydrates the
  // page: hydration fails, React draws the page again and reports it as a
  // recoverable error — before the root's effects run, so the log must be
  // listening by then (health audit HA-0042).
  const mark = markOf("hydration");
  await page.addInitScript((m) => {
    const seen = new MutationObserver(() => {
      const text = document.querySelector('a[href="#main"]')?.firstChild;
      if (!text?.nodeValue) return;
      seen.disconnect();
      text.nodeValue += ` ${m}`;
      document.documentElement.dataset["e2eChanged"] = "1";
    });
    seen.observe(document, { childList: true, subtree: true });
  }, mark);
  await open(page, "/about");
  await expect(page.locator("html")).toHaveAttribute("data-e2e-changed", "1");
  // React put the page right: the changed text is gone.
  await expect(page.locator('a[href="#main"]')).not.toContainText(mark);

  await expect.poll(() => hydrationRows("/about").length, { timeout: 10_000 }).toBeGreaterThan(0);
  expect(hydrationRows("/about")[0]).toMatchObject({ source: "client", path: "/about" });
});

test("the home page with a review written late in the UTC day hydrates without an error", async ({
  page,
}) => {
  // 19:00 UTC on October 5 is 01:00 on October 6 in Bishkek: the server (UTC)
  // and the browser (Asia/Bishkek, playwright.config.ts) must print the same
  // day, or React fails to hydrate the page and draws it again (#418).
  const review = "e6000000-0000-0000-0000-000000000001";
  const was = sql(`select created_at from public.reviews where booking_id = '${review}'`);
  sql(`delete from public.app_errors where message ~* 'hydrat|#418'`);
  sql(
    `update public.reviews set created_at = '2026-10-05 19:00:00+00' where booking_id = '${review}'`,
  );
  try {
    const mark = markOf("home-date");
    await openWithHelpers(page, "/");
    await expect(page.getByText("6 октября 2026").first()).toBeVisible();
    // A report sent after the page has settled has landed: one from the
    // hydration, sent before it, would have landed too.
    await throwIn(page, mark);
    await expect.poll(() => rowsWith(mark).length, { timeout: 10_000 }).toBe(1);
    expect(hydrationRows("/")).toEqual([]);
  } finally {
    sql(`update public.reviews set created_at = '${was}' where booking_id = '${review}'`);
  }
});

test("an error React wrapped in its own words is reported as what it is, once", async ({
  page,
}) => {
  // React tells of an error it drew the page again after (#422, #423, #520) in
  // words of its own; what happened is its cause.
  const built =
    "Minified React error #520; visit https://react.dev/errors/520 for the full message";
  const dev =
    "There was an error while hydrating but React was able to recover by instead client rendering the entire root.";
  // The last one: a refusal of the database is a plain object (src/lib/rpc.ts).
  for (const [wrapper, plain] of [
    [built, false],
    [dev, false],
    [built, true],
  ] as const) {
    const mark = markOf("wrapped");
    await openWithHelpers(page, "/about");
    await page.evaluate(
      ([m, w, p]) =>
        (
          window as unknown as { __e2eThrowTwice: (m: string, w: string, p: boolean) => void }
        ).__e2eThrowTwice(m, w, p),
      [mark, wrapper, plain] as const,
    );
    await expect.poll(() => rowsWith(mark).length, { timeout: 10_000 }).toBe(1);
    // A later report has landed: another one of the same error would have too.
    const after = markOf("after");
    await throwIn(page, after);
    await expect.poll(() => rowsWith(after).length, { timeout: 10_000 }).toBe(1);
    expect(rowsWith(mark).map((row) => row.message)).toEqual([
      `${plain ? "P0001" : "Error"}: ${mark}`,
    ]);
  }
  expect(
    sql(`select count(*) from public.app_errors
         where source = 'client' and message ~ '#520|able to recover'`),
  ).toBe("0");
});

/** What the log holds about /about, without the report the test sent itself. */
async function aboutRowsBut(page: Page, what: string) {
  await page.route(`${APP_URL}${HELPERS}`, (route) =>
    route.fulfill({ contentType: "application/javascript", body: HELPERS_JS }),
  );
  await page.addScriptTag({ url: HELPERS });
  // A later report has landed: the ones sent before it would have too.
  const after = markOf(what);
  await throwIn(page, after);
  await expect.poll(() => rowsWith(after).length, { timeout: 10_000 }).toBe(1);
  return JSON.parse(
    sql(`select coalesce(json_agg(message order by id), '[]') from public.app_errors
         where source = 'client' and path = '/about' and message not like '%${after}%'`),
  ) as string[];
}

test("a page's file went with an old build: the tab is taken anew, nothing in the log", async ({
  page,
}) => {
  let asked = 0;
  await page.route(/\/AboutPage\.tsx/, (route) =>
    ++asked === 1 ? route.fulfill({ status: 404, body: "" }) : route.fallback(),
  );
  await page.goto("/about");
  await expect.poll(() => asked).toBeGreaterThan(1);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Открываем Кыргызстан");
  expect(await aboutRowsBut(page, "old-build")).toEqual([]);
});

test("a page's file is missing after the reload too: a fault of the site, in the log once", async ({
  page,
}) => {
  await page.route(/\/AboutPage\.tsx/, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/about");
  await expect(page.getByRole("heading", { name: "Страница не загрузилась" })).toBeVisible({
    timeout: 20_000,
  });
  const rows = await aboutRowsBut(page, "missing");
  expect(rows).toHaveLength(1);
  // The browser's own words, not React's or the router's.
  expect(rows[0]).toMatch(/dynamically imported module|Importing a module script failed/);
});

test("an unhandled rejection is reported too", async ({ page }) => {
  const mark = markOf("rejection");
  await openWithHelpers(page, "/en/about");
  await page.evaluate(
    (m) => (window as unknown as { __e2eReject: (m: string) => void }).__e2eReject(m),
    mark,
  );
  await expect.poll(() => rowsWith(mark).length, { timeout: 10_000 }).toBe(1);
  expect(rowsWith(mark)[0]).toMatchObject({ source: "client", path: "/en/about", lang: "en" });
});

test("not reported: an extension's error, a foreign stack, a cancelled request, an error while offline", async ({
  page,
  context,
}) => {
  const mark = markOf("skip");
  await openWithHelpers(page, "/about");

  // A browser extension: its frames are not the site's.
  await page.evaluate((m) => {
    const error = new Error(`${m} extension`);
    error.stack = `Error: ${m} extension\n    at run (chrome-extension://abcdef/content.js:1:20)`;
    window.dispatchEvent(new ErrorEvent("error", { error, message: error.message }));
  }, mark);
  // Code that is not the site's (here: the test's own evaluate).
  await page.evaluate((m) => {
    setTimeout(() => {
      throw new Error(`${m} foreign`);
    });
  }, mark);
  // A cancelled request.
  await page.evaluate(
    (m) =>
      (window as unknown as { __e2eReject: (m: string, n: string) => void }).__e2eReject(
        `${m} abort`,
        "AbortError",
      ),
    mark,
  );
  // Offline.
  await context.setOffline(true);
  try {
    await throwIn(page, `${mark} offline`);
    await page.waitForTimeout(500);
  } finally {
    await context.setOffline(false);
  }

  // A control error after them: once it is there, the others would be too.
  await throwIn(page, `${mark} control`);
  await expect.poll(() => rowsWith(`${mark} control`).length, { timeout: 10_000 }).toBe(1);
  expect(rowsWith(mark).map((r) => r.message)).toEqual([`Error: ${mark} control`]);
});

test("a tab sends at most 10 reports, a reload of the tab included", async ({ page }) => {
  const mark = markOf("cap");
  await openWithHelpers(page, "/about");
  for (let i = 1; i <= 12; i++) await throwIn(page, `${mark} #${i}`);
  await expect.poll(() => rowsWith(mark).length, { timeout: 10_000 }).toBe(10);

  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.addScriptTag({ url: HELPERS });
  await throwIn(page, `${mark} after reload`);
  await page.waitForTimeout(1_500);
  expect(rowsWith(mark)).toHaveLength(10);
  expect(rowsWith(`${mark} after reload`)).toHaveLength(0);
});
