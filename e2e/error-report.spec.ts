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
