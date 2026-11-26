import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { open, PASSWORD, rpcAs, signIn, signOut, sql, SUPABASE_URL } from "./support/helpers";

// «Магазин для туристов», the shop mode (docs/shop.md, «Режим магазина»):
// nobody becomes a shop by themselves — a moderator (not an admin) makes the
// shop for an account by its @nickname; «Мой магазин» — a thing goes through
// moderation, a price changes at once and a title waits, the shop answers a
// traveller's request — and the staff switch a shop off.

const SELLER = {
  id: "e9b00000-0000-0000-0000-000000000001",
  email: "shop-seller@e2e.kg",
  chat: 600_301,
};
const MOD = { id: "e9b00000-0000-0000-0000-000000000002", email: "shop-moderator@e2e.kg" };
const TOURIST = {
  id: "e9b00000-0000-0000-0000-000000000003",
  email: "shop-traveller@e2e.kg",
  chat: 600_303,
};
const ADMIN = { id: "e0000000-0000-0000-0000-000000000001", email: "admin@e2e.kg" };
const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));

function day(plus: number) {
  const d = new Date();
  d.setDate(d.getDate() + plus);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function clean() {
  sql(`
    delete from public.telegram_shop_notifications;
    delete from public.shop_requests;
    delete from public.shop_daily_stats;
    delete from public.shop_stat_hits;
    delete from public.shop_items;
    delete from public.shop_seller_applications;
    delete from public.shop_sellers;
    delete from storage.objects where bucket_id in ('shop-media', 'shop-documents');
    delete from public.admin_audit_log where action like 'shop.%';
    delete from public.telegram_accounts where telegram_id in (${SELLER.chat}, ${TOURIST.chat});
    delete from auth.users where id in ('${SELLER.id}', '${MOD.id}', '${TOURIST.id}');
  `);
}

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
const target = (c: Call | undefined, text: string) => {
  const b = (c?.reply_markup?.inline_keyboard ?? []).flat().find((x) => x.text === text);
  return b?.url ?? b?.web_app?.url;
};

/**
 * The message with this text in a chat. Waited for: the site starts
 * telegram-notify itself after an action, and two messages to one chat go a
 * second apart, so a message may still be on its way.
 */
async function message(chat: number, part: string): Promise<Call> {
  let found: Call | undefined;
  await expect
    .poll(
      async () => {
        found = (await sentTo(chat)).find((c) => c.text?.includes(part));
        return !!found;
      },
      { message: `Telegram: «${part}»`, timeout: 15_000 },
    )
    .toBe(true);
  return found!;
}

/** One run of telegram-notify, as a scheduler calls it. */
async function runNotify() {
  const secret = sql("select cron_secret from public.telegram_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
}

const item = (column: string) =>
  sql(
    `select ${column} from public.shop_items where seller_id = (select id from public.shop_sellers where slug = 'pereval')`,
  );

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  clean();
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
      ('${SELLER.id}', '${SELLER.email}', '${PASSWORD}', '{"name": "Бакыт"}', now()),
      ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Модератор Магазина"}', now()),
      ('${TOURIST.id}', '${TOURIST.email}', '${PASSWORD}', '{"name": "Айжан"}', now());
    update public.profiles set username = 'pereval_kg' where id = '${SELLER.id}';
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${SELLER.id}', ${SELLER.chat}, ${SELLER.chat}, true),
      ('${TOURIST.id}', ${TOURIST.chat}, ${TOURIST.chat}, true)
    on conflict (user_id) do nothing;
  `);
});

test.afterAll(clean);

test.describe("desktop 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("nobody becomes a shop by themselves: «Написать нам», the old address, the closed function", async ({
    page,
  }) => {
    // The section's banner leads to the contacts, and so does the old address of «Стать продавцом».
    await open(page, "/shop");
    const link = page.getByTestId("shop-sell-link");
    await expect(link).toHaveText(/Написать нам/);
    await expect(link).toHaveAttribute("href", "/about#contacts");
    await expect(page.getByText("укажите свой @никнейм на Tourricon")).toBeVisible();
    await open(page, "/shop/sell");
    await expect(page).toHaveURL(/\/about#contacts$/);
    await open(page, "/en/shop/sell");
    await expect(page).toHaveURL(/\/en\/about#contacts$/);

    // A signed-in person: no row in the profile, no cabinet, and the function refuses.
    await signIn(page, SELLER.email);
    await open(page, "/account");
    await expect(page.getByRole("link", { name: "Магазин для туристов" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Стать продавцом" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Мой магазин" })).toHaveCount(0);
    await open(page, "/shop-cabinet");
    const none = page.getByTestId("shop-cabinet-none");
    await expect(none).toContainText("У вас пока нет магазина");
    await expect(none.getByRole("link", { name: "Написать нам" })).toHaveAttribute(
      "href",
      "/about#contacts",
    );
    const refused = await rpcAs(SELLER.email, "submit_shop_seller_application", {
      p_data: { name: "Перевал", kind: "rental", consent: true },
    });
    expect(refused.status).not.toBe(200);
    expect(sql(`select count(*) from public.shop_seller_applications`)).toBe("0");
    expect(sql(`select count(*) from public.shop_sellers`)).toBe("0");
  });

  test("a moderator makes the shop for an account by its @nickname", async ({ page }) => {
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=sellers");
    // «Продавцы: заявки» is gone from the tabs…
    await expect(page.getByRole("tab", { name: /Продавцы: заявки/ })).toHaveCount(0);
    // …unless an application sent before the form was closed waits: then the tab
    // is there, so the badge of «Магазин» leads somewhere (health audit HA-0018).
    sql(`insert into public.shop_seller_applications (user_id, name, kind, city, address, hours, whatsapp, about)
         values ('${SELLER.id}', 'Старая заявка', 'rental', 'Бишкек', 'ул. Киевская, 1', '9–18',
           '996555000301', 'Палатки и спальники напрокат.')`);
    await open(page, "/admin/shop?tab=sellers");
    await expect(page.getByRole("tab", { name: /Продавцы: заявки/ })).toContainText("1");
    sql(`delete from public.shop_seller_applications`);
    await open(page, "/admin/shop?tab=sellers");
    await expect(page.getByRole("tab", { name: /Продавцы: заявки/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Добавить магазин" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill("Перевал");
    await dialog.locator("#ss-city").fill("Бишкек");
    await dialog.locator("#ss-address").fill("ул. Киевская, 77");
    await dialog.locator("#ss-hours").fill("Ежедневно 10:00–19:00");
    await dialog.locator("#ss-whatsapp").fill("0555 000 301");
    // An unknown nickname is said so; the shop is not made.
    await dialog.locator("#ss-account").fill("@nobody_here");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Аккаунт не найден").first()).toBeVisible();
    expect(sql(`select count(*) from public.shop_sellers`)).toBe("0");
    await dialog.locator("#ss-account").fill("@pereval_kg");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Добавлено")).toBeVisible();
    const row = page.getByTestId("admin-shop-seller");
    await expect(row).toContainText("Перевал");
    await expect(row).toContainText("@pereval_kg");
    sql(`update public.shop_sellers set kind = 'rental' where slug = 'pereval'`);
    expect(
      sql(
        `select slug || ':' || whatsapp || ':' || is_active || ':' || rent_allowed from public.shop_sellers where user_id = '${SELLER.id}'`,
      ),
    ).toBe("pereval:996555000301:true:true");
    expect(
      sql(
        `select count(*) from public.admin_audit_log where action = 'shop.seller.create' and admin_id = '${MOD.id}'`,
      ),
    ).toBe("1");
  });

  test("«Мой магазин»: a thing is a draft until Telegram is connected, then waits for a moderator; guests do not see it", async ({
    page,
    request,
  }) => {
    sql(
      `update public.telegram_accounts set bot_can_message = false where user_id = '${SELLER.id}'`,
    );
    await signIn(page, SELLER.email);
    await open(page, "/");
    // The menu has «Мой магазин» now.
    await page.getByRole("button", { name: "Меню пользователя" }).click();
    await page.getByTestId("menu-my-shop").click();
    await expect(page).toHaveURL(/\/shop-cabinet$/);
    await expect(page.getByRole("heading", { level: 1, name: "Перевал" })).toBeVisible();
    await expect(page.getByTestId("shop-cabinet-telegram")).toContainText("Подключите Telegram");
    await expect(
      page.getByText("Товаров пока нет. Добавьте первый: после проверки он появится на сайте."),
    ).toBeVisible();

    await page.getByTestId("shop-cabinet-add").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Новый товар появится на сайте после проверки модератором.");
    // No shop to choose and no address of the page here.
    await expect(dialog.getByLabel("Магазин *")).toHaveCount(0);
    await expect(dialog.getByLabel("Адрес страницы")).toHaveCount(0);
    await dialog.getByLabel("Категория *").selectOption({ label: "Спальники и коврики" });
    await dialog.getByLabel("Название *").fill("Спальник −10°");
    await dialog.getByLabel("Прокат: сом за день").fill("300");
    await dialog.getByLabel("Залог, сом").fill("5000");
    // A thing is not sent without a photo.
    await dialog.getByTestId("shop-item-send").click();
    await expect(dialog.getByText("Добавьте хотя бы одно фото")).toBeVisible();
    await dialog.getByTestId("shop-photo-input").setInputFiles({
      name: "bag.jpg",
      mimeType: "image/jpeg",
      buffer: PHOTO,
    });
    // The photo goes to the shop's own folder.
    await expect(dialog.locator(`img[src*='/shop-media/${SELLER.id}/']`)).toBeVisible();
    // Without Telegram: kept as a draft, and the bot is asked for.
    await dialog.getByTestId("shop-item-send").click();
    await expect(
      page.getByText("Черновик сохранён. Подключите Telegram, чтобы отправить товар на проверку"),
    ).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText("Товар сохранён как черновик");
    expect(item("status || ':' || is_active")).toBe("draft:false");

    // The bot is connected (as after the steps of that window): the thing goes to the staff.
    sql(
      `update public.telegram_accounts set bot_can_message = true where user_id = '${SELLER.id}'`,
    );
    await open(page, "/shop-cabinet");
    await expect(page.getByTestId("shop-cabinet-telegram")).toHaveCount(0);
    const row = page.getByTestId("shop-cabinet-item");
    await expect(row).toContainText("Спальник −10°");
    await expect(row.getByTestId("shop-item-status")).toHaveText("Черновик");
    await row.getByRole("button", { name: "На проверку" }).click();
    await expect(page.getByText("«Спальник −10°» отправлен на проверку")).toBeVisible();
    await expect(row.getByTestId("shop-item-status")).toHaveText("На модерации");
    await expect(row).toContainText("Товар на проверке. Результат пришлём в Telegram.");

    // The shop previews its own thing; a guest gets nothing: no page, no card, no sitemap line.
    const slug = item("slug");
    await open(page, `/shop/pereval/${slug}`);
    await expect(page.getByTestId("shop-item-hidden")).toContainText(
      "Товар на проверке у модератора",
    );
    await signOut(page);
    expect((await request.get(`/shop/pereval/${slug}`)).status()).toBe(404);
    await open(page, "/shop");
    await expect(page.getByTestId("shop-card")).toHaveCount(0);
    expect(await (await request.get("/sitemap-shop.xml")).text()).not.toContain(`/pereval/${slug}`);
  });

  test("a moderator rejects the thing with a reason; the shop fixes it; approved, it is on the site with the @nickname", async ({
    page,
    request,
  }) => {
    const slug = item("slug");
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=moderation");
    const card = page.getByTestId("admin-shop-moderation");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Новый товар");
    await expect(card).toContainText("Спальник −10°");
    await expect(card).toContainText("Перевал · @pereval_kg · Спальники и коврики");
    await expect(card).toContainText(/300 сом\/день/);
    await expect(card.locator("img")).toHaveCount(1);
    const dialog = page.getByRole("dialog");
    await card.getByRole("button", { name: "Отклонить" }).click();
    await dialog.getByLabel("Причина").fill("Добавьте описание");
    await dialog.getByRole("button", { name: "Отклонить" }).click();
    await expect(page.getByText("«Спальник −10°»: отклонено")).toBeVisible();
    await expect(page.getByText("На модерации ничего нет.")).toBeVisible();

    await runNotify();
    const rejected = await message(SELLER.chat, "Товар не прошёл проверку");
    expect(rejected.text).toContain("Причина: Добавьте описание");
    expect(target(rejected, "Мой магазин")).toMatch(/\/shop-cabinet$/);

    // The shop sees the reason, adds the description and sends the thing again.
    await signOut(page);
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet");
    const row = page.getByTestId("shop-cabinet-item");
    await expect(row.getByTestId("shop-item-status")).toHaveText("Отклонён");
    await expect(row).toContainText("Модератор отклонил товар: Добавьте описание");
    await row.getByRole("button", { name: "Изменить" }).click();
    await expect(dialog.getByTestId("shop-item-reason")).toContainText("Добавьте описание");
    await dialog
      .getByLabel("Описание", { exact: true })
      .fill("Тёплый спальник для ночёвок в горах.");
    await dialog.getByTestId("shop-item-send").click();
    await expect(page.getByText("Товар отправлен на проверку")).toBeVisible();
    await expect(row.getByTestId("shop-item-status")).toHaveText("На модерации");

    await signOut(page);
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=moderation");
    await expect(card).toContainText("Тёплый спальник для ночёвок в горах.");
    await card.getByRole("button", { name: "Одобрить" }).click();
    await expect(dialog).toContainText("Опубликовать «Спальник −10°»?");
    await dialog.getByRole("button", { name: "Одобрить" }).click();
    await expect(page.getByText("«Спальник −10°»: одобрено")).toBeVisible();
    expect(item("status || ':' || is_active")).toBe("published:true");

    await runNotify();
    const published = await message(SELLER.chat, "Товар опубликован");
    expect(target(published, "Открыть товар")).toMatch(new RegExp(`/shop/pereval/${slug}$`));

    // A guest: the card with the shop's @nickname, the page, the shop, the sitemap.
    await signOut(page);
    await open(page, "/shop");
    const cards = page.getByTestId("shop-card");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Перевал · @pereval_kg");
    await expect(cards).toContainText("· Бишкек");
    await cards.click();
    await expect(page.getByTestId("shop-item-title")).toHaveText("Спальник −10°");
    await expect(
      page.getByTestId("shop-seller").getByTestId("shop-seller-nickname"),
    ).toHaveAttribute("href", "/u/pereval_kg");
    await open(page, "/shop/sellers/pereval");
    await expect(page.getByTestId("shop-seller-nickname")).toHaveText("@pereval_kg");
    const sitemap = await (await request.get("/sitemap-shop.xml")).text();
    expect(sitemap).toContain(`/shop/pereval/${slug}</loc>`);
    expect(sitemap).not.toContain("/shop/sell</loc>");
  });

  test("a new price is on the site at once; a new title waits: «было / стало», rejected, fixed, accepted", async ({
    page,
  }) => {
    const slug = item("slug");
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet");
    const row = page.getByTestId("shop-cabinet-item");
    const dialog = page.getByRole("dialog");
    await row.getByRole("button", { name: "Изменить" }).click();
    await expect(dialog).toContainText(
      "Цена, залог, срок, размеры и наличие меняются сразу. Название, описание, фото, категория и слова — после проверки модератором.",
    );
    await dialog.getByLabel("Прокат: сом за день").fill("350");
    await dialog.getByLabel("Название *").fill("Самый лучший спальник −10°");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(
      page.getByText("Сохранено. Правки названия, описания и фото появятся после проверки"),
    ).toBeVisible();
    await expect(row.getByTestId("shop-item-status")).toHaveText("Правки на модерации");
    await expect(row).toContainText("Правки ждут проверки. На сайте пока прежняя версия.");

    // The site: the new price, the title as it was.
    await open(page, `/shop/pereval/${slug}`);
    await expect(page.getByTestId("shop-item-title")).toHaveText("Спальник −10°");
    await expect(page.getByTestId("shop-rent-price")).toContainText(/350 сом в день/);

    // The moderator sees only what changed and rejects it.
    await signOut(page);
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=moderation");
    const card = page.getByTestId("admin-shop-moderation");
    await expect(card).toContainText("Правки");
    const diff = card.getByTestId("shop-edit-diff");
    await expect(diff).toHaveCount(1);
    await expect(diff).toContainText("Было");
    await expect(diff).toContainText("Спальник −10°");
    await expect(diff).toContainText("Стало");
    await expect(diff).toContainText("Самый лучший спальник −10°");
    await card.getByRole("button", { name: "Отклонить" }).click();
    await expect(dialog).toContainText("На сайте останется прежняя версия.");
    await dialog.getByLabel("Причина").fill("Без «самый лучший»");
    await dialog.getByRole("button", { name: "Отклонить" }).click();
    await expect(page.getByText("«Спальник −10°»: отклонено")).toBeVisible();

    // The shop goes on from its own changes and fixes them.
    await signOut(page);
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet");
    await expect(row.getByTestId("shop-item-status")).toHaveText("Правки отклонены");
    await expect(row).toContainText("Модератор отклонил правки: Без «самый лучший»");
    await row.getByRole("button", { name: "Изменить" }).click();
    await expect(dialog.getByLabel("Название *")).toHaveValue("Самый лучший спальник −10°");
    await dialog.getByLabel("Название *").fill("Спальник зимний −10°");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(row.getByTestId("shop-item-status")).toHaveText("Правки на модерации");

    await signOut(page);
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=moderation");
    await card.getByRole("button", { name: "Одобрить" }).click();
    await expect(dialog).toContainText("Принять правки «Спальник −10°»?");
    await dialog.getByRole("button", { name: "Одобрить" }).click();
    await expect(page.getByText("На модерации ничего нет.")).toBeVisible();

    await runNotify();
    expect((await message(SELLER.chat, "Правки отклонены")).text).toContain("Без «самый лучший»");
    await message(SELLER.chat, "Правки приняты");

    // The site shows the new title at the same address.
    await signOut(page);
    await open(page, `/shop/pereval/${slug}`);
    await expect(page.getByTestId("shop-item-title")).toHaveText("Спальник зимний −10°");
    expect(
      sql(
        `select count(*) from public.admin_audit_log where admin_id = '${MOD.id}' and action in ('shop.item.reject', 'shop.item.approve', 'shop.item.edit_reject', 'shop.item.edit_approve')`,
      ),
    ).toBe("4");
  });

  test("the shop answers a traveller's request itself: a reason to reject, «Подтвердить», «Выдано»; the numbers", async ({
    page,
  }) => {
    const sent = await rpcAs(TOURIST.email, "submit_shop_request", {
      p_item: item("id"),
      p_mode: "rent",
      p_date_from: day(5),
      p_date_to: day(7),
      p_quantity: 1,
      p_size: null,
      p_name: "Айжан",
      p_phone: "+996 555 777 888",
      p_comment: "Заберу утром",
      p_tour_slug: null,
      p_lang: "ru",
    });
    expect(sent.status).toBe(200);

    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet?tab=requests");
    const request = page.getByTestId("admin-shop-request");
    await expect(request).toHaveCount(1);
    await expect(request).toContainText("Спальник зимний −10°");
    await expect(request).toContainText("Айжан");
    await expect(request).toContainText("+996 555 777 888");
    await expect(request).toContainText("Заберу утром");
    const dialog = page.getByRole("dialog");
    // A shop rejects only with a reason.
    await request.getByRole("button", { name: "Отклонить" }).click();
    await dialog.getByRole("button", { name: "Отклонить" }).click();
    await expect(dialog.getByText("Напишите причину отказа — турист увидит её")).toBeVisible();
    await dialog.getByRole("button", { name: "Отмена" }).click();

    await request.getByRole("button", { name: "Подтвердить" }).click();
    await dialog.getByLabel("Сообщение туристу (необязательно)").fill("Заберите до 18:00");
    await dialog.getByRole("button", { name: "Подтвердить" }).click();
    await expect(page.getByText("Заявка подтверждена")).toBeVisible();
    await page.getByRole("button", { name: "Подтверждены" }).click();
    await request.getByRole("button", { name: "Выдано" }).click();
    await dialog.getByRole("button", { name: "Выдано" }).click();
    await expect(page.getByText("Отмечено: выдано")).toBeVisible();
    expect(sql(`select status || ':' || (status_at is not null) from public.shop_requests`)).toBe(
      "done:true",
    );
    // The shop's own answers are not the staff's journal.
    expect(
      sql(`select count(*) from public.admin_audit_log where action like 'shop.request.%'`),
    ).toBe("0");

    await page.getByRole("tab", { name: "Статистика" }).click();
    const stats = page.getByTestId("shop-cabinet-stats");
    await expect(stats.getByRole("row").nth(1)).toContainText("Спальник зимний −10°");
    await expect(stats.getByRole("row").nth(1).getByRole("cell").nth(2)).toHaveText("1");

    await runNotify();
    await message(TOURIST.chat, "Заявка на снаряжение подтверждена");
    await message(TOURIST.chat, "Вещь выдана");

    // The traveller sees «Выдано».
    await signOut(page);
    await signIn(page, TOURIST.email);
    await open(page, "/account/bookings?tab=gear");
    await expect(page.getByTestId("shop-request").getByTestId("shop-request-status")).toHaveText(
      "Выдано",
    );
  });

  test("the profile: hours and a logo change at once; the staff switch the shop off — the cabinet is for reading", async ({
    page,
    request,
  }) => {
    const slug = item("slug");
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet?tab=profile");
    // The name and the page's address are the staff's to change.
    await expect(page.getByLabel("Название", { exact: true })).toBeDisabled();
    await expect(page.getByLabel("Адрес страницы")).toHaveValue("/shop/sellers/pereval");
    await page.getByLabel("Часы работы").fill("Пн–Сб 9:00–20:00");
    await page.getByLabel("Описание", { exact: true }).fill("Прокат снаряжения для походов.");
    await page.getByTestId("shop-cabinet-logo-input").setInputFiles({
      name: "logo.jpg",
      mimeType: "image/jpeg",
      buffer: PHOTO,
    });
    await expect(page.locator(`form img[src*='/shop-media/${SELLER.id}/']`)).toBeVisible();
    await page.getByRole("button", { name: "Сохранить" }).click();
    await expect(page.getByText("Профиль сохранён")).toBeVisible();
    await open(page, "/shop/sellers/pereval");
    await expect(page.getByText("Пн–Сб 9:00–20:00")).toBeVisible();
    await expect(page.getByText("Прокат снаряжения для походов.")).toBeVisible();
    await expect(page.locator(`img[src*='/shop-media/${SELLER.id}/']`).first()).toBeVisible();

    // An administrator hides the shop in the panel.
    await signOut(page);
    await signIn(page, ADMIN.email);
    await open(page, "/admin/shop?tab=sellers");
    await page
      .getByTestId("admin-shop-seller")
      .getByRole("switch", { name: /Показывать на сайте/ })
      .click();
    await expect(page.getByText("«Перевал» скрыт с сайта")).toBeVisible();
    expect((await request.get(`/shop/pereval/${slug}`)).status()).toBe(404);

    await signOut(page);
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet");
    await expect(page.getByTestId("shop-cabinet-inactive")).toContainText("Магазин выключен");
    await expect(page.getByTestId("shop-cabinet-add")).toBeDisabled();
    const row = page.getByTestId("shop-cabinet-item");
    await expect(row).toContainText("Спальник зимний −10°");
    await expect(row.getByRole("button", { name: "Изменить" })).toBeDisabled();
    await expect(row.getByRole("switch")).toBeDisabled();
    // The database refuses too, whatever the page shows.
    const refused = await rpcAs(SELLER.email, "seller_set_shop_item_active", {
      p_id: item("id"),
      p_active: false,
    });
    expect(JSON.stringify(refused.body)).toContain("shop_seller_inactive");

    sql(`update public.shop_sellers set is_active = true where slug = 'pereval'`);
  });

  test("English and Kyrgyz: «Write to us», the shop's @nickname on a card", async ({ page }) => {
    await open(page, "/en/shop");
    await expect(
      page.getByRole("heading", { level: 1, name: "Shop for travellers" }),
    ).toBeVisible();
    await expect(page.getByTestId("shop-sell-link")).toHaveText(/Write to us/);
    await expect(page.getByTestId("shop-sell-link")).toHaveAttribute("href", "/en/about#contacts");
    await expect(page.getByTestId("shop-card")).toContainText("@pereval_kg");
    await open(page, "/ky/shop");
    await expect(
      page.getByRole("heading", { level: 1, name: "Туристтер үчүн дүкөн" }),
    ).toBeVisible();
    await expect(page.getByTestId("shop-sell-link")).toHaveAttribute("href", "/ky/about#contacts");
  });
});

test.describe("phone 390", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("«Мой магазин» from the profile; the cabinet has no sideways scroll; a traveller has no shop row", async ({
    page,
  }) => {
    const noScroll = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
    await signIn(page, SELLER.email);
    await open(page, "/account");
    await page.getByRole("link", { name: "Мой магазин" }).click();
    await expect(page).toHaveURL(/\/shop-cabinet$/);
    await expect(page.getByTestId("shop-cabinet-item")).toContainText("Спальник зимний −10°");
    expect(await noScroll()).toBe(true);
    await page.getByRole("tab", { name: "Профиль" }).click();
    await expect(page.getByRole("heading", { name: "Профиль магазина" })).toBeVisible();
    expect(await noScroll()).toBe(true);
    await page.getByRole("tab", { name: "Статистика" }).click();
    expect(await noScroll()).toBe(true);

    // A traveller has no shop and no way to become one from the profile.
    await signOut(page);
    await signIn(page, TOURIST.email);
    await open(page, "/account");
    await expect(page.getByRole("link", { name: "Магазин для туристов" }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Мой магазин" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Стать продавцом" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Заявка продавца" })).toHaveCount(0);
  });
});
