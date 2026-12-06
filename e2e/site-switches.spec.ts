import { expect, test, type Page } from "@playwright/test";
import { APP_URL, forgetLanguage, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// «Выключатели сайта» (docs/shop.md «Скрыть раздел», docs/agents-demo.md
// «Выключатель»): an administrator hides «Магазин для туристов» from visitors
// and «Дирижёр и оркестр» from the footer with one button each, on the
// panel's overview; the staff keep seeing the section.

test.describe.configure({ mode: "serial" });

const SHOTS = process.env["E2E_SHOTS"];
const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};
const flag = (key: string) => sql(`select is_on from public.site_flags where key = '${key}'`);
const allOn = () =>
  sql(`update public.site_flags set is_on = true where key in ('shop', 'agents_credit')`);
const switches = (page: Page) => page.getByTestId("site-switches");
const footer = (page: Page) => page.locator("footer");

// A shop and a thing of its own: the stand has none (e2e/db/seed.sql).
const SELLER = "e9b00000-0000-0000-0000-0000000000a1";
const ITEM = "e9b00000-0000-0000-0000-0000000000b1";
const thing = "switch-gear/switch-tent";
const cleanShop = () =>
  sql(`delete from public.shop_items where id = '${ITEM}';
    delete from public.shop_sellers where id = '${SELLER}';`);

test.beforeAll(() => {
  allOn();
  cleanShop();
  sql(`
    insert into public.shop_sellers (id, slug, name, kind, city, is_active, sort_order) values
      ('${SELLER}', 'switch-gear', 'Свитч', 'rental', 'Бишкек', true, 1);
    insert into public.shop_items (id, seller_id, category_id, slug, title_ru, photos,
      rent_price_day, rent_deposit, is_active, sort_order) values
      ('${ITEM}', '${SELLER}', (select id from public.shop_categories where slug = 'tents'),
        'switch-tent', 'Палатка для проверки', '{/demo/kyrgyzstan.jpg?switch}', 400, 5000, true, 1);`);
});
test.afterAll(() => {
  allOn();
  cleanShop();
});

test("the shop: hidden from visitors with one button, the staff still see it, back with one button", async ({
  browser,
  page,
}) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/switches");
  const shopRow = switches(page).getByTestId("switch-shop");
  await expect(switches(page)).toContainText("Выключатели сайта");
  await expect(shopRow).toContainText("Открыт для всех");
  await shopRow.getByRole("button", { name: "Скрыть магазин" }).click();
  await expect(page.getByText("Магазин скрыт от посетителей")).toBeVisible();
  await expect(shopRow).toHaveAttribute("data-on", "false");
  await expect(shopRow.getByRole("button", { name: "Открыть магазин" })).toBeVisible();
  expect(flag("shop")).toBe("f");
  await shot(page, "switches-shop-hidden");

  // A visitor: no links, «временно закрыт», out of search and the sitemap.
  const guest = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await open(guest, "/");
  await expect(guest.locator("header").getByRole("link", { name: /^Снаряжение/ })).toHaveCount(0);
  await expect(footer(guest).getByRole("link", { name: "Снаряжение" })).toHaveCount(0);
  // Every page of the section, in three languages (health audit HA-0010).
  for (const path of [
    "/shop",
    `/shop/${thing}`,
    "/shop/sellers/switch-gear",
    "/shop/sell",
    "/en/shop",
    `/en/shop/${thing}`,
    "/en/shop/sellers/switch-gear",
    "/ky/shop",
    `/ky/shop/${thing}`,
    "/ky/shop/sellers/switch-gear",
  ]) {
    await open(guest, path);
    await expect(guest.getByTestId("shop-closed")).toBeVisible();
    await expect(guest.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex,follow");
  }
  // /en and /ky remembered the language (docs/i18n.md): the Russian page again.
  await forgetLanguage(guest);
  await open(guest, "/shop");
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText(
    "Раздел «Снаряжение» временно закрыт",
  );
  await shot(guest, "switches-shop-closed");
  // The page drawn on the server is already the closed one.
  const html = await (await guest.request.get(`${APP_URL}/shop`)).text();
  expect(html).toContain("временно закрыт");
  const index = await (await guest.request.get(`${APP_URL}/sitemap.xml`)).text();
  expect(index).not.toContain("sitemap-shop.xml");
  expect(index).toContain("sitemap-tours.xml");
  expect(await (await guest.request.get(`${APP_URL}/sitemap-shop.xml`)).text()).not.toContain(
    "<loc>",
  );

  // The staff: the section as it is, under a note.
  await open(page, "/shop");
  await expect(page.getByTestId("shop-hidden-note")).toBeVisible();
  await expect(page.getByTestId("shop-closed")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Снаряжение");
  await open(page, `/shop/${thing}`);
  await expect(page.getByTestId("shop-hidden-note")).toBeVisible();
  // …and the same button on /admin/shop.
  await open(page, "/admin/shop");
  await page.getByTestId("switch-shop").getByRole("button", { name: "Открыть магазин" }).click();
  await expect(page.getByText("Магазин снова открыт")).toBeVisible();
  expect(flag("shop")).toBe("t");

  await open(guest, "/shop");
  await expect(guest.getByTestId("shop-closed")).toHaveCount(0);
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Снаряжение");
  await expect(guest.locator("header").getByRole("link", { name: /^Снаряжение/ })).toBeVisible();
  expect(await (await guest.request.get(`${APP_URL}/sitemap.xml`)).text()).toContain(
    "sitemap-shop.xml",
  );
  await guest.close();
  await signOut(page);
});

test("«Дирижёр и оркестр»: hidden and shown again from «Выключатели и функции»", async ({
  browser,
  page,
}) => {
  const guest = await browser.newPage();
  await open(guest, "/about");
  await expect(footer(guest)).toContainText("AI-Agents");

  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/switches");
  const row = switches(page).getByTestId("switch-agents_credit");
  await expect(row).toContainText("Показывается внизу каждой страницы");
  await row.getByRole("button", { name: "Скрыть" }).click();
  await expect(page.getByText("«Дирижёр и оркестр» скрыт")).toBeVisible();
  expect(flag("agents_credit")).toBe("f");

  await open(guest, "/about");
  await expect(footer(guest)).toContainText("Tourricon");
  await expect(footer(guest)).not.toContainText("AI-Agents");
  await expect(footer(guest)).not.toContainText("Дирижёр");

  await row.getByRole("button", { name: "Показать" }).click();
  await expect(page.getByText("«Дирижёр и оркестр» снова в подвале")).toBeVisible();
  await open(guest, "/about");
  await expect(footer(guest)).toContainText("AI-Agents");
  await guest.close();
  await signOut(page);
});

test("only an administrator: a moderator sees neither button, a traveller is refused", async ({
  page,
}) => {
  const MOD = "aigul@e2e.kg";
  sql(
    `update public.profiles set is_moderator = true where id = (select id from auth.users where email = '${MOD}')`,
  );
  try {
    await signIn(page, MOD);
    await open(page, "/admin");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(switches(page)).toHaveCount(0);
    // «Выключатели и функции» is the administrator's page: back to the queue.
    await open(page, "/admin/switches");
    await expect(page).toHaveURL(/\/admin\/moderation$/);
    await expect(switches(page)).toHaveCount(0);
    await open(page, "/admin/shop");
    await expect(page.getByTestId("shop-rent-site")).toBeVisible();
    await expect(page.getByTestId("switch-shop")).toHaveCount(0);
    const refused = await rpcAs(MOD, "admin_set_site_flag", { p_key: "shop", p_on: false });
    expect(JSON.stringify(refused)).toContain("admin_only");
  } finally {
    sql(
      `update public.profiles set is_moderator = false where id = (select id from auth.users where email = '${MOD}')`,
    );
  }
  expect(flag("shop")).toBe("t");
  const traveller = await rpcAs("nurbek@e2e.kg", "admin_set_site_flag", {
    p_key: "agents_credit",
    p_on: false,
  });
  expect(JSON.stringify(traveller)).toContain("admin_only");
  expect(flag("agents_credit")).toBe("t");
});
