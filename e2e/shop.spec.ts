import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import {
  APP_URL,
  IPHONE_APP,
  PASSWORD,
  goodsLinks,
  open,
  rpcFromPage,
  signIn,
  signOut,
  sql,
  runNotify,
} from "./support/helpers";
import { buttons, sentTo, target } from "./support/telegram";

// «Магазин для туристов» (docs/shop.md), stage 1: the shop window (/shop, a
// thing, a shop) in ru / en / ky, a traveller's request with dates and no
// payment, «Мои заявки» → «Снаряжение», the admin panel /admin/shop, the
// Telegram messages to the shop, the admins and the traveller, the sitemap,
// rent switched off by the staff, a sample shop (slug demo-…).

const TOURIST = {
  id: "e9a00000-0000-0000-0000-000000000001",
  email: "shop-tourist@e2e.kg",
  chat: 600_201,
};
const OWNER = {
  id: "e9a00000-0000-0000-0000-000000000002",
  email: "shop-owner@e2e.kg",
  chat: 600_202,
};
const ADMIN = { id: "e0000000-0000-0000-0000-000000000001", email: "admin@e2e.kg", chat: 600_200 };
const PEREVAL = "e9a00000-0000-0000-0000-0000000000a1";
const TUNDUK = "e9a00000-0000-0000-0000-0000000000a2";
const HIDDEN_SHOP = "e9a00000-0000-0000-0000-0000000000a3";
const BAG = "e9a00000-0000-0000-0000-0000000000b1";
const BOOTS = "e9a00000-0000-0000-0000-0000000000b2";
const LAMP = "e9a00000-0000-0000-0000-0000000000b3";
const HIDDEN_ITEM = "e9a00000-0000-0000-0000-0000000000b4";
/** A sample shop and its thing (docs/shop.md, «Пробные магазины»): the last test adds them. */
const SAMPLE_SHOP = "e9a00000-0000-0000-0000-0000000000a9";
const SAMPLE_ITEM = "e9a00000-0000-0000-0000-0000000000b9";
/** Only the staff see it. */
const SHOP_PHONE = "+996 312 909 090";
const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

/** yyyy-MM-dd of a day `plus` days from today. */
function day(plus: number) {
  const d = new Date();
  d.setDate(d.getDate() + plus);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const category = (slug: string) => `(select id from public.shop_categories where slug = '${slug}')`;

function clean() {
  sql(`
    delete from public.telegram_shop_notifications;
    delete from public.shop_requests;
    delete from public.shop_daily_stats;
    delete from public.shop_stat_hits;
    delete from public.shop_items;
    delete from public.shop_sellers;
    delete from public.shop_categories where slug = 'velosipedy';
    update public.site_flags set is_on = true;
    delete from storage.objects where bucket_id in ('shop-media', 'site-media');
    delete from public.admin_audit_log where action like 'shop.%';
    delete from public.telegram_accounts where telegram_id in (${TOURIST.chat}, ${OWNER.chat}, ${ADMIN.chat});
    delete from auth.users where id in ('${TOURIST.id}', '${OWNER.id}');
  `);
}

/** One run of telegram-notify, as a scheduler calls it. */

/** The chat a click opens: answered here, nothing goes to WhatsApp. */
async function stubWhatsApp(page: Page) {
  await page
    .context()
    .route("https://wa.me/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<title>wa</title>" }),
    );
}

const cards = (page: Page) => page.getByTestId("shop-card");

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  clean();
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
      ('${TOURIST.id}', '${TOURIST.email}', '${PASSWORD}', '{"name": "Айжан"}', now()),
      ('${OWNER.id}', '${OWNER.email}', '${PASSWORD}', '{"name": "Бакыт"}', now());
    update public.profiles set first_name = 'Айжан', last_name = 'Тестова', username = 'shop_aizhan',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${TOURIST.id}';
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${TOURIST.id}', ${TOURIST.chat}, ${TOURIST.chat}, true),
      ('${OWNER.id}', ${OWNER.chat}, ${OWNER.chat}, true)
    on conflict (user_id) do nothing;
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${ADMIN.id}', ${ADMIN.chat}, ${ADMIN.chat}, true)
    on conflict (user_id) do nothing;

    insert into public.shop_sellers (id, slug, name, kind, city, address, phone, whatsapp, hours,
      description_ru, description_en, user_id, is_active, sort_order) values
      ('${PEREVAL}', 'pereval', 'Перевал', 'rental', 'Бишкек', 'ул. Киевская, 77', '${SHOP_PHONE}',
        '996555000001', 'Ежедневно 10:00–19:00', 'Прокат снаряжения для походов.', 'Gear rental for hikes.',
        '${OWNER.id}', true, 1),
      ('${TUNDUK}', 'tunduk', 'Тундук', 'shop', 'Каракол', 'ул. Токтогула, 5', null, null, null,
        null, null, null, true, 2),
      ('${HIDDEN_SHOP}', 'hidden-shop', 'Скрытый магазин', 'shop', 'Ош', null, null, null, null,
        null, null, null, false, 3);
    insert into public.shop_items (id, seller_id, category_id, slug, title_ru, title_en, description_ru, photos,
      rent_price_day, rent_deposit, rent_min_days, sale_price, sizes, quantity, pack_items, match_words,
      is_active, sort_order) values
      ('${BAG}', '${PEREVAL}', ${category("sleeping")}, 'sleeping-bag', 'Спальник −10°', 'Sleeping bag −10°',
        'Тёплый спальник для ночёвок в горах.', '{/demo/kyrgyzstan.jpg?bag}', 300, 5000, 2, null, '{}', 6,
        '{sleeping}', '{спальник,sleeping bag}', true, 1),
      ('${BOOTS}', '${PEREVAL}', ${category("footwear")}, 'boots', 'Ботинки треккинговые', null,
        null, '{/demo/kyrgyzstan.jpg?boots}', 400, 3000, 1, 9500, '{41,42,43}', null,
        '{boots}', '{ботинки}', true, 2),
      ('${LAMP}', '${TUNDUK}', ${category("electronics")}, 'lamp', 'Фонарь налобный', null,
        null, '{}', null, null, 1, 1200, '{}', null, '{torch}', '{фонарь}', true, 1),
      ('${HIDDEN_ITEM}', '${PEREVAL}', ${category("tents")}, 'old-tent', 'Старая палатка', null,
        null, '{}', 500, null, 1, null, '{}', null, '{}', '{}', false, 3);
  `);
  ADMIN.chat = Number(
    sql(`select chat_id from public.telegram_accounts where user_id = '${ADMIN.id}'`),
  );
});

test.afterAll(clean);

test("the header's link and /shop: categories, «Напрокат | Купить», the city, the search, the shops", async ({
  page,
}) => {
  await open(page, "/");
  await page.getByTestId("nav-shop").click();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByRole("heading", { level: 1, name: "Снаряжение" })).toBeVisible();
  await expect(
    page.getByText("Снаряжение напрокат и в продажу от магазинов Кыргызстана"),
  ).toBeVisible();
  await expect(cards(page)).toHaveCount(3);
  await expect(page.getByTestId("shop-found")).toHaveText("Нашлось: 3");
  // A card: the title, the price, the shop and its city; hidden things are not there.
  const bag = cards(page).filter({ hasText: "Спальник −10°" });
  await expect(bag).toContainText(/от 300 сом\/день/);
  // The shop, then its rating (nobody has rated it yet) and its city.
  await expect(bag).toContainText("Перевал");
  await expect(bag.getByTestId("shop-rating")).toHaveText("Новый продавец");
  await expect(bag).toContainText("· Бишкек");
  await expect(page.getByText("Старая палатка")).toHaveCount(0);
  expect(await page.content()).not.toContain("312 909");

  // «Купить»: only things with a sale price, and that price leads.
  await page.getByTestId("shop-mode-buy").click();
  await expect(page).toHaveURL(/mode=buy/);
  await expect(cards(page)).toHaveCount(2);
  await expect(cards(page).filter({ hasText: "Ботинки треккинговые" })).toContainText(/9\s500 сом/);
  await page.getByTestId("shop-mode-all").click();
  await expect(cards(page)).toHaveCount(3);

  // A category (only the ones with things are offered), then the city.
  const categories = page.getByRole("navigation", { name: "Категории снаряжения" });
  await expect(categories.getByRole("button", { name: /Палатки/ })).toHaveCount(0);
  await categories.getByRole("button", { name: /Спальники и коврики/ }).click();
  await expect(page).toHaveURL(/category=sleeping/);
  await expect(cards(page)).toHaveCount(1);
  await categories.getByRole("button", { name: "Все" }).click();
  await page.getByLabel("Город").selectOption("Каракол");
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page)).toContainText("Фонарь налобный");
  await page.getByLabel("Город").selectOption("");

  // The search: a part of a word; nothing found — the hint and «Сбросить фильтры».
  await page.getByLabel("Поиск снаряжения").fill("ботин");
  await page.getByRole("button", { name: "Найти" }).click();
  await expect(page).toHaveURL(/q=/);
  await expect(cards(page)).toHaveCount(1);
  await page.getByLabel("Поиск снаряжения").fill("акваланг");
  await page.getByRole("button", { name: "Найти" }).click();
  await expect(page.getByTestId("shop-empty")).toHaveText(
    "Пока ничего не нашли. Напишите нам — подскажем, где взять",
  );
  await page.getByRole("button", { name: "Сбросить фильтры" }).click();
  await expect(cards(page)).toHaveCount(3);

  // The shops: the shown ones, each with its page.
  const shops = page.locator("section", {
    has: page.getByRole("heading", { name: "Магазины и прокаты" }),
  });
  await expect(shops.getByRole("link")).toHaveCount(2);
  await expect(shops).not.toContainText("Скрытый магазин");
  // «Есть прокат или магазин?»: the form «Стать продавцом» (e2e/shop-cabinet.spec.ts).
  await expect(page.getByTestId("shop-sell-link")).toHaveAttribute("href", "/shop/sell");
  await shops.getByRole("link", { name: /Перевал/ }).click();
  await expect(page).toHaveURL(/\/shop\/sellers\/pereval$/);
  await expect(page.getByRole("heading", { level: 1, name: "Перевал" })).toBeVisible();
  await expect(page.getByText("Бишкек, ул. Киевская, 77")).toBeVisible();
  await expect(page.getByText("Ежедневно 10:00–19:00")).toBeVisible();
  await expect(cards(page)).toHaveCount(2);
  const whatsapp = page.getByTestId("shop-whatsapp");
  await expect(whatsapp).toHaveAttribute("href", /^https:\/\/wa\.me\/996555000001\?text=/);
  expect(await page.content()).not.toContain("312 909");
});

test("the home page: «Снаряжение» under the reviews with the shop's things; «Смотреть все» opens /shop; gone while hidden", async ({
  page,
}) => {
  await open(page, "/");
  // Read once the page is idle, under «Что происходит на Tourricon».
  const gear = page.getByTestId("home-gear");
  await expect(gear).toBeAttached({ timeout: 15_000 });
  await gear.scrollIntoViewIfNeeded();
  await expect(gear.getByRole("heading", { level: 2, name: "Снаряжение" })).toBeVisible();
  await expect(gear).toContainText("Продажа и прокат от магазинов Кыргызстана");
  await expect(cards(page)).toHaveCount(3);
  for (const title of ["Спальник −10°", "Ботинки треккинговые", "Фонарь налобный"]) {
    await expect(gear).toContainText(title);
  }
  await expect(gear).not.toContainText("Старая палатка");
  expect(
    await page.evaluate(() => {
      const life = document.querySelector('[aria-labelledby="live-feed-title"]');
      const block = document.querySelector('[data-testid="home-gear"]');
      return !!life && !!block && !!(life.compareDocumentPosition(block) & 4);
    }),
  ).toBe(true);
  await gear.getByRole("link", { name: "Смотреть все" }).click();
  await expect(page).toHaveURL(/\/shop$/);
  await expect(page.getByRole("heading", { level: 1, name: "Снаряжение" })).toBeVisible();

  // In English; and nothing while an administrator keeps the section hidden.
  await open(page, "/en");
  await expect(page.getByTestId("home-gear")).toBeAttached({ timeout: 15_000 });
  await expect(
    page.getByTestId("home-gear").getByRole("heading", { level: 2, name: "Gear" }),
  ).toBeAttached();
  sql(`update public.site_flags set is_on = false where key = 'shop'`);
  try {
    await open(page, "/");
    await expect(page.locator('[aria-labelledby="live-feed-title"]')).toBeAttached({
      timeout: 15_000,
    });
    await page.waitForTimeout(3000);
    await expect(page.getByTestId("home-gear")).toHaveCount(0);
  } finally {
    sql(`update public.site_flags set is_on = true where key = 'shop'`);
  }
});

test("a thing's page; a guest fills the form, signs in and comes back to it; the request is sent", async ({
  page,
}) => {
  await stubWhatsApp(page);
  await open(page, "/shop/pereval/sleeping-bag");
  await expect(page.getByTestId("shop-item-title")).toHaveText("Спальник −10°");
  const rent = page.getByTestId("shop-rent-price");
  await expect(rent).toContainText(/300 сом в день/);
  await expect(rent).toContainText(/Залог: 5\s000 сом/);
  await expect(rent).toContainText("Минимальный срок: 2 дня");
  await expect(page.getByTestId("shop-sale-price")).toHaveCount(0);
  await expect(page.getByText("В наличии: 6")).toBeVisible();
  const seller = page.getByTestId("shop-seller");
  await expect(seller).toContainText("Перевал");
  await expect(seller).toContainText("Бишкек, ул. Киевская, 77");
  expect(await page.content()).not.toContain("312 909");

  // Search engines: the title, the canonical address, Product with a day's price.
  await expect(page).toHaveTitle(/Спальник −10° напрокат, Бишкек/);
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
    "href",
    /\/shop\/pereval\/sleeping-bag$/,
  );
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /^index,follow/);
  const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
  expect(ld).toContain('"@type":"Product"');
  expect(ld).toContain('"unitCode":"DAY"');

  // «Написать в WhatsApp»: a ready message; the click and the view are counted once.
  const popup = page.waitForEvent("popup");
  await seller.getByTestId("shop-whatsapp").click();
  const chat = await popup;
  // The new tab starts as about:blank: its address is read once it has left it
  // (wa.me, or wherever wa.me sends it on).
  await chat.waitForURL((url) => url.href !== "about:blank", { waitUntil: "commit" });
  expect(decodeURIComponent(chat.url())).toContain("Пишу с Tourricon про «Спальник −10°»");
  await chat.close();
  await expect
    .poll(() =>
      sql(`select views || ':' || whatsapp from public.shop_daily_stats where item_id = '${BAG}'`),
    )
    .toBe("1:1");

  // The form: shorter than the minimum is refused here; three days × two pieces.
  const form = page.getByTestId("shop-request-form");
  await form.locator("#sr-from").fill(day(5));
  await form.locator("#sr-to").fill(day(5));
  await form.getByRole("button", { name: "Оставить заявку" }).click();
  await expect(form.getByText("Минимальный срок проката — 2 дня")).toBeVisible();
  await form.locator("#sr-to").fill(day(7));
  await form.getByRole("button", { name: "+1" }).click();
  const total = page.getByTestId("shop-total");
  await expect(total).toContainText(/1\s800 сом/);
  await expect(total).toContainText(/3 дня × 300 × 2 шт\. = 1\s800 сом/);
  await expect(total).toContainText(/залог 10\s000 сом/);
  await form.locator("#sr-comment").fill("Заберу утром");

  // A guest: asked to sign in, and back at the form with what was filled in.
  await form.getByRole("button", { name: "Оставить заявку" }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "Войдите, чтобы оставить заявку" }),
  ).toBeVisible();
  await dialog.getByRole("link", { name: "Войти" }).click();
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await page.getByLabel("Email").fill(TOURIST.email);
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(/\/shop\/pereval\/sleeping-bag#shop-request$/);
  await expect(form.locator("#sr-from")).toHaveValue(day(5));
  await expect(form.locator("#sr-to")).toHaveValue(day(7));
  await expect(page.getByTestId("shop-quantity")).toHaveText("2");
  await expect(form.locator("#sr-comment")).toHaveValue("Заберу утром");
  await expect(form.locator("#sr-name")).toHaveValue(/Айжан/);

  await form.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(form.getByText("Проверьте номер телефона")).toBeVisible();
  await form.locator("#sr-phone").fill("+996 555 777 888");
  await form.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(page.getByTestId("shop-request-sent")).toContainText("Заявка отправлена");
  expect(
    sql(`select mode || ':' || quantity || ':' || total || ':' || deposit || ':' || status || ':' || (date_to - date_from)
         from public.shop_requests where user_id = '${TOURIST.id}'`),
  ).toBe("rent:2:1800:10000:new:2");
  // «Новая заявка» waits for the shop's account and for the admin.
  expect(
    sql(`select string_agg(distinct data ->> 'to', ',' order by data ->> 'to')
         from public.telegram_shop_notifications where kind = 'shop_request_new'`),
  ).toBe("admin,seller");

  // «Мои заявки» → «Снаряжение».
  await page.getByTestId("shop-request-sent").getByRole("link", { name: "Мои заявки" }).click();
  await expect(page).toHaveURL(/\/account\/bookings\?tab=gear$/);
  const request = page.getByTestId("shop-request");
  await expect(request).toHaveCount(1);
  await expect(request).toContainText("Спальник −10°");
  await expect(request.getByTestId("shop-request-status")).toHaveText("Ждёт ответа");
  await expect(request).toContainText(/1\s800 сом/);
  await expect(request).toContainText("Бишкек, ул. Киевская, 77");
  expect(await page.content()).not.toContain("312 909");
});

test("a second request for the same thing and the eleventh of a day are refused", async ({
  page,
}) => {
  await signIn(page, TOURIST.email);
  const send = (item: string, mode: "rent" | "buy", extra: Record<string, unknown> = {}) =>
    rpcFromPage(page, "submit_shop_request", {
      p_item: item,
      p_mode: mode,
      p_name: "Айжан",
      p_phone: "+996 555 777 888",
      ...extra,
    });
  const again = await send(BAG, "rent", { p_date_from: day(9), p_date_to: day(11) });
  expect(again.status).toBeGreaterThanOrEqual(400);
  expect(String(again.body?.["message"])).toMatch(/^shop_request_duplicate:/);
  const noSize = await send(BOOTS, "buy");
  expect(String(noSize.body?.["message"])).toMatch(/^shop_invalid_size:/);

  sql(`
    insert into public.shop_requests (item_id, seller_id, user_id, item_title, mode, quantity, name, phone,
      price, total, status)
    select null, '${TUNDUK}', '${TOURIST.id}', 'Десять за день', 'buy', 1, 'Айжан', '+996555777888', 1, 1, 'done'
    from generate_series(1, 9);
  `);
  const eleventh = await send(LAMP, "buy");
  expect(eleventh.status).toBeGreaterThanOrEqual(400);
  expect(String(eleventh.body?.["message"])).toMatch(/^shop_rate_limited:/);
  sql(`delete from public.shop_requests where item_title = 'Десять за день'`);
});

test("the admin confirms the request; the traveller sees «Подтверждена»; Telegram tells everyone", async ({
  page,
}) => {
  await signIn(page, ADMIN.email);
  await open(page, "/admin/shop");
  await expect(page.getByRole("heading", { level: 1, name: "Снаряжение" })).toBeVisible();
  const row = page.getByTestId("admin-shop-request");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Спальник −10°");
  await expect(row).toContainText("Айжан");
  await expect(row).toContainText("+996 555 777 888");
  await expect(row).toContainText(`Перевал · ${SHOP_PHONE}`);
  await expect(row).toContainText(/2 шт\./);
  await expect(row).toContainText("Заберу утром");

  await row.getByRole("button", { name: "Подтвердить" }).click();
  const dialog = page.getByRole("dialog", { name: "Подтвердить заявку" });
  await dialog.getByLabel("Сообщение туристу (необязательно)").fill("Заберите до 18:00");
  await dialog.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page.getByText("Заявка подтверждена")).toBeVisible();
  await expect(page.getByText("Нет заявок с таким статусом.")).toBeVisible();
  await page.getByRole("button", { name: "Подтверждены" }).click();
  await expect(row.getByTestId("shop-request-status")).toHaveText("Подтверждена");
  await expect(row.getByRole("button", { name: "Выдано" })).toBeVisible();
  expect(
    sql(`select count(*) from public.admin_audit_log where action = 'shop.request.accepted'`),
  ).toBe("1");

  // Telegram: the shop's account and the admin learn of the request, the traveller of the answer.
  await runNotify();
  const toShop = (await sentTo(OWNER.chat)).find((c) =>
    c.text?.includes("Новая заявка на снаряжение"),
  );
  expect(toShop?.text).toContain("«Спальник −10°» · Перевал");
  expect(toShop?.text).toContain("Турист: Айжан");
  expect(toShop?.text).toContain("+996 555 777 888");
  expect(toShop?.text).toMatch(/Сумма: 1 800 сом, залог 10 000 сом/);
  expect(buttons(toShop).map((b) => b.url)).toContain("https://wa.me/996555777888");
  expect(buttons(toShop).some((b) => b.text === "Открыть заявки")).toBe(false);
  const toAdmin = (await sentTo(ADMIN.chat)).find((c) =>
    c.text?.includes("Новая заявка на снаряжение"),
  );
  expect(target(toAdmin, "Открыть заявки")).toMatch(/\/admin\/shop$/);
  const toTourist = (await sentTo(TOURIST.chat)).find((c) =>
    c.text?.includes("Заявка на снаряжение подтверждена"),
  );
  expect(toTourist?.text).toContain("Где забрать: ул. Киевская, 77 · Ежедневно 10:00–19:00");
  expect(toTourist?.text).toContain("Магазин пишет: Заберите до 18:00");
  expect(target(toTourist, "Мои заявки")).toMatch(/\/account\/bookings\?tab=gear$/);
  expect(
    sql(`select count(*) from public.telegram_shop_notifications where status <> 'sent'`),
  ).toBe("0");

  // The traveller.
  await signOut(page);
  await signIn(page, TOURIST.email);
  await open(page, "/account/bookings");
  await page.getByTestId("requests-tab-gear").click();
  const request = page.getByTestId("shop-request");
  await expect(request.getByTestId("shop-request-status")).toHaveText("Подтверждена");
  await expect(request).toContainText("Магазин пишет: Заберите до 18:00");
  await expect(request.getByRole("button", { name: "Отменить заявку" })).toHaveCount(0);
});

test("the admin adds a shop and a thing with a photo: on /shop, on the shop's page, in the sitemap; hides and deletes it", async ({
  page,
  request,
}) => {
  await signIn(page, ADMIN.email);
  await open(page, "/admin/shop?tab=sellers");
  await expect(page.getByTestId("admin-shop-seller")).toHaveCount(3);
  // The staff see the shop's phone here.
  await expect(page.getByTestId("admin-shop-seller").filter({ hasText: "Перевал" })).toContainText(
    SHOP_PHONE,
  );
  await page.getByRole("button", { name: "Добавить магазин" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog.getByText("Название — от 1 до 80 символов")).toBeVisible();
  await dialog.getByLabel("Название *").fill("Ала-Тоо Прокат");
  await dialog.getByLabel("Город").fill("Бишкек");
  await dialog.getByLabel("WhatsApp для туристов").fill("0555 123 456");
  await dialog.getByLabel("Аккаунт магазина на Tourricon").fill("nobody@e2e.kg");
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog.getByText("Аккаунт не найден. Проверьте email или никнейм")).toBeVisible();
  // One account — one shop: the owner of «Перевал» cannot get a second one.
  await dialog.getByLabel("Аккаунт магазина на Tourricon").fill(OWNER.email);
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(dialog.getByText("У этого аккаунта уже есть магазин")).toBeVisible();
  await dialog.getByLabel("Аккаунт магазина на Tourricon").fill(TOURIST.email);
  await dialog.getByRole("button", { name: "Добавить" }).click();
  await expect(page.getByText("Добавлено")).toBeVisible();
  // The thing below gets the same toast: this one goes first, or both are on screen.
  await expect(page.getByText("Добавлено")).toBeHidden();
  const shopRow = page.getByTestId("admin-shop-seller").filter({ hasText: "Ала-Тоо Прокат" });
  await expect(shopRow).toContainText("WhatsApp +996 555 123 456");
  await expect(shopRow).toContainText("Заявки придут");

  // A thing with a photo.
  await page.getByRole("tab", { name: /Товары/ }).click();
  await expect(page.getByTestId("admin-shop-item")).toHaveCount(4);
  await page.getByRole("button", { name: "Добавить товар" }).click();
  await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(dialog.getByText("Выберите магазин")).toBeVisible();
  // No shop yet: «Прокат и продажа», each price is asked for under its own field.
  const offer = dialog.getByRole("radiogroup", { name: "Как предлагаете" });
  await expect(offer.getByRole("radio", { name: "Прокат и продажа" })).toBeChecked();
  await expect(dialog.getByText("Укажите цену за день")).toBeVisible();
  await expect(dialog.getByText("Укажите цену продажи")).toBeVisible();
  await dialog.getByLabel("Магазин *").selectOption({ label: "Ала-Тоо Прокат" });
  await dialog.getByLabel("Категория *").selectOption({ label: "Палатки" });
  await dialog.getByLabel("Название *").fill("Палатка двухместная");
  await dialog.getByLabel("Название на английском").fill("Two-person tent");
  await dialog.getByTestId("shop-photo-input").setInputFiles({
    name: "tent.jpg",
    mimeType: "image/jpeg",
    buffer: PHOTO,
  });
  // The photo goes to the staff member's own folder of shop-media.
  await expect(dialog.locator(`img[src*='/shop-media/${ADMIN.id}/']`)).toBeVisible();
  // Rent only: the sale price leaves the form and its error with it.
  await offer.getByRole("radio", { name: "Прокат", exact: true }).click();
  await expect(dialog.getByLabel("Цена продажи, сом")).toHaveCount(0);
  await expect(dialog.getByText("Укажите цену продажи")).toHaveCount(0);
  await dialog.getByLabel("Цена за день, сом").fill("800");
  await dialog.getByLabel("Слова для «Что взять»").fill("палатка, tent");
  await dialog.getByRole("button", { name: "Рюкзак" }).click();
  await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(page.getByText("Добавлено")).toBeVisible();
  const itemRow = page.getByTestId("admin-shop-item").filter({ hasText: "Палатка двухместная" });
  await expect(itemRow).toContainText(/800 сом\/день/);
  expect(sql(`select count(*) from storage.objects where bucket_id = 'shop-media'`)).toBe("1");
  expect(
    sql(`select slug || ':' || array_to_string(match_words, ',') || ':' || array_to_string(pack_items, ',')
         from public.shop_items where title_ru = 'Палатка двухместная'`),
  ).toBe("two-person-tent:палатка,tent:backpack");

  // Opened again it is rent; switched to sale, the rent price is gone on saving.
  await itemRow.getByRole("button", { name: "Изменить" }).click();
  await expect(
    dialog
      .getByRole("radiogroup", { name: "Как предлагаете" })
      .getByRole("radio", { name: "Прокат", exact: true }),
  ).toBeChecked();
  await dialog.getByRole("radio", { name: "Продажа", exact: true }).click();
  await expect(dialog.getByLabel("Цена за день, сом")).toHaveCount(0);
  await dialog.getByLabel("Цена продажи, сом").fill("5000");
  await dialog.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено")).toBeVisible();
  expect(
    sql(`select (rent_price_day is null and rent_deposit is null and sale_price = 5000)::text
         from public.shop_items where title_ru = 'Палатка двухместная'`),
  ).toBe("true");

  // On the site: the list, the search, the shop's page, the sitemap.
  await open(page, "/shop?q=палатка");
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).locator("img")).toHaveAttribute("src", /\/shop-media\//);
  await open(page, "/shop/sellers/ala-too-prokat");
  await expect(cards(page)).toContainText("Палатка двухместная");
  const sitemap = await (await request.get("/sitemap-shop.xml")).text();
  expect(sitemap).toContain("/shop/ala-too-prokat/two-person-tent</loc>");
  expect(sitemap).toContain("/en/shop/ala-too-prokat/two-person-tent</loc>");
  expect(sitemap).not.toContain("/ky/shop/ala-too-prokat/two-person-tent</loc>");
  expect(sitemap).toContain("/shop/sellers/ala-too-prokat</loc>");
  expect(sitemap).not.toContain("old-tent");
  expect(sitemap).not.toContain("hidden-shop");

  // Hidden: off the list and a 404 for a guest; the admin still opens it.
  await open(page, "/admin/shop?tab=items");
  await itemRow.getByRole("switch").click();
  await expect(page.getByText("«Палатка двухместная» скрыт с сайта")).toBeVisible();
  expect((await request.get("/shop/ala-too-prokat/two-person-tent")).status()).toBe(404);
  await open(page, "/shop?q=палатка");
  await expect(cards(page)).toHaveCount(0);
  await open(page, "/shop/ala-too-prokat/two-person-tent");
  await expect(page.getByText("Вещь скрыта с сайта: страницу видите только вы.")).toBeVisible();

  // Deleted: it waits in «Корзина» with its photo (docs/trash.md); wiped out
  // in time, its file is queued for the bot to remove.
  await open(page, "/admin/shop?tab=items");
  const files = sql(`select count(*) from storage.objects where bucket_id = 'shop-media'`);
  await itemRow.getByRole("button", { name: "Удалить" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("попадёт в «Корзину»");
  await page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }).click();
  await expect(page.getByText("Товар удалён")).toBeVisible();
  expect(sql(`select count(*) from storage.objects where bucket_id = 'shop-media'`)).toBe(files);
  const inTrash = `kind = 'shop_item' and title = 'Палатка двухместная'`;
  expect(sql(`select count(*) from public.trash where ${inTrash}`)).toBe("1");
  sql(`update public.trash set purge_after = now() - interval '1 minute' where ${inTrash}`);
  expect(sql(`select public.trash_daily() ->> 'purged'`)).not.toBe("0");
  expect(sql(`select count(*) from public.trash where ${inTrash}`)).toBe("0");
  expect(sql(`select count(*) from public.storage_purge where bucket = 'shop-media'`)).not.toBe(
    "0",
  );
  sql(`delete from public.storage_purge`);

  // A category.
  await page.getByRole("tab", { name: "Категории" }).click();
  await page.getByRole("button", { name: "Добавить категорию" }).click();
  await dialog.getByLabel("Название *").fill("Велосипеды");
  await dialog.getByLabel("Значок").selectOption({ label: "Велосипед" });
  await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(
    page.getByTestId("admin-shop-category").filter({ hasText: "Велосипеды" }),
  ).toBeVisible();
  expect(sql(`select icon from public.shop_categories where slug = 'velosipedy'`)).toBe("bike");
  // «Разное» stays the last.
  await expect(page.getByTestId("admin-shop-category").last()).toContainText("Разное");
});

test("the traveller takes back a new request", async ({ page }) => {
  await signIn(page, TOURIST.email);
  await open(page, "/shop/tunduk/lamp");
  await expect(page.getByTestId("shop-sale-price")).toContainText(/1\s200 сом/);
  const form = page.getByTestId("shop-request-form");
  // A thing only for sale: no dates.
  await expect(form.locator("#sr-from")).toHaveCount(0);
  await form.locator("#sr-phone").fill("+996 555 777 888");
  await form.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(page.getByTestId("shop-request-sent")).toBeVisible();
  await open(page, "/account/bookings?tab=gear");
  const lamp = page.getByTestId("shop-request").filter({ hasText: "Фонарь налобный" });
  await expect(lamp).toContainText("Покупка");
  await lamp.getByRole("button", { name: "Отменить заявку" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Отменить" }).click();
  await expect(page.getByText("Заявка отменена", { exact: true })).toBeVisible();
  await expect(lamp.getByTestId("shop-request-status")).toHaveText("Отменена");
});

test("the iPhone app sells nothing: no goods on the home page, one's own requests lead to no shop", async ({
  browser,
}) => {
  const context = await browser.newContext(IPHONE_APP);
  const app = await context.newPage();
  await open(app, "/");
  // The goods are read once the page is idle.
  await app.waitForLoadState("networkidle");
  await expect(app.getByTestId("home-gear")).toHaveCount(0);
  await expect(goodsLinks(app).filter({ visible: true })).toHaveCount(0);

  await signIn(app, TOURIST.email);
  await open(app, "/account/bookings?tab=gear");
  const lamp = app.getByTestId("shop-request").filter({ hasText: "Фонарь налобный" });
  // The names stay to be read.
  await expect(lamp.getByText("Фонарь налобный").first()).toBeVisible();
  await expect(goodsLinks(app).filter({ visible: true })).toHaveCount(0);
  await context.close();
});

test("English and Kyrgyz: the texts, the titles in the page's language, robots by translation", async ({
  page,
}) => {
  await open(page, "/en/shop");
  await expect(page.getByRole("heading", { level: 1, name: "Gear" })).toBeVisible();
  await expect(page.getByText("Gear to rent and to buy from shops in Kyrgyzstan")).toBeVisible();
  const bag = cards(page).filter({ hasText: "Sleeping bag −10°" });
  await expect(bag).toContainText("from 300 som/day");
  await expect(page.getByTestId("shop-mode-rent")).toHaveText("Rent");
  await bag.click();
  await expect(page).toHaveURL(/\/en\/shop\/pereval\/sleeping-bag$/);
  await expect(page.getByTestId("shop-rent-price")).toContainText("300 som a day");
  await expect(page.getByTestId("shop-rent-price")).toContainText("Shortest rent: 2 days");
  await expect(page.getByRole("button", { name: "Send a request" })).toBeVisible();
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /^index,follow/);
  await expect(page.locator('link[rel=alternate][hreflang="en"]')).toHaveAttribute(
    "href",
    /\/en\/shop\/pereval\/sleeping-bag$/,
  );

  await open(page, "/ky/shop");
  await expect(page.getByRole("heading", { level: 1, name: "Жабдуулар" })).toBeVisible();
  await expect(cards(page).filter({ hasText: "Спальник −10°" })).toContainText("күнүнө 300 сомдон");
  // No Kyrgyz title: the page shows the Russian one and stays out of search.
  await open(page, "/ky/shop/pereval/sleeping-bag");
  await expect(page.getByTestId("shop-item-title")).toHaveText("Спальник −10°");
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", "noindex,follow");
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
    "href",
    /[^y]\/shop\/pereval\/sleeping-bag$/,
  );
  await expect(page.locator('link[rel=alternate][hreflang="ky"]')).toHaveCount(0);
});

test.describe("a phone 360 px wide", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test("the menu's row, no sideways scroll, the bar with «Оставить заявку»", async ({ page }) => {
    const fits = async () =>
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBeLessThanOrEqual(0);
    await open(page, "/");
    await page.getByRole("button", { name: "Открыть меню" }).click();
    await page.getByTestId("menu-shop").click();
    await expect(page).toHaveURL(/\/shop$/);
    await expect(cards(page)).toHaveCount(3);
    await fits();
    await open(page, "/shop/sellers/pereval");
    await fits();
    await open(page, "/shop/pereval/boots");
    await fits();
    // The form is far below: the bar brings to it.
    const bar = page.locator("[data-shop-bar]");
    await expect(bar).toContainText(/от 400 сом\/день/);
    await bar.getByRole("button", { name: "Оставить заявку" }).click();
    await expect(page.getByTestId("shop-request-form")).toBeInViewport();
    // «Напрокат / Купить» and the sizes of a thing with both prices.
    const form = page.getByTestId("shop-request-form");
    await form.getByRole("button", { name: "Купить" }).click();
    await expect(form.locator("#sr-from")).toHaveCount(0);
    await expect(page.getByTestId("shop-total")).toContainText(/9\s500 сом/);
    await form.getByRole("button", { name: "Оставить заявку" }).click();
    await expect(form.getByText("Выберите размер")).toBeVisible();
    await form.getByRole("radio", { name: "42" }).click();
    await form.getByRole("button", { name: "Оставить заявку" }).click();
    await expect(page.getByRole("dialog")).toContainText("Войдите, чтобы оставить заявку");
    await fits();
  });
});

test("the pages answer search engines: the list's head, a shop's Store, an unknown thing is a 404", async ({
  page,
  request,
}) => {
  await open(page, "/shop");
  await expect(page).toHaveTitle("Снаряжение для туристов напрокат и в продажу — Tourricon");
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /^index,follow/);
  await open(page, "/shop?mode=rent");
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", "noindex,follow");
  await open(page, "/shop/sellers/pereval");
  await expect(page).toHaveTitle("Перевал: снаряжение для туристов | Tourricon");
  expect(await page.locator('script[type="application/ld+json"]').first().textContent()).toContain(
    '"@type":"Store"',
  );
  expect((await request.get("/shop/pereval/no-such-thing")).status()).toBe(404);
  expect((await request.get("/shop/sellers/hidden-shop")).status()).toBe(404);
  expect((await request.get("/shop/pereval/old-tent")).status()).toBe(404);
  expect((await request.get(`${APP_URL}/shop/pereval/boots`)).status()).toBe(200);
});

test("the staff switch rent off: a thing, a shop, the whole site; an admin hides the footer's «Инвесторам»", async ({
  page,
  request,
}) => {
  const html = async (path: string) => (await request.get(path)).text();
  const bootsRow = (column: string) =>
    sql(`select (${column})::text from public.shop_items where id = '${BOOTS}'`);
  await signIn(page, ADMIN.email);

  // One thing: it stays for sale, the rent price is kept aside.
  await open(page, "/admin/shop?tab=items");
  const boots = page.getByTestId("admin-shop-item").filter({ hasText: "Ботинки треккинговые" });
  await boots.getByRole("button", { name: "Выключить прокат" }).click();
  await expect(page.getByText("Прокат выключен: Ботинки треккинговые")).toBeVisible();
  await expect(boots.getByTestId("shop-rent-off")).toContainText("было 400 сом/день");
  expect(bootsRow("rent_price_day is null and rent_price_saved = 400 and is_active")).toBe("true");
  const off = await html("/shop/pereval/boots");
  expect(off).toContain("shop-sale-price");
  expect(off).not.toContain("shop-rent-price");
  await boots.getByRole("button", { name: "Включить прокат" }).click();
  await expect(page.getByText("Прокат включён: Ботинки треккинговые")).toBeVisible();
  expect(bootsRow("rent_price_day = 400 and rent_price_saved is null")).toBe("true");
  expect(await html("/shop/pereval/boots")).toContain("shop-rent-price");

  // A shop: its rent-only thing leaves the site, the other is for sale only.
  await page.getByRole("tab", { name: /Магазины/ }).click();
  const pereval = page.getByTestId("admin-shop-seller").filter({ hasText: "Перевал" });
  await pereval.getByTestId("shop-rent-seller").click();
  await expect(page.getByText("Прокат выключен: Перевал")).toBeVisible();
  expect((await request.get("/shop/pereval/sleeping-bag")).status()).toBe(404);
  expect(await html("/shop/pereval/boots")).not.toContain("shop-rent-price");
  await pereval.getByTestId("shop-rent-seller").click();
  await expect(page.getByText("Прокат включён: Перевал")).toBeVisible();
  expect((await request.get("/shop/pereval/sleeping-bag")).status()).toBe(200);

  // The whole site: no «Напрокат | Купить», every shop reads as a shop.
  await page.getByTestId("shop-rent-site").getByRole("switch").click();
  await expect(page.getByText("Прокат на сайте выключен")).toBeVisible();
  await open(page, "/shop");
  await expect(cards(page).filter({ hasText: "Ботинки треккинговые" })).toContainText("9 500 сом");
  await expect(cards(page).filter({ hasText: "Спальник −10°" })).toHaveCount(0);
  await expect(page.getByTestId("shop-mode-rent")).toHaveCount(0);
  // …already in the page drawn on the server: its title, its subtitle, no
  // «Напрокат» switch (health audit HA-0020).
  const served = await html("/shop");
  expect(served).toContain(
    "<title>Снаряжение для туристов от магазинов Кыргызстана — Tourricon</title>",
  );
  expect(served).toContain("Снаряжение от магазинов Кыргызстана");
  expect(served).not.toContain("shop-mode-rent");
  const shops = page.locator("section", {
    has: page.getByRole("heading", { name: "Магазины и прокаты" }),
  });
  await expect(shops.getByRole("link", { name: /Перевал/ })).toContainText("Магазин · Бишкек");
  // «Стать продавцом» and the home page do not promise rent either (health audit HA-0036).
  const sell = await html("/shop/sell");
  expect(sell).toContain("<title>Стать продавцом на Tourricon — магазин снаряжения</title>");
  expect(sell).toContain("Раздел открыт для магазинов снаряжения в Кыргызстане");
  expect(sell).not.toContain("прокат и продажа");
  expect(sell).not.toContain("магазинов и прокатов");
  expect(await html("/en/shop/sell")).toContain(
    "<title>Become a seller on Tourricon — gear shops</title>",
  );
  await open(page, "/");
  const gear = page.getByTestId("home-gear");
  await expect(gear).toBeAttached({ timeout: 15_000 });
  await expect(gear).toContainText("От магазинов Кыргызстана");
  await expect(gear).not.toContainText("прокат");
  await open(page, "/admin/shop");
  await page.getByTestId("shop-rent-site").getByRole("switch").click();
  await expect(page.getByText("Прокат на сайте включён")).toBeVisible();
  await open(page, "/shop");
  await expect(page.getByTestId("shop-mode-rent")).toBeVisible();
  await expect(cards(page).filter({ hasText: "Спальник −10°" })).toContainText(/от 300 сом\/день/);
  expect(await html("/shop")).toContain("напрокат и в продажу — Tourricon</title>");
  expect(await html("/shop/sell")).toContain("прокат и магазин снаряжения</title>");

  // «Инвесторам» in the footer: an administrator hides it, the page itself stays.
  const investors = page.locator("footer").getByRole("link", { name: "Инвесторам" });
  await expect(investors).toBeVisible();
  await open(page, "/admin/about");
  await page.getByRole("tab", { name: "Инвесторам" }).click();
  await page.getByLabel(/Ссылка «Инвесторам» в подвале сайта/).click();
  await expect(page.getByText("Ссылка «Инвесторам» скрыта")).toBeVisible();
  await open(page, "/");
  await expect(page.locator("footer").getByRole("link", { name: "О нас" })).toBeVisible();
  await expect(investors).toHaveCount(0);
  expect((await request.get("/investors")).status()).toBe(200);
  sql(`update public.site_flags set is_on = true where key = 'investors_link'`);
  await open(page, "/");
  await expect(investors).toBeVisible();
});

test("a thing is edited while its rent is off: the form keeps the price aside, the minimum days stay", async ({
  page,
}) => {
  // «Спальник −10°»: rent only, 300 сом/день, from 2 days (health audit HA-0005).
  const bagRow = (column: string) =>
    sql(`select (${column})::text from public.shop_items where id = '${BAG}'`);
  await signIn(page, ADMIN.email);
  await open(page, "/admin/shop?tab=items");
  const bag = page.getByTestId("admin-shop-item").filter({ hasText: "Спальник" });
  await bag.getByRole("button", { name: "Выключить прокат" }).click();
  await expect(page.getByText("Прокат выключен: Спальник −10°")).toBeVisible();
  expect(bagRow("rent_price_day is null and rent_price_saved = 300 and rent_min_days = 2")).toBe(
    "true",
  );

  // The form opens with the price that is kept aside and says why it is not on the site.
  await bag.getByRole("button", { name: "Изменить" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("rent-off-hint")).toContainText("Прокат сейчас выключен");
  await expect(dialog.locator("#si-rent")).toHaveValue("300");
  await expect(dialog.locator("#si-deposit")).toHaveValue("5000");
  await expect(dialog.locator("#si-min-days")).toHaveValue("2");
  // A thing with rent only is saved: before, «Укажите цену проката за день или цену покупки».
  await dialog.getByLabel("Название *").fill("Спальник −15°");
  await dialog.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("Сохранено")).toBeVisible();
  expect(
    bagRow(
      "title_ru = 'Спальник −15°' and rent_price_day is null and rent_price_saved = 300 and rent_min_days = 2",
    ),
  ).toBe("true");

  // Rent is back with the same price, deposit and minimum days.
  const renamed = page.getByTestId("admin-shop-item").filter({ hasText: "Спальник −15°" });
  await renamed.getByRole("button", { name: "Включить прокат" }).click();
  await expect(page.getByText("Прокат включён: Спальник −15°")).toBeVisible();
  expect(
    bagRow(
      "rent_price_day = 300 and rent_deposit = 5000 and rent_min_days = 2 and rent_price_saved is null and is_active",
    ),
  ).toBe("true");
});

test("a sample shop (slug demo-…): «Пример» on the card and the pages, no request form, out of search", async ({
  page,
  request,
}) => {
  sql(`
    insert into public.shop_sellers (id, slug, name, kind, city, description_ru, is_active, is_sample, sort_order) values
      ('${SAMPLE_SHOP}', 'demo-jailoo', 'Джайлоо', 'rental', 'Нарын', 'Пример магазина. Прокат снаряжения.',
        true, true, 1000);
    insert into public.shop_items (id, seller_id, category_id, slug, title_ru, description_ru, photos,
      rent_price_day, rent_deposit, is_active, sort_order) values
      ('${SAMPLE_ITEM}', '${SAMPLE_SHOP}', ${category("tents")}, 'palatka-2', 'Палатка двухместная',
        'Пример товара. Палатка на двоих.', '{/demo/kyrgyzstan.jpg?tent}', 400, 5000, true, 1000);
  `);
  // The list: the sample thing carries «Пример» and stands after the real ones.
  await open(page, "/shop");
  const card = cards(page).filter({ hasText: "Палатка двухместная" });
  await expect(card.getByTestId("shop-sample")).toHaveText("Пример");
  await expect(
    cards(page).filter({ hasText: "Спальник −10°" }).getByTestId("shop-sample"),
  ).toHaveCount(0);
  await expect(cards(page).last()).toContainText("Палатка двухместная");
  // Search engines get the list without it.
  const listed = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(listed.join("")).toContain("/shop/pereval/sleeping-bag");
  expect(listed.join("")).not.toContain("demo-jailoo");

  // The thing's page: a note, no form and no bar with «Оставить заявку», not for search.
  await card.click();
  await expect(page).toHaveURL(/\/shop\/demo-jailoo\/palatka-2$/);
  await expect(page.getByTestId("shop-item-title")).toHaveText("Палатка двухместная");
  await expect(page.getByTestId("shop-sample-note")).toContainText("Это пример товара");
  await expect(page.getByTestId("shop-sample")).toHaveText("Пример");
  await expect(page.getByRole("heading", { name: "Заявку оставить нельзя" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Оставить заявку" })).toHaveCount(0);
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", "noindex,follow");
  // A real thing keeps its form.
  await open(page, "/shop/pereval/sleeping-bag");
  await expect(page.getByTestId("shop-sample-note")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Оставить заявку" }).first()).toBeVisible();
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /^index,follow/);

  // The shop's page and the sitemap.
  await open(page, "/shop/sellers/demo-jailoo");
  await expect(page.getByTestId("shop-sample-note")).toContainText("Это пример магазина");
  await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", "noindex,follow");
  const sitemap = await (await request.get("/sitemap-shop.xml")).text();
  expect(sitemap).toContain("/shop/sellers/pereval</loc>");
  expect(sitemap).not.toContain("demo-jailoo");

  // English: the mark is translated.
  await open(page, "/en/shop/sellers/demo-jailoo");
  await expect(page.getByTestId("shop-sample-note")).toContainText("This is a sample shop");
  await expect(page.getByTestId("shop-sample").first()).toHaveText("Sample");
});
