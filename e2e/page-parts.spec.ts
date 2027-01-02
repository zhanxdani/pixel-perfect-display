import { expect, test, type Page } from "@playwright/test";
import {
  PASSWORD,
  bishkekDay,
  completeProfileSql,
  countLoads,
  open,
  rpcAs,
  signIn,
  sql,
} from "./support/helpers";

// Windows and small parts in files of their own (docs/deploy.md, «Старая
// вкладка после выкладки»): a file that does not come never takes the page
// away. Opened by a tap — the page says so and the next tap opens it; come by
// itself — the page does without it. The tour page's own two are in
// booking-sheet.spec.ts, the others next to their sections: xp-traveller,
// reply-templates, esim, android-app, whatsapp-message.

const A = { id: "e9d10000-0000-0000-0000-0000000000f1", email: "parts-a@e2e.kg", nick: "parts_a" };
const B = { id: "e9d10000-0000-0000-0000-0000000000f2", email: "parts-b@e2e.kg", nick: "parts_b" };
const HORSE = "e5000000-0000-0000-0000-000000000003";
const LAKE = { id: "e5000000-0000-0000-0000-000000000004", slug: "issyk-kul-horse" };
const TRIP_FILE = /\/social\/CreateTripSheet\.tsx/;
const EDIT_FILE = /\/social\/EditTripSheet\.tsx/;
const ICON_FILE = /lucide-react_dynamic/;

const fallen = (page: Page) => page.getByText("Страница не загрузилась");
const failed = (page: Page) => page.getByText("Форма не загрузилась");
const form = (page: Page, title: string) => page.getByRole("dialog").filter({ hasText: title });

/** The file does not come, and the site does not say that there is a newer page to take. */
async function block(page: Page, file: RegExp) {
  await page.route(file, (r) => r.abort("internetdisconnected"));
  await page.route("**/*", (r) =>
    r.request().method() === "HEAD" ? r.abort("internetdisconnected") : r.fallback(),
  );
}

test.beforeAll(async () => {
  sql(
    [A, B]
      .map(
        (
          p,
        ) => `insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
          values ('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "Айдана"}', now(), now() - interval '30 days');`,
      )
      .join("\n"),
  );
  for (const p of [A, B]) completeProfileSql(p.email, p.nick);
  sql(`update public.profiles set social_onboarded_at = now() where id in ('${A.id}', '${B.id}');
       insert into public.friendships (user_low, user_high, status, requested_by, accepted_at)
       values ('${A.id}', '${B.id}', 'accepted', '${A.id}', now());`);
  // Both want the one: a match in the bell. Only B wants the other.
  for (const [email, tour] of [
    [B.email, HORSE],
    [B.email, LAKE.id],
    [A.email, HORSE],
  ]) {
    expect((await rpcAs(email!, "set_tour_like", { p_tour_id: tour })).status).toBe(200);
  }
});
test.afterAll(() => {
  sql(`delete from public.group_trips where host_id in ('${A.id}', '${B.id}');
       delete from public.tour_likes where user_id in ('${A.id}', '${B.id}');
       delete from auth.users where id in ('${A.id}', '${B.id}');`);
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test("the match after 👍: «Собрать поездку» did not load — the match stays, the next tap opens it", async ({
  page,
}) => {
  await signIn(page, A.email);
  await open(page, `/tours/${LAKE.slug}`);
  const loads = countLoads(page);
  await page.getByTestId("like-button").click();
  const match = page.getByTestId("wish-match-sheet");
  const collect = match.getByRole("button", { name: "Собрать поездку" });
  await expect(collect).toBeVisible();
  await block(page, TRIP_FILE);
  await collect.click();
  await expect(failed(page)).toBeVisible();
  await expect(fallen(page)).toHaveCount(0);
  await expect(collect).toBeVisible();

  await page.unroute(TRIP_FILE);
  await collect.click();
  await expect(form(page, "Поездка вместе")).toBeVisible();
  await expect(match).toHaveCount(0);
  expect(loads()).toBe(0);
});

test("the bell: «Собрать поездку» did not load — the list stays, the next tap opens it", async ({
  page,
}) => {
  await signIn(page, A.email);
  await open(page, "/");
  await block(page, TRIP_FILE);
  await page.locator("[data-testid=notifications-bell]:visible").click();
  const collect = page
    .getByTestId("notification")
    .filter({ hasText: "Совпадение" })
    .filter({ hasText: "Чон-Кемин" })
    .getByRole("button", { name: "Собрать поездку" });
  await collect.click();
  await expect(failed(page)).toBeVisible();
  await expect(fallen(page)).toHaveCount(0);
  await expect(collect).toBeVisible();

  await page.unroute(TRIP_FILE);
  await collect.click();
  await expect(form(page, "Поездка вместе")).toBeVisible();
});

test("one's own «Хочу поехать»: the trip form did not load — the profile stays, the next tap opens it", async ({
  page,
}) => {
  await signIn(page, A.email);
  await open(page, `/u/${A.nick}`);
  await page.getByRole("tab", { name: "Хочу поехать" }).click();
  await block(page, TRIP_FILE);
  const collect = page
    .getByTestId("profile-section-wishlist")
    .getByRole("button", { name: "Собрать поездку" })
    .first();
  await collect.click();
  await expect(failed(page)).toBeVisible();
  await expect(fallen(page)).toHaveCount(0);
  await expect(collect).toBeVisible();

  await page.unroute(TRIP_FILE);
  await collect.click();
  await expect(form(page, "Поездка вместе")).toBeVisible();
});

test("a group trip: «Изменить» did not load — the trip stays, the next tap opens it", async ({
  page,
}) => {
  const made = await rpcAs(A.email, "create_group_trip", {
    p_tour_id: LAKE.id,
    p_desired_date: bishkekDay(20),
    p_seats: null,
    p_note: null,
    p_from_booking: null,
  });
  expect(made.status).toBe(200);
  await signIn(page, A.email);
  await open(page, `/trips/${(made.body as { code: string }).code}`);
  await block(page, EDIT_FILE);
  const edit = page.getByRole("button", { name: "Изменить", exact: true });
  await edit.click();
  await expect(failed(page)).toBeVisible();
  await expect(fallen(page)).toHaveCount(0);
  await expect(edit).toBeVisible();

  await page.unroute(EDIT_FILE);
  await edit.click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a category's rare icon did not load: the home page shows the compass", async ({ page }) => {
  const before = sql(`select coalesce(icon, '') from public.categories where slug = 'lakes'`);
  sql(`update public.categories set icon = 'anchor' where slug = 'lakes'`);
  try {
    let asked = 0;
    await page.route(ICON_FILE, (r) => {
      asked++;
      return r.abort("internetdisconnected");
    });
    await open(page, "/");
    await expect.poll(() => asked).toBeGreaterThan(0);
    await page.waitForTimeout(1_000);
    await expect(fallen(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("svg.lucide-compass").first()).toBeAttached();
  } finally {
    sql(`update public.categories set icon = nullif('${before}', '') where slug = 'lakes'`);
  }
});

test("the texts of the other languages are on their way: a file that fails does not reload the page", async ({
  page,
}) => {
  await open(page, "/");
  const loads = countLoads(page);
  const asked: (() => void)[] = [];
  await page.route(/\/i18n\/(en|ky)\.ts/, async (r) => {
    await new Promise<void>((done) => asked.push(done));
    await r.continue();
  });
  await page.getByRole("button", { name: /Язык/ }).first().click();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  // What the built site's Vite says when a file did not come.
  await page.evaluate(() => {
    const event = new Event("vite:preloadError", { cancelable: true });
    (event as Event & { payload?: unknown }).payload = new Error(
      "Failed to fetch dynamically imported module: https://tourricon.com/assets/en.js",
    );
    window.dispatchEvent(event);
  });
  await page.waitForTimeout(2_000);
  expect(loads()).toBe(0);
  asked.forEach((go) => go());
});
