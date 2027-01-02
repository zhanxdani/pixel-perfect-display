import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, completeProfileSql, countLoads, open, signIn, sql } from "./support/helpers";

// «Оставить заявку» on the tour page: its form is a file of its own that comes
// once the page is up (docs/seo.md, «Скорость»). When it does not come, the tour
// stays on the screen and the tap says so (docs/deploy.md, «Старая вкладка после
// выкладки»).

const TOUR = "/tours/issyk-kul-horse";
const FORM_FILE = /\/booking\/BookingSheet\.tsx/;
const A = { id: "e9d00000-0000-0000-0000-0000000000f1", email: "booking-sheet@e2e.kg" };

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const title = (page: Page) => page.getByRole("heading", { level: 1, name: /Иссык-Кул/ });
const book = (page: Page) => page.getByRole("button", { name: "Оставить заявку" }).first();
const form = (page: Page) => page.getByRole("dialog");
const failed = (page: Page) => page.getByText("Форма заявки не загрузилась");

test.beforeAll(() => {
  sql(`insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
       values ('${A.id}', '${A.email}', '${PASSWORD}', '{"name": "Айдана"}', now());`);
  completeProfileSql(A.email, "booking_sheet");
});
test.afterAll(() => {
  sql(`delete from auth.users where id = '${A.id}';`);
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
  await signIn(page, A.email);
});

test("the form did not load, no connection: the tour stays, a later tap opens the form", async ({
  page,
}) => {
  const loads = countLoads(page);
  let refused = 0;
  await page.route(FORM_FILE, (r) => {
    refused++;
    return r.abort("internetdisconnected");
  });
  await open(page, TOUR);
  // Asked for by itself once the page is up; the failure is nobody's business yet.
  await expect.poll(() => refused).toBeGreaterThan(0);
  await expect(title(page)).toBeVisible();
  await expect(failed(page)).toHaveCount(0);

  // The site does not answer, and the browser still thinks it is online.
  await page.route("**/*", (r) => r.abort("internetdisconnected"));
  await book(page).click();
  await expect(failed(page)).toBeVisible();
  await expect(book(page)).toHaveAttribute("aria-busy", "false");
  await expect(title(page)).toBeVisible();
  await expect(form(page)).toHaveCount(0);

  await page.unroute("**/*");
  await page.unroute(FORM_FILE);
  await book(page).click();
  await expect(form(page)).toBeVisible();
  expect(loads()).toBe(1);
});

test("the form's file is gone with an old build: the tour stays, the tap takes the page anew", async ({
  page,
}) => {
  const loads = countLoads(page);
  await page.route(FORM_FILE, (r) => r.fulfill({ status: 404, body: "" }));
  await open(page, TOUR);
  await expect(title(page)).toBeVisible();
  expect(loads()).toBe(1);

  await book(page).click();
  await expect.poll(loads).toBe(2);
  await page.waitForLoadState("networkidle");
  // Still not there: no second reload in a row, the page says so.
  await book(page).click();
  await expect(failed(page)).toBeVisible();
  await page.unroute(FORM_FILE);
  await book(page).click();
  await expect(form(page)).toBeVisible();
  expect(loads()).toBe(2);
});

test("the form is on its way: the tap waits for it, the page is not reloaded", async ({ page }) => {
  const loads = countLoads(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const asked = page.waitForRequest(FORM_FILE);
  await page.route(FORM_FILE, async (r) => {
    await held;
    await r.continue();
  });
  await page.goto(TOUR);
  await asked;
  // What the built site's Vite says when a file did not come.
  await page.evaluate(() => {
    const event = new Event("vite:preloadError", { cancelable: true });
    (event as Event & { payload?: unknown }).payload = new Error(
      "Failed to fetch dynamically imported module: https://tourricon.com/assets/x.js",
    );
    window.dispatchEvent(event);
  });
  await page.waitForTimeout(2_000);
  expect(loads()).toBe(1);

  await book(page).click();
  await expect(book(page)).toHaveAttribute("aria-busy", "true");
  release();
  await expect(form(page)).toBeVisible();
  // By the attribute: under the open form the button is hidden from the roles.
  await expect(page.locator("button[aria-busy=true]")).toHaveCount(0);
});
