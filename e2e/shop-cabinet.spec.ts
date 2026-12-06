import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import {
  open,
  PASSWORD,
  rpcAs,
  signIn,
  signOut,
  sql,
  runNotify,
  SUPABASE_URL,
} from "./support/helpers";

// «Снаряжение», the shop mode (docs/shop.md, «Как магазин появляется»):
// «Стать продавцом» with a document only the staff open, the team learns of it
// in Telegram, a moderator (not an admin) rejects it and approves the next
// one; the staff can still make a shop for an account by its @nickname;
// «Мой магазин» — a thing goes through moderation, a price changes at once and
// a title waits, the shop answers a traveller's request — and the staff switch
// a shop off.

const SELLER = {
  id: "e9b00000-0000-0000-0000-000000000001",
  email: "shop-seller@e2e.kg",
  chat: 600_301,
};
const MOD = {
  id: "e9b00000-0000-0000-0000-000000000002",
  email: "shop-moderator@e2e.kg",
  chat: 600_302,
};
/** A shop the staff make without a form. */
const OTHER = { id: "e9b00000-0000-0000-0000-000000000004", email: "shop-other@e2e.kg" };
const TOURIST = {
  id: "e9b00000-0000-0000-0000-000000000003",
  email: "shop-traveller@e2e.kg",
  chat: 600_303,
};
const ADMIN = { id: "e0000000-0000-0000-0000-000000000001", email: "admin@e2e.kg" };
const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const PDF = Buffer.from("%PDF-1.4\n% seller document\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n");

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
    delete from public.telegram_accounts where telegram_id in (${SELLER.chat}, ${MOD.chat}, ${TOURIST.chat});
    delete from auth.users where id in ('${SELLER.id}', '${MOD.id}', '${TOURIST.id}', '${OTHER.id}');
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

/** Asks Storage for a signed link to a document with the page's session (none for a guest): the answer's status. */
const signDocument = (page: Page, path: string) =>
  page.evaluate(
    async ({ base, path }) => {
      const key = Object.keys(localStorage).find(
        (k) => k.startsWith("sb-") && k.endsWith("-auth-token"),
      );
      const token = key
        ? (JSON.parse(localStorage.getItem(key)!) as { access_token: string }).access_token
        : "";
      const res = await fetch(`${base}/storage/v1/object/sign/shop-documents/${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          apikey: "e2e",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ expiresIn: 60 }),
      });
      return res.status;
    },
    { base: SUPABASE_URL, path },
  );

const documents = () =>
  sql(
    `select coalesce(string_agg(name, ','), '') from storage.objects where bucket_id = 'shop-documents'`,
  );

/** A document: a photo (the browser shows it in a tab) or a PDF. */
const SCAN = { name: "Патент.jpg", mimeType: "image/jpeg", buffer: PHOTO };
const PATENT = { name: "Патент.pdf", mimeType: "application/pdf", buffer: PDF };

/** Fills «Стать продавцом» and attaches the document. */
async function fillApplication(page: Page, file: typeof SCAN = PATENT) {
  const form = page.locator("#seller-form");
  await form.getByLabel("Название магазина или проката").fill("Перевал");
  await form.getByText("Прокат", { exact: true }).click();
  await form.getByLabel("Город").fill("Бишкек");
  await form.getByLabel("Адрес").fill("ул. Киевская, 77");
  await form.getByLabel("Часы работы").fill("Ежедневно 10:00–19:00");
  await form.getByLabel("WhatsApp").fill("0555 000 301");
  await form
    .getByLabel("Что продаёте или сдаёте")
    .fill("Палатки, спальники и рюкзаки напрокат для походов.");
  await form.getByTestId("seller-document-input").setInputFiles(file);
  await expect(form.getByTestId("seller-document")).toContainText(file.name);
  await expect(form.getByTestId("seller-document")).not.toContainText("Загружаем");
  await form.getByRole("checkbox").check();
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
      ('${TOURIST.id}', '${TOURIST.email}', '${PASSWORD}', '{"name": "Айжан"}', now()),
      ('${OTHER.id}', '${OTHER.email}', '${PASSWORD}', '{"name": "Нурлан"}', now());
    update public.profiles set username = 'pereval_kg' where id = '${SELLER.id}';
    update public.profiles set username = 'gornyi_kg' where id = '${OTHER.id}';
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${SELLER.id}', ${SELLER.chat}, ${SELLER.chat}, true),
      ('${MOD.id}', ${MOD.chat}, ${MOD.chat}, true),
      ('${TOURIST.id}', ${TOURIST.chat}, ${TOURIST.chat}, true)
    on conflict (user_id) do nothing;
  `);
});

test.afterAll(clean);

test.describe("desktop 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("«Стать продавцом»: a guest is asked to sign in; the form with a document; nobody else opens the document; the team learns of it", async ({
    page,
  }) => {
    // The section's banner leads here.
    await open(page, "/shop");
    await page.getByTestId("shop-sell-link").click();
    await expect(page).toHaveURL(/\/shop\/sell$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Станьте продавцом на Tourricon" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Как это работает" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Войдите, чтобы подать заявку" })).toBeVisible();
    await expect(page.locator("#seller-form form")).toHaveCount(0);
    await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /^index,follow/);

    // No shop yet: the cabinet leads to the form (the phone's profile too: the last test).
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet");
    const none = page.getByTestId("shop-cabinet-none");
    await expect(none).toContainText("У вас пока нет магазина");
    await none.getByRole("link", { name: "Подать заявку" }).click();
    await expect(page).toHaveURL(/\/shop\/sell$/);

    const form = page.locator("#seller-form");
    // Nothing filled in: each field says so, nothing is sent.
    await form.getByRole("button", { name: "Отправить заявку" }).click();
    await expect(form.getByText("Заполните поле").first()).toBeVisible();
    await expect(form.getByText("Приложите фото документа")).toBeVisible();
    await expect(form.getByText("Нужно согласие на обработку данных")).toBeVisible();
    // A Word file is not a document.
    await form.getByTestId("seller-document-input").setInputFiles({
      name: "patent.docx",
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: PDF,
    });
    await expect(form.getByText("Подойдёт JPG, PNG или PDF.")).toBeVisible();
    expect(documents()).toBe("");

    await fillApplication(page, SCAN);
    await form.getByRole("button", { name: "Отправить заявку" }).click();
    const pending = page.getByTestId("seller-pending");
    await expect(pending).toContainText("Заявка на рассмотрении");
    await expect(pending).toContainText("«Перевал»");
    expect(
      sql(
        `select status || ':' || whatsapp || ':' || lang from public.shop_seller_applications where user_id = '${SELLER.id}'`,
      ),
    ).toBe("new:996555000301:ru");
    // The document is in the applicant's own folder of the private bucket.
    const path = documents();
    expect(path).toMatch(new RegExp(`^${SELLER.id}/[0-9a-f-]{36}\\.jpg$`));
    // Storage gives a link to the applicant, and to nobody else.
    expect(await signDocument(page, path)).toBe(200);
    await signOut(page);
    await open(page, "/");
    expect(await signDocument(page, path)).toBe(400);
    await signIn(page, TOURIST.email);
    expect(await signDocument(page, path)).toBe(400);

    // The team learns of it in Telegram: the moderator, in Russian, with a button to the applications.
    await runNotify();
    const news = await message(MOD.chat, "Новая заявка «Стать продавцом»");
    expect(news.text).toContain("«Перевал» · прокат · Бишкек");
    expect(news.text).toContain("Аккаунт: @pereval_kg");
    expect(target(news, "Открыть заявки")).toMatch(/\/admin\/shop\?tab=applications$/);
    expect(await sentTo(SELLER.chat)).toHaveLength(0);
  });

  test("a moderator rejects the application with a reason (the document is deleted), then approves a new one", async ({
    page,
  }) => {
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=applications");
    const nav = page.getByRole("navigation", { name: "Разделы админ-панели" }).first();
    // One thing waits in the section: the application.
    await expect(nav.getByRole("link", { name: /Снаряжение/ })).toContainText("1");
    await expect(page.getByRole("tab", { name: /Продавцы: заявки/ })).toContainText("1");
    const card = page.getByTestId("admin-shop-application");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("Перевал");
    await expect(card).toContainText("Прокат · Бишкек");
    await expect(card).toContainText("@pereval_kg");
    await expect(card).toContainText("ул. Киевская, 77");
    await expect(card).toContainText("Палатки, спальники и рюкзаки напрокат для походов.");

    // The document opens by a signed link in a new tab.
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      card.getByTestId("shop-application-document").click(),
    ]);
    await popup.waitForURL(/\/storage\/v1\/object\/sign\/shop-documents\/.+\.jpg\?token=/);
    await popup.close();

    // A rejection needs a reason; the file goes with it.
    await card.getByRole("button", { name: "Отклонить" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Отклонить" }).click();
    await expect(dialog.getByText("Укажите причину")).toBeVisible();
    await dialog.getByLabel("Причина").fill("Документ не читается");
    await dialog.getByRole("button", { name: "Отклонить" }).click();
    await expect(page.getByText("«Перевал»: заявка отклонена")).toBeVisible();
    await expect(page.getByText("Новых заявок от продавцов нет.")).toBeVisible();
    // With nothing waiting, the tab stays.
    await expect(page.getByRole("tab", { name: /Продавцы: заявки/ })).toBeVisible();
    await expect.poll(documents).toBe("");
    await page.getByRole("button", { name: "Отклонённые" }).click();
    await expect(card).toContainText("Документ удалён");
    await expect(card).toContainText("Причина: Документ не читается");
    await expect(card).toContainText("Рассмотрел(а): Модератор Магазина");

    await runNotify();
    const rejected = await message(SELLER.chat, "не приняли");
    expect(rejected.text).toContain("Причина: Документ не читается");
    expect(rejected.text).toContain("Исправьте и отправьте заявку ещё раз.");
    expect(target(rejected, "Открыть заявку")).toMatch(/\/shop\/sell$/);

    // The applicant sees the reason and sends the application again.
    await signOut(page);
    await signIn(page, SELLER.email);
    await open(page, "/shop/sell");
    await expect(page.getByTestId("seller-rejected")).toContainText(
      "Причина: Документ не читается",
    );
    await fillApplication(page);
    await page.locator("#seller-form").getByRole("button", { name: "Отправить заявку" }).click();
    await expect(page.getByTestId("seller-pending")).toBeVisible();

    await signOut(page);
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=applications");
    await card.getByRole("button", { name: "Одобрить" }).click();
    await expect(dialog).toContainText("Одобрить заявку «Перевал»?");
    await dialog.getByRole("button", { name: "Одобрить" }).click();
    await expect(page.getByText("«Перевал»: заявка одобрена, магазин создан")).toBeVisible();
    expect(
      sql(
        `select slug || ':' || kind || ':' || whatsapp || ':' || is_active || ':' || rent_allowed from public.shop_sellers where user_id = '${SELLER.id}'`,
      ),
    ).toBe("pereval:rental:996555000301:true:true");
    // The document of an approved application stays.
    expect(documents()).toMatch(/\.pdf$/);
    // The shop is in the staff's list, with its account.
    await page.getByRole("tab", { name: /Магазины/ }).click();
    await expect(page.getByTestId("admin-shop-seller")).toContainText("@pereval_kg");
    expect(
      sql(
        `select count(*) from public.admin_audit_log where action like 'shop.application.%' and admin_id = '${MOD.id}'`,
      ),
    ).toBe("2");

    await runNotify();
    const approved = await message(SELLER.chat, "Заявка одобрена");
    expect(approved.text).toContain("«Перевал» теперь на Tourricon");
    expect(target(approved, "Мой магазин")).toMatch(/\/shop-cabinet$/);
    // A shop sends no form any more.
    const again = await rpcAs(SELLER.email, "submit_shop_seller_application", {
      p_data: { name: "Ещё один", kind: "rental", consent: true },
    });
    expect(again.status).not.toBe(200);
  });

  test("the team can still make a shop for an account by its @nickname, without a form", async ({
    page,
  }) => {
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=sellers");
    await page.getByRole("button", { name: "Добавить магазин" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Название").fill("Горный");
    await dialog.locator("#ss-city").fill("Каракол");
    await dialog.locator("#ss-address").fill("ул. Торекулова, 5");
    await dialog.locator("#ss-hours").fill("Ежедневно 9:00–18:00");
    await dialog.locator("#ss-whatsapp").fill("0555 000 304");
    // An unknown nickname is said so; the shop is not made.
    await dialog.locator("#ss-account").fill("@nobody_here");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Аккаунт не найден").first()).toBeVisible();
    expect(sql(`select count(*) from public.shop_sellers where name = 'Горный'`)).toBe("0");
    await dialog.locator("#ss-account").fill("@gornyi_kg");
    await dialog.getByRole("button", { name: "Добавить", exact: true }).click();
    await expect(page.getByText("Добавлено")).toBeVisible();
    await expect(page.getByTestId("admin-shop-seller").filter({ hasText: "Горный" })).toContainText(
      "@gornyi_kg",
    );
    expect(
      sql(`select count(*) from public.shop_sellers where user_id = '${OTHER.id}' and is_active`),
    ).toBe("1");
    expect(
      sql(
        `select count(*) from public.admin_audit_log where action = 'shop.seller.create' and admin_id = '${MOD.id}'`,
      ),
    ).toBe("1");
    // The rest of the spec has one shop.
    sql(`delete from public.shop_sellers where user_id = '${OTHER.id}'`);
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
    // «Перевал» is a rental: a new thing starts as rent, without a sale price.
    await expect(
      dialog
        .getByRole("radiogroup", { name: "Как предлагаете" })
        .getByRole("radio", { name: "Прокат", exact: true }),
    ).toBeChecked();
    await expect(dialog.getByLabel("Цена продажи, сом")).toHaveCount(0);
    await dialog.getByLabel("Цена за день, сом").fill("300");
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
    expect(sitemap).toContain("/shop/sell</loc>");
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
    await dialog.getByLabel("Цена за день, сом").fill("350");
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

  test("English and Kyrgyz: «Become a seller», the shop's @nickname on a card", async ({
    page,
  }) => {
    await open(page, "/en/shop/sell");
    await expect(
      page.getByRole("heading", { level: 1, name: "Become a seller on Tourricon" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in to apply" })).toBeVisible();
    await expect(page).toHaveTitle(/Become a seller on Tourricon/);
    await open(page, "/ky/shop/sell");
    await expect(
      page.getByRole("heading", { level: 1, name: "Tourricon'до сатуучу болуңуз" }),
    ).toBeVisible();
    await open(page, "/en/shop");
    await expect(page.getByRole("heading", { level: 1, name: "Gear" })).toBeVisible();
    await expect(page.getByTestId("shop-sell-link")).toHaveText(/Become a seller/);
    await expect(page.getByTestId("shop-sell-link")).toHaveAttribute("href", "/en/shop/sell");
    await expect(page.getByTestId("shop-card")).toContainText("@pereval_kg");
    await open(page, "/ky/shop");
    await expect(page.getByRole("heading", { level: 1, name: "Жабдуулар" })).toBeVisible();
    await expect(page.getByTestId("shop-sell-link")).toHaveAttribute("href", "/ky/shop/sell");
  });

  test("the section hidden: «Стать продавцом» is closed to visitors", async ({ page }) => {
    sql(`update public.site_flags set is_on = false where key = 'shop'`);
    try {
      await signIn(page, TOURIST.email);
      await open(page, "/shop/sell");
      await expect(page.getByTestId("shop-closed")).toBeVisible();
      await expect(page.locator("#seller-form")).toHaveCount(0);
      await expect(page.locator("meta[name=robots]")).toHaveAttribute("content", /^noindex/);
      // The database refuses the form too (shop_closed): cc_shop_applications_open_test.sql.
    } finally {
      sql(`update public.site_flags set is_on = true where key = 'shop'`);
    }
  });
});

test.describe("phone 390", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("«Мой магазин» from the profile; the cabinet and «Стать продавцом» have no sideways scroll", async ({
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

    await signOut(page);
    await signIn(page, TOURIST.email);
    await open(page, "/shop/sell");
    await expect(page.locator("#seller-form form")).toBeVisible();
    expect(await noScroll()).toBe(true);
    // A traveller has no shop and is not offered one in the profile: that is
    // business (the organizer's side) and /shop («Есть прокат или магазин?»).
    await open(page, "/account");
    const hub = page.getByTestId("profile-hub");
    await expect(hub.getByRole("link", { name: "Снаряжение" })).toBeVisible();
    await expect(hub.getByRole("link", { name: "Стать продавцом" })).toHaveCount(0);
    await expect(hub.getByRole("link", { name: "Мой магазин" })).toHaveCount(0);
    // An application that waits has its own row instead.
    sql(`insert into public.shop_seller_applications (user_id, name, kind, city, address, hours, whatsapp, about)
      values ('${TOURIST.id}', 'Проба', 'shop', 'Ош', 'ул. Ленина, 1', '9–18', '996555000303', 'Продаём снаряжение туристам.')`);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("link", { name: "Заявка продавца" })).toHaveAttribute(
      "href",
      "/shop/sell",
    );
    await expect(page.getByRole("link", { name: "Стать продавцом" })).toHaveCount(0);
  });
});
