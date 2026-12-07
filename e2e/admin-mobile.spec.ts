import { expect, test, type Page } from "@playwright/test";
import { open, signIn, signOut, sql } from "./support/helpers";

// The admin panel on a 390 px phone (docs/admin-redesign/README.md): every
// page of the administrator and of the moderator fits the screen — no page
// scrolls sideways, tables turn into cards — and the panel's own bar leads
// from one group to another: «Пульт», the group menu, the section tabs.
// In WebKit too (webkit-specs.txt): the owner works from an iPhone.

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const MOD = "aigul@e2e.kg";
const setModerator = (on: boolean) =>
  sql(
    `update public.profiles set is_moderator = ${on} where id = (select id from auth.users where email = '${MOD}')`,
  );

// «Поход в ущелье Ала-Арча», published in the seed: its card in the panel.
// Not a tour waiting for review — opening one from the queue claims it.
const TOUR_PAGE = "/admin/tours/e5000000-0000-0000-0000-000000000001";

// Every section of the panel and the pages inside them a person opens most.
const ADMIN_PAGES = [
  "/admin",
  "/admin/moderation",
  "/admin/reviews",
  "/admin/contests",
  "/admin/contests/new",
  "/admin/xp/claims",
  "/admin/trash",
  "/admin/tours",
  TOUR_PAGE,
  "/admin/featured",
  "/admin/world",
  "/admin/references",
  "/admin/bookings",
  "/admin/chat",
  "/admin/funnel",
  "/admin/users",
  "/admin/xp",
  "/admin/xp/ledger",
  "/admin/xp/seasons",
  "/admin/xp/settings",
  "/admin/shop",
  "/admin/homes",
  "/admin/esim",
  "/admin/partner-requests",
  "/admin/partners",
  "/admin/home",
  "/admin/hero",
  "/admin/share",
  "/admin/about",
  "/admin/tutorials",
  "/admin/health",
  "/admin/switches",
  "/admin/log",
  "/admin/whatsapp",
];

const MODERATOR_PAGES = [
  "/admin",
  "/admin/moderation",
  "/admin/reviews",
  "/admin/contests",
  "/admin/trash",
  "/admin/tours",
  TOUR_PAGE,
  "/admin/featured",
  "/admin/world",
  "/admin/chat",
  "/admin/users",
  "/admin/xp/ledger",
  "/admin/shop",
  "/admin/homes",
  "/admin/partner-requests",
];

/**
 * The page is as wide as the screen: nothing sticks out sideways. The site's
 * wrapper clips what overflows (overflow-x-clip), so the document never grows
 * wider and its scrollWidth would not tell: each element of the page is
 * measured instead. Something wider than the screen is fine only inside its
 * own scrolling or clipping box (a strip of tabs, a wide table's scroller).
 */
async function expectNoSideScroll(page: Page, path: string) {
  // Wait for the page itself, not the bar: its heading is there.
  await expect(page.getByRole("heading", { level: 1 }).first(), path).toBeVisible();
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, `${path} scrolls sideways by ${over}px`).toBeLessThanOrEqual(0);
  const sticking = await page.evaluate(() => {
    const main = document.getElementById("main")!;
    const width = document.documentElement.clientWidth;
    const contained = (el: Element) => {
      for (let a: Element | null = el; a && a !== main; a = a.parentElement) {
        const css = getComputedStyle(a);
        if (["auto", "scroll", "hidden", "clip"].includes(css.overflowX)) return a !== el;
        if (css.clipPath !== "none" || css.position === "fixed") return true;
      }
      return false;
    };
    const out: string[] = [];
    for (const el of Array.from(main.querySelectorAll("*"))) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      if (r.right <= width + 1 && r.left >= -1) continue;
      if (contained(el)) continue;
      const name = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}`;
      out.push(
        `${name} «${(el.textContent ?? "").trim().slice(0, 30)}» ${Math.round(r.left)}…${Math.round(r.right)}`,
      );
      if (out.length >= 5) break;
    }
    return out;
  });
  // Soft: one run lists every page that does not fit, not only the first.
  expect.soft(sticking, `${path}: sticks out of the screen`).toEqual([]);
}

test.beforeAll(() => setModerator(true));
test.afterAll(() => setModerator(false));

// /admin/esim starts the eSIM worker when it opens, and the worker loads the
// TransitPay stand-in's catalogue (Georgia among it) into the database: the
// specs after this one (world-tours: «no eSIM for Georgia») would see it.
// This spec looks at the layout only, so the worker is not started — on that
// page alone: a route left on stalls «Снаряжение»'s network idle.
const WORKER = "**/functions/v1/esim-orders";

test("1) every administrator's page fits a 390 px screen", async ({ page }) => {
  // 33 pages, each to its network idle: past the default 90 s on CI.
  test.setTimeout(300_000);
  await signIn(page, "admin@e2e.kg");
  for (const path of ADMIN_PAGES) {
    if (path === "/admin/esim") await page.route(WORKER, (route) => route.abort());
    await open(page, path);
    await expect(page, path).toHaveURL(new RegExp(`${path.replace(/\//g, "\\/")}$`));
    await expectNoSideScroll(page, path);
    if (path === "/admin/esim") await page.unroute(WORKER);
  }
  await signOut(page);
});

test("2) every moderator's page fits a 390 px screen", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, MOD);
  for (const path of MODERATOR_PAGES) {
    await open(page, path);
    await expect(page, path).toHaveURL(new RegExp(`${path.replace(/\//g, "\\/")}$`));
    await expectNoSideScroll(page, path);
  }
  await signOut(page);
});

test("3) a table is cards on a phone: each value under its column's name", async ({ page }) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/users?q=aigul");
  const row = page.getByRole("row").filter({ hasText: MOD });
  await expect(row).toBeVisible();
  // The column's name goes with the value: «Статус» over «Активен».
  await expect(row.locator('td[data-label="Статус"]')).toBeVisible();
  const box = await row.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(390);
  await signOut(page);
});

test("4) the menu: «Пульт», the group menu and the tabs lead to the sections", async ({ page }) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Пульт" })).toBeVisible();

  // On «Пульт» a group's tile opens its first section.
  await page.getByRole("link", { name: "Открыть: Магазин и партнёры" }).click();
  await expect(page).toHaveURL(/\/admin\/shop$/);
  await expect(page.getByRole("heading", { level: 1, name: "Снаряжение" })).toBeVisible();

  // The group menu: another group, one tap.
  await page.getByRole("button", { name: /Группа разделов: Магазин и партнёры/ }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Пульт",
    /Модерация/,
    "Туры и каталог",
    /Заявки и общение/,
    "Люди и опыт",
    /Магазин и партнёры/,
    "Контент сайта",
    "Система",
    "На сайт",
  ]);
  await menu.getByRole("menuitem", { name: "Люди и опыт" }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await expect(page.getByRole("heading", { level: 1, name: "Пользователи" })).toBeVisible();

  // The group's tabs: a section of the same group.
  const tabs = page.getByRole("navigation", { name: "Разделы админ-панели" });
  await expect(tabs.getByRole("link", { name: "Пользователи" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await tabs.getByRole("link", { name: "Журнал опыта" }).click();
  await expect(page).toHaveURL(/\/admin\/xp\/ledger$/);
  await expect(page.getByRole("heading", { level: 1, name: "Журнал опыта" })).toBeVisible();

  // Back to «Пульт» with the grid button.
  await page.getByRole("link", { name: "Все разделы" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { level: 1, name: "Пульт" })).toBeVisible();
  await signOut(page);
});

test("5) the moderator's menu has their groups only", async ({ page }) => {
  await signIn(page, MOD);
  await open(page, "/admin/moderation");
  await page.getByRole("button", { name: /Группа разделов: Модерация/ }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Пульт",
    /Модерация/,
    "Туры и каталог",
    /Заявки и общение/,
    "Люди и опыт",
    /Магазин и партнёры/,
    "На сайт",
  ]);
  await menu.getByRole("menuitem", { name: "Туры и каталог" }).click();
  await expect(page).toHaveURL(/\/admin\/tours$/);
  // No «Справочники» in the moderator's tabs: an administrator's section.
  const tabs = page.getByRole("navigation", { name: "Разделы админ-панели" });
  await expect(tabs.getByRole("link")).toHaveText(["Все туры", "Выделение", "Направления"]);
  await signOut(page);
});
