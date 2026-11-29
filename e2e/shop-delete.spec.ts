import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import { PASSWORD, open, runNotify, signIn, signOut, sql } from "./support/helpers";

// «Удалить магазин» (docs/shop.md, «Удалить магазин»; docs/trash.md): a
// moderator deletes a shop with a reason — it leaves the site with its
// things, the traveller's open request is closed and she is told, the shop's
// account is told why in Telegram and sees it in the cabinet; the team brings
// it back from «Корзина»; deleted again, an administrator wipes it out — the
// traveller's request keeps the name and says the shop is gone. On a phone the
// shops are cards with their names.

const id = (n: number) => `e9d10000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const MOD = { id: id(1), email: "shopdel-mod@e2e.kg", name: "Айгуль" };
const OWNER = { id: id(2), email: "shopdel-owner@e2e.kg", name: "Бакыт", chat: 700_201 };
const TRAVELLER = { id: id(3), email: "shopdel-traveller@e2e.kg", name: "Айжан", chat: 700_202 };
const PEOPLE = [MOD, OWNER, TRAVELLER];
const ids = PEOPLE.map((p) => `'${p.id}'`).join(", ");
const SHOP = { id: id(10), slug: "shopdel-pereval", name: "Перевал Удаляемый" };
/** Stays: the list is not empty after the first one is wiped out. */
const SHOP2 = { id: id(13), slug: "shopdel-tunduk", name: "Тундук Остаётся" };
const ITEMS = [
  { id: id(11), slug: "lamp", title: "Фонарь удаляемый" },
  { id: id(12), slug: "tent", title: "Палатка удаляемая" },
];
const REQUEST = id(20);
const REASON = "Продавал подделки под видом брендов";

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
const sentTo = async (chat: number) =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === chat,
  );
const row = (page: Page) => page.getByTestId("admin-shop-seller").filter({ hasText: SHOP.name });
const entry = (page: Page) => page.getByTestId("trash-entry").filter({ hasText: SHOP.name });

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ${PEOPLE.map((p) => `('${p.id}', '${p.email}', '${PASSWORD}', '{"name": "${p.name}"}', now(), now() - interval '30 days')`).join(", ")};
    update public.profiles set is_moderator = true, first_name = '${MOD.name}' where id = '${MOD.id}';
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${OWNER.id}', ${OWNER.chat}, ${OWNER.chat}, true),
      ('${TRAVELLER.id}', ${TRAVELLER.chat}, ${TRAVELLER.chat}, true);
    insert into public.shop_sellers (id, slug, name, kind, city, address, whatsapp, user_id, is_active, sort_order)
    values ('${SHOP.id}', '${SHOP.slug}', '${SHOP.name}', 'shop', 'Бишкек', 'ул. Киевская, 77', '996555000201',
      '${OWNER.id}', true, 1),
      ('${SHOP2.id}', '${SHOP2.slug}', '${SHOP2.name}', 'rental', 'Ош', null, null, null, true, 2);
    insert into public.shop_items (id, seller_id, category_id, slug, title_ru, sale_price, photos, is_active, status)
    select v.id::uuid, '${SHOP.id}', (select id from public.shop_categories order by sort_order limit 1), v.slug,
      v.title, 1500, '{/demo/kyrgyzstan.jpg}', true, 'published'
    from (values ${ITEMS.map((i) => `('${i.id}', '${i.slug}', '${i.title}')`).join(", ")}) v(id, slug, title);
    insert into public.shop_requests (id, item_id, seller_id, user_id, item_title, mode, quantity, name, phone,
      price, total, status, lang)
    values ('${REQUEST}', '${ITEMS[0]!.id}', '${SHOP.id}', '${TRAVELLER.id}', '${ITEMS[0]!.title}', 'buy', 1,
      '${TRAVELLER.name}', '+996555000202', 1500, 1500, 'new', 'ru');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_shop_notifications where user_id in (${ids});
    delete from public.trash where kind = 'shop' and entity_id = '${SHOP.id}';
    delete from public.shop_requests where seller_id = '${SHOP.id}';
    delete from public.shop_items where seller_id = '${SHOP.id}';
    delete from public.shop_sellers where id in ('${SHOP.id}', '${SHOP2.id}');
    delete from public.storage_purge;
    delete from auth.users where id in (${ids});
  `);
});

test("a moderator deletes the shop with a reason: off the site, the request closed, everyone told", async ({
  page,
  request,
}) => {
  await signIn(page, MOD.email);
  await open(page, "/admin/shop?tab=sellers");
  await row(page).getByTestId("shop-seller-delete").click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText(`Удалить магазин «${SHOP.name}»?`);
  await expect(dialog).toContainText("Открытые заявки туристов закроются");
  await dialog.getByRole("button", { name: "Удалить магазин" }).click();
  await expect(dialog.getByText("Укажите причину, от 3 до 500 символов")).toBeVisible();
  await dialog.getByTestId("shop-delete-reason").fill(REASON);
  await dialog.getByRole("button", { name: "Удалить магазин" }).click();
  await expect(page.getByText(`«${SHOP.name}» удалён. Закрыто заявок: 1`)).toBeVisible();
  await expect(row(page)).toContainText("Удалён");
  await expect(row(page)).toContainText(REASON);
  await expect(row(page).getByTestId("shop-seller-in-trash")).toBeVisible();
  await expect(row(page).getByRole("switch").last()).toBeDisabled();
  await signOut(page);

  expect((await request.get(`/shop/sellers/${SHOP.slug}`)).status()).toBe(404);
  expect((await request.get(`/shop/${SHOP.slug}/${ITEMS[0]!.slug}`)).status()).toBe(404);

  await runNotify();
  const owner = (await sentTo(OWNER.chat)).filter((c) => c.text?.includes("Магазин удалён"));
  expect(owner).toHaveLength(1);
  expect(owner[0]!.text).toContain(REASON);
  const button = owner[0]!.reply_markup?.inline_keyboard?.flat()[0];
  expect(button?.text).toBe("Написать команде");
  expect(button?.web_app?.url ?? button?.url).toMatch(/\/account\/messages\?with=team$/);
  const traveller = await sentTo(TRAVELLER.chat);
  expect(traveller.some((c) => c.text?.includes("Магазин удалён с Tourricon"))).toBe(true);
});

test("the traveller and the shop see what happened", async ({ page }) => {
  await signIn(page, TRAVELLER.email);
  await open(page, "/account/bookings?tab=gear");
  const card = page.getByTestId("shop-request").filter({ hasText: ITEMS[0]!.title });
  await expect(card.getByTestId("shop-request-status")).toHaveText("Отклонена");
  await expect(card.getByTestId("shop-request-seller-deleted")).toHaveText(
    "Магазин удалён с Tourricon",
  );
  await expect(card.getByRole("link", { name: "WhatsApp" })).toHaveCount(0);
  await signOut(page);

  await signIn(page, OWNER.email);
  await open(page, "/shop-cabinet");
  const notice = page.getByTestId("shop-cabinet-deleted");
  await expect(notice).toContainText("Магазин удалён командой Tourricon");
  await expect(notice).toContainText(`Причина: ${REASON}`);
  await expect(notice.getByRole("link", { name: "Написать команде" })).toHaveAttribute(
    "href",
    "/account/messages?with=team",
  );
  await signOut(page);
});

test("the team brings it back from «Корзина»; deleted again, an administrator wipes it out", async ({
  page,
  request,
}) => {
  await signIn(page, MOD.email);
  await open(page, "/admin/trash?kind=shop");
  await expect(entry(page)).toContainText("Магазин");
  await expect(entry(page).getByTestId("trash-shop")).toContainText(`Причина: ${REASON}`);
  await expect(entry(page).getByTestId("trash-shop")).toContainText("Товаров: 2");
  await entry(page).getByRole("button", { name: "Восстановить" }).click();
  await expect(page.getByText(`Восстановлено: «${SHOP.name}»`)).toBeVisible();
  expect((await request.get(`/shop/sellers/${SHOP.slug}`)).status()).toBe(200);

  await open(page, "/admin/shop?tab=sellers");
  await expect(row(page)).not.toContainText("Удалён");
  await row(page).getByTestId("shop-seller-delete").click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByTestId("shop-delete-reason").fill("Повторное нарушение");
  await dialog.getByRole("button", { name: "Удалить магазин" }).click();
  await expect(page.getByText(`«${SHOP.name}» удалён. Закрыто заявок: 0`)).toBeVisible();
  // A moderator cannot wipe it out at once.
  await open(page, "/admin/trash?kind=shop");
  await expect(entry(page).getByRole("button", { name: "Стереть сейчас" })).toHaveCount(0);
  await signOut(page);

  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/trash?kind=shop");
  await entry(page).getByRole("button", { name: "Стереть сейчас" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Стереть сейчас" }).click();
  await expect(page.getByText(`Стёрто: «${SHOP.name}»`)).toBeVisible();
  await open(page, "/admin/shop?tab=sellers");
  await expect(page.getByTestId("admin-shop-seller").filter({ hasText: SHOP2.name })).toBeVisible();
  await expect(row(page)).toHaveCount(0);
  // Only the name is left, for the traveller's request.
  expect(
    sql(`select name || ':' || (user_id is null) || ':' || (purged_at is not null)
         from public.shop_sellers where id = '${SHOP.id}'`),
  ).toBe(`${SHOP.name}:true:true`);
  expect(sql(`select count(*) from public.shop_items where seller_id = '${SHOP.id}'`)).toBe("0");
  await signOut(page);

  await signIn(page, TRAVELLER.email);
  await open(page, "/account/bookings?tab=gear");
  const card = page.getByTestId("shop-request").filter({ hasText: ITEMS[0]!.title });
  await expect(card).toContainText(SHOP.name);
  await expect(card.getByTestId("shop-request-seller-deleted")).toBeVisible();
  await signOut(page);
});

test.describe("a phone 390 px wide", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the shops are cards with their names, without sideways scroll", async ({ page }) => {
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/shop?tab=sellers");
    const cards = page.getByTestId("admin-shop-seller-card");
    await expect(cards.first()).toBeVisible();
    const names = await cards.locator("a[href^='/shop/sellers/']").allTextContents();
    expect(names.length).toBeGreaterThan(0);
    expect(names.every((n) => n.trim().length > 0)).toBe(true);
    await expect(cards.first().getByRole("button", { name: /^Удалить:/ })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await signOut(page);
  });
});
