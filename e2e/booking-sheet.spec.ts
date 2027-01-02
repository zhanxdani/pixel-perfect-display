import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, completeProfileSql, countLoads, open, signIn, sql } from "./support/helpers";

// «Оставить заявку» on the tour page: its form is a file of its own that comes
// once the page is up (docs/seo.md, «Скорость»). When it does not come, the tour
// stays on the screen and the tap says so (docs/deploy.md, «Старая вкладка после
// выкладки»).

const TOUR = "/tours/issyk-kul-horse";
const TOUR_ID = "e5000000-0000-0000-0000-000000000004";
const FORM_FILE = /\/booking\/BookingSheet\.tsx/;
const TRIP_FILE = /\/social\/CreateTripSheet\.tsx/;
const A = { id: "e9d00000-0000-0000-0000-0000000000f1", email: "booking-sheet@e2e.kg" };

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const title = (page: Page) => page.getByRole("heading", { level: 1, name: /Иссык-Кул/ });
const book = (page: Page) => page.getByRole("button", { name: "Оставить заявку" }).first();
const form = (page: Page) => page.getByRole("dialog");
const failed = (page: Page) => page.getByText("Форма не загрузилась");
/** The message lasts four seconds: gone sooner — it was taken away. */
const messageTakenAway = (page: Page) => expect(failed(page)).toHaveCount(0, { timeout: 1_500 });

test.beforeAll(() => {
  sql(`insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
       values ('${A.id}', '${A.email}', '${PASSWORD}', '{"name": "Айдана"}', now());`);
  completeProfileSql(A.email, "booking_sheet");
});
test.afterAll(() => {
  sql(`delete from public.tour_departures where tour_id = '${TOUR_ID}';
       delete from auth.users where id = '${A.id}';`);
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
  // The message would lie over the top of the form, and a tap on it closes the form.
  await messageTakenAway(page);
  await expect(form(page)).toBeVisible();
  expect(loads()).toBe(1);
});

test("the form did not load: something typed or the page left meanwhile — nothing is reloaded", async ({
  page,
}) => {
  const loads = countLoads(page);
  await page.route(FORM_FILE, (r) => r.fulfill({ status: 404, body: "" }));
  // «Does the site answer?» — asked before a new page is taken, answered late.
  const asked: (() => void)[] = [];
  await page.route(
    (url) => url.pathname === TOUR,
    async (r) => {
      if (r.request().method() === "HEAD") await new Promise<void>((done) => asked.push(done));
      await r.continue();
    },
  );
  await open(page, TOUR);
  await book(page).click();
  await expect.poll(() => asked.length).toBe(1);
  await page.evaluate(() => {
    const area = document.createElement("textarea");
    area.value = "Написано, пока сайт отвечал";
    document.body.append(area);
  });
  asked[0]();
  await expect(failed(page)).toBeVisible();
  expect(loads()).toBe(1);

  await page.evaluate(() => document.querySelector("body > textarea")?.remove());
  await book(page).click();
  await expect.poll(() => asked.length).toBe(2);
  await page.getByRole("link", { name: "Туры", exact: true }).first().click();
  await expect(page).toHaveURL(/\/tours$/);
  asked[1]();
  await page.waitForTimeout(2_000);
  expect(loads()).toBe(1);
});

test("the form of a chosen date did not load: the next tap opens it with that date", async ({
  page,
}) => {
  const id = sql(`insert into public.tour_departures (tour_id, starts_on, seats)
                  values ('${TOUR_ID}', (now() at time zone 'Asia/Bishkek')::date + 10, 4)
                  returning id`)
    .split("\n")[0]
    .trim();
  await page.route(FORM_FILE, (r) => r.abort("internetdisconnected"));
  // No answer to «does the site answer?»: the page is not taken anew.
  await page.route(
    (url) => url.pathname === TOUR,
    (r) => (r.request().method() === "HEAD" ? r.abort("internetdisconnected") : r.continue()),
  );
  // «Освободилось место» leads to such an address.
  await open(page, `${TOUR}?departure=${id}`);
  await expect(failed(page)).toBeVisible();
  await page.unroute(FORM_FILE);
  await book(page).click();
  await expect(form(page)).toBeVisible();
  await expect(form(page).getByRole("radio", { checked: true })).toHaveCount(1);
});

test("«Поехать с друзьями» did not load, no connection: the tour stays, a later tap opens it", async ({
  page,
}) => {
  const loads = countLoads(page);
  await open(page, TOUR);
  const friends = page.getByRole("button", { name: "Поехать с друзьями" });
  await expect(friends).toBeVisible();
  await page.route(TRIP_FILE, (r) => r.abort("internetdisconnected"));
  await page.route(
    (url) => url.pathname === TOUR,
    (r) => r.abort("internetdisconnected"),
  );
  await friends.click();
  await expect(failed(page)).toBeVisible();
  await expect(title(page)).toBeVisible();
  await expect(form(page)).toHaveCount(0);

  await page.unroute(TRIP_FILE);
  await friends.click();
  await expect(form(page)).toBeVisible();
  await messageTakenAway(page);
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
