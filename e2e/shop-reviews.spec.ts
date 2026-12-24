import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import { open, PASSWORD, rpcAs, signIn, signOut, sql, runNotify } from "./support/helpers";

// «Магазин для туристов», the rating of a shop (docs/shop.md, «Рейтинг и отзывы»):
// a traveller rates the shop after «Выдано» and may change the review, the
// shop answers once, a review is reported, a moderator dismisses the report
// or hides the review — and the rating on cards and pages follows.

const SELLER = {
  id: "e9e00000-0000-0000-0000-000000000001",
  email: "rating-seller@e2e.kg",
  chat: 600_401,
};
const MOD = { id: "e9e00000-0000-0000-0000-000000000002", email: "rating-moderator@e2e.kg" };
const AIZHAN = { id: "e9e00000-0000-0000-0000-000000000003", email: "rating-aizhan@e2e.kg" };
const ERMEK = { id: "e9e00000-0000-0000-0000-000000000004", email: "rating-ermek@e2e.kg" };
const SHOP = "e9e00000-0000-0000-0000-0000000000a1";
const BAG = "e9e00000-0000-0000-0000-0000000000b1";
const REQUEST_A = "e9e00000-0000-0000-0000-0000000000c1";
const REQUEST_E = "e9e00000-0000-0000-0000-0000000000c2";

function clean() {
  sql(`
    delete from public.telegram_shop_notifications;
    delete from public.shop_requests;
    delete from public.shop_daily_stats;
    delete from public.shop_stat_hits;
    delete from public.shop_items;
    delete from public.shop_seller_applications;
    delete from public.shop_sellers;
    delete from public.admin_audit_log where action like 'shop.%';
    delete from public.telegram_accounts where telegram_id = ${SELLER.chat};
    delete from auth.users where id in ('${SELLER.id}', '${MOD.id}', '${AIZHAN.id}', '${ERMEK.id}');
  `);
}

type Call = { method: string; chat_id?: number; text?: string };
/** The message with this text in a chat; waited for (two messages to one chat go a second apart). */
async function message(chat: number, part: string): Promise<Call> {
  let found: Call | undefined;
  await expect
    .poll(
      async () => {
        const state = (await mock("/__mock/state")) as unknown as { telegram: Call[] };
        found = state.telegram.find(
          (c) => c.method === "sendMessage" && c.chat_id === chat && c.text?.includes(part),
        );
        return !!found;
      },
      { message: `Telegram: «${part}»`, timeout: 15_000 },
    )
    .toBe(true);
  return found!;
}

const rating = () => sql(`select rating_avg || ' / ' || rating_count from public.shop_sellers`);
const reviews = (page: Page) => page.getByTestId("shop-review");

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  clean();
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
      ('${SELLER.id}', '${SELLER.email}', '${PASSWORD}', '{"name": "Бакыт"}', now()),
      ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Модератор Отзывов"}', now()),
      ('${AIZHAN.id}', '${AIZHAN.email}', '${PASSWORD}', '{"name": "Айжан Тестова"}', now()),
      ('${ERMEK.id}', '${ERMEK.email}', '${PASSWORD}', '{"name": "Эрмек"}', now());
    update public.profiles set username = 'pereval_kg' where id = '${SELLER.id}';
    update public.profiles set is_moderator = true where id = '${MOD.id}';
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${SELLER.id}', ${SELLER.chat}, ${SELLER.chat}, true)
    on conflict (user_id) do nothing;

    insert into public.shop_sellers (id, slug, name, kind, city, address, whatsapp, hours, description_ru,
      description_en, user_id, is_active, sort_order)
    values ('${SHOP}', 'pereval', 'Перевал', 'rental', 'Бишкек', 'ул. Киевская, 77', '996555000401',
      'Ежедневно 10:00–19:00', 'Прокат снаряжения для походов.', 'Gear rental for hikes.',
      '${SELLER.id}', true, 1);
    insert into public.shop_items (id, seller_id, category_id, slug, title_ru, title_en, photos,
      rent_price_day, rent_deposit, is_active, sort_order)
    values ('${BAG}', '${SHOP}', (select id from public.shop_categories where slug = 'sleeping'),
      'sleeping-bag', 'Спальник −10°', 'Sleeping bag −10°', '{/demo/kyrgyzstan.jpg?bag}', 300, 5000, true, 1);
    -- The thing was handed over to both travellers.
    insert into public.shop_requests (id, item_id, seller_id, user_id, item_title, mode, date_from, date_to,
      quantity, name, phone, price, deposit, total, status, status_at) values
      ('${REQUEST_A}', '${BAG}', '${SHOP}', '${AIZHAN.id}', 'Спальник −10°', 'rent', current_date - 5,
        current_date - 3, 1, 'Айжан', '+996 555 777 888', 300, 5000, 900, 'done', now() - interval '2 days'),
      ('${REQUEST_E}', '${BAG}', '${SHOP}', '${ERMEK.id}', 'Спальник −10°', 'rent', current_date - 9,
        current_date - 8, 1, 'Эрмек', '+996 555 999 000', 300, 5000, 600, 'done', now() - interval '6 days');
  `);
});

test.afterAll(clean);

test.describe("desktop 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("no reviews: «Новый продавец»; a traveller rates the shop after «Выдано»; the rating is on the card and the pages", async ({
    page,
  }) => {
    // Nobody has rated the shop yet.
    await open(page, "/shop");
    const card = page.getByTestId("shop-card");
    await expect(card).toContainText("Перевал · @pereval_kg");
    await expect(card.getByTestId("shop-rating")).toHaveText("Новый продавец");
    await expect(card).toContainText("· Бишкек");
    await open(page, "/shop/sellers/pereval");
    await expect(page.getByTestId("shop-reviews")).toContainText(
      "Отзывов пока нет. Их оставляют туристы, которым магазин выдал вещь.",
    );
    expect(
      await page.locator('script[type="application/ld+json"]').first().textContent(),
    ).not.toContain("aggregateRating");

    await signIn(page, AIZHAN.email);
    await open(page, "/account/bookings?tab=gear");
    const request = page.getByTestId("shop-request");
    await expect(request.getByTestId("shop-request-status")).toHaveText("Выдано");
    await request.getByRole("button", { name: "Оставить отзыв" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Отзыв о магазине");
    await expect(dialog).toContainText("Спальник −10° · Перевал");
    // Stars are needed; a text is not, but a short one is not a text.
    await dialog.getByRole("button", { name: "Опубликовать отзыв" }).click();
    await expect(dialog.getByText("Поставьте оценку")).toBeVisible();
    await dialog.getByRole("radio", { name: /^5/ }).click();
    await dialog.locator("textarea").fill("Хорошо");
    await dialog.getByRole("button", { name: "Опубликовать отзыв" }).click();
    await expect(dialog.getByRole("alert")).toContainText("от 20 до 2000 символов");
    await dialog.locator("textarea").fill("Спальник тёплый и чистый, выдали за пять минут.");
    await dialog.getByRole("button", { name: "Опубликовать отзыв" }).click();
    await expect(dialog.getByText("Спасибо! Ваш отзыв опубликован")).toBeVisible();
    await dialog.getByRole("button", { name: "Закрыть" }).click();
    const mine = request.getByTestId("shop-my-review");
    await expect(mine).toContainText("Спальник тёплый и чистый, выдали за пять минут.");
    await expect(request.getByRole("button", { name: "Оставить отзыв" })).toHaveCount(0);
    expect(rating()).toBe("5.0 / 1");

    // The shop learns of it in Telegram.
    await runNotify();
    const told = await message(SELLER.chat, "Новый отзыв о магазине");
    expect(told.text).toContain("★★★★★ · «Спальник −10°»");
    expect(told.text).toContain("Спальник тёплый и чистый, выдали за пять минут.");

    // A guest: the card, the thing's page, the shop's page with the review.
    await signOut(page);
    await open(page, "/shop");
    await expect(card.getByTestId("shop-rating")).toContainText("5,0");
    await expect(card.getByTestId("shop-rating")).toContainText("(1)");
    await card.click();
    await expect(page.getByTestId("shop-seller").getByTestId("shop-rating")).toContainText("5,0");
    await open(page, "/shop/sellers/pereval");
    await expect(page.getByTestId("shop-reviews").getByTestId("shop-rating")).toContainText(
      /5,0\s*· 1 отзыв/,
    );
    await expect(reviews(page)).toHaveCount(1);
    // The author by the first name only.
    await expect(reviews(page)).toContainText("Айжан");
    await expect(reviews(page)).not.toContainText("Тестова");
    await expect(reviews(page)).toContainText("О вещи: Спальник −10°");
    await expect(reviews(page)).toContainText("Спальник тёплый и чистый, выдали за пять минут.");
    // A guest cannot report.
    await expect(reviews(page).getByRole("button", { name: "Пожаловаться" })).toHaveCount(0);
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ld).toContain('"aggregateRating"');
    expect(ld).toContain('"reviewCount":1');
  });

  test("the author changes the review within a week; stars without a text are a review too", async ({
    page,
  }) => {
    await signIn(page, AIZHAN.email);
    await open(page, "/account/bookings?tab=gear");
    const request = page.getByTestId("shop-request");
    await request.getByRole("button", { name: "Изменить отзыв" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("textarea")).toHaveValue(
      "Спальник тёплый и чистый, выдали за пять минут.",
    );
    await dialog.getByRole("radio", { name: /^4/ }).click();
    // The shop was deleted while the dialog was open: the base refuses, the page says why.
    sql("update public.shop_sellers set deleted_at = now() where slug = 'pereval'");
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog).toContainText("Магазин удалён: отзыв о нём уже нельзя оставить");
    // Back from the bin: deleting had switched it off too.
    sql(
      "update public.shop_sellers set deleted_at = null, is_active = true where slug = 'pereval'",
    );
    await dialog.getByRole("button", { name: "Сохранить" }).click();
    await expect(dialog.getByRole("heading", { name: "Отзыв обновлён" })).toBeVisible();
    expect(rating()).toBe("4.0 / 1");

    // Эрмек only puts stars.
    const sent = await rpcAs(ERMEK.email, "submit_shop_review", {
      p_request: REQUEST_E,
      p_rating: 3,
    });
    expect(sent.status).toBe(200);
    expect(rating()).toBe("3.5 / 2");
    // A second review by the same request is refused.
    const again = await rpcAs(ERMEK.email, "submit_shop_review", {
      p_request: REQUEST_E,
      p_rating: 5,
    });
    expect(JSON.stringify(again.body)).toContain("shop_review_duplicate");
    await signOut(page);
    await open(page, "/shop/sellers/pereval");
    await expect(page.getByTestId("shop-reviews").getByTestId("shop-rating")).toContainText(
      /3,5\s*· 2 отзыва/,
    );
    await expect(reviews(page)).toHaveCount(2);
  });

  test("the shop answers a review once, in «Мой магазин» → «Отзывы»", async ({ page }) => {
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet?tab=reviews");
    await expect(page.getByTestId("shop-rating").first()).toContainText(/3,5\s*· 2 отзыва/);
    await expect(reviews(page)).toHaveCount(2);
    const review = reviews(page).filter({ hasText: "Спальник тёплый и чистый" });
    await review.getByRole("button", { name: "Ответить" }).click();
    await review.getByRole("button", { name: "Опубликовать ответ" }).click();
    await expect(review.getByText("Напишите ответ")).toBeVisible();
    await review.locator("textarea").fill("Спасибо, приходите ещё!");
    await review.getByRole("button", { name: "Опубликовать ответ" }).click();
    await expect(page.getByText("Ответ опубликован")).toBeVisible();
    await expect(review.getByTestId("shop-review-reply")).toContainText("Спасибо, приходите ещё!");
    // Once: no second answer, in the page or in the database.
    await expect(review.getByRole("button", { name: "Ответить" })).toHaveCount(0);
    const second = await rpcAs(SELLER.email, "seller_reply_shop_review", {
      p_id: sql(`select id from public.shop_reviews where request_id = '${REQUEST_A}'`),
      p_reply: "Ещё раз спасибо",
    });
    expect(JSON.stringify(second.body)).toContain("shop_reply_duplicate");

    // The site shows the answer; the author sees it by the request.
    await signOut(page);
    await open(page, "/shop/sellers/pereval");
    await expect(page.getByTestId("shop-review-reply")).toContainText("Ответ магазина");
    await expect(page.getByTestId("shop-review-reply")).toContainText("Спасибо, приходите ещё!");
    await signIn(page, AIZHAN.email);
    await open(page, "/account/bookings?tab=gear");
    await expect(page.getByTestId("shop-my-review")).toContainText(
      "Ответ магазина: Спасибо, приходите ещё!",
    );
  });

  test("a report is dismissed and the review stays; another is upheld: the review leaves the site and the rating", async ({
    page,
  }) => {
    // A traveller reports Эрмек's review on the shop's page.
    await signIn(page, AIZHAN.email);
    await open(page, "/shop/sellers/pereval");
    const stars = reviews(page).filter({ hasText: "Эрмек" });
    await stars.getByRole("button", { name: "Пожаловаться" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Отправить жалобу" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Выберите причину");
    await dialog.getByRole("radio", { name: "Другое" }).click();
    await dialog.getByRole("button", { name: "Отправить жалобу" }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Опишите, что не так");
    await dialog.locator("textarea").fill("Похоже на ошибку");
    await dialog.getByRole("button", { name: "Отправить жалобу" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Спасибо! Мы проверим отзыв." }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Закрыть" }).click();
    await expect(stars.getByRole("button", { name: "Жалоба отправлена" })).toBeDisabled();

    // The moderator dismisses it: the review stays.
    await signOut(page);
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=reviews");
    const nav = page.getByRole("navigation", { name: "Разделы админ-панели" }).first();
    await expect(nav.getByRole("link", { name: /Снаряжение/ })).toContainText("1");
    const report = page.getByTestId("admin-shop-report");
    await expect(report).toHaveCount(1);
    await expect(report).toContainText("Другое");
    await expect(report).toContainText("Похоже на ошибку");
    await expect(report).toContainText("Пожаловался(ась): Айжан Тестова");
    await expect(report).toContainText("Перевал");
    await report.getByRole("button", { name: "Отклонить жалобу" }).click();
    await expect(page.getByText("Жалоба отклонена")).toBeVisible();
    await expect(page.getByText("Новых жалоб на отзывы нет.")).toBeVisible();
    expect(rating()).toBe("3.5 / 2");

    // The shop reports the same review from its cabinet.
    await signOut(page);
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet?tab=reviews");
    await reviews(page)
      .filter({ hasText: "Эрмек" })
      .getByRole("button", { name: "Пожаловаться" })
      .click();
    await dialog.getByRole("radio", { name: "Не относится к магазину" }).click();
    await dialog.getByRole("button", { name: "Отправить жалобу" }).click();
    await expect(
      dialog.getByRole("heading", { name: "Спасибо! Мы проверим отзыв." }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Закрыть" }).click();

    // This time the moderator hides the review.
    await signOut(page);
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=reviews");
    await expect(report).toContainText("Не относится к магазину");
    await report.getByRole("button", { name: "Скрыть отзыв" }).click();
    await expect(dialog).toContainText("Отзыв пропадёт с сайта и из рейтинга магазина.");
    await dialog.getByLabel("Комментарий для журнала (необязательно)").fill("Не про магазин");
    await dialog.getByRole("button", { name: "Скрыть", exact: true }).click();
    await expect(page.getByText("Отзыв скрыт", { exact: true })).toBeVisible();
    expect(rating()).toBe("4.0 / 1");
    expect(
      sql(
        `select string_agg(action, ',' order by created_at) from public.admin_audit_log where admin_id = '${MOD.id}' and action like 'shop.re%'`,
      ),
    ).toBe("shop.report.dismiss,shop.review.hide");

    // Off the site and out of the rating; the author sees that it is hidden.
    await signOut(page);
    await open(page, "/shop/sellers/pereval");
    await expect(reviews(page)).toHaveCount(1);
    await expect(page.getByTestId("shop-reviews").getByTestId("shop-rating")).toContainText(
      /4,0\s*· 1 отзыв/,
    );
    await signIn(page, ERMEK.email);
    await open(page, "/account/bookings?tab=gear");
    await expect(page.getByTestId("shop-my-review")).toContainText("Скрыт модератором");

    // Shown again: back on the site and in the rating.
    await signOut(page);
    await signIn(page, MOD.email);
    await open(page, "/admin/shop?tab=reviews&reports=resolved");
    await report.getByRole("button", { name: "Показать отзыв" }).click();
    await expect(page.getByText("Отзыв снова на сайте")).toBeVisible();
    expect(rating()).toBe("3.5 / 2");
  });

  test("English and Kyrgyz: the rating and the reviews in the page's language", async ({
    page,
  }) => {
    await open(page, "/en/shop/sellers/pereval");
    const block = page.getByTestId("shop-reviews");
    await expect(block.getByRole("heading", { name: "Reviews" })).toBeVisible();
    await expect(block.getByTestId("shop-rating")).toContainText(/3\.5\s*· 2 reviews/);
    await expect(page.getByTestId("shop-review-reply")).toContainText("The shop's reply");
    await open(page, "/ky/shop");
    await expect(page.getByTestId("shop-card").getByTestId("shop-rating")).toContainText("3,5");
    await open(page, "/ky/shop/sellers/pereval");
    await expect(
      page.getByTestId("shop-reviews").getByRole("heading", { name: "Пикирлер" }),
    ).toBeVisible();
  });
});

test.describe("phone 390", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the shop's page with reviews and the cabinet's «Отзывы» have no sideways scroll", async ({
    page,
  }) => {
    const noScroll = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      );
    await open(page, "/shop/sellers/pereval");
    await expect(reviews(page)).toHaveCount(2);
    expect(await noScroll()).toBe(true);
    await open(page, "/shop");
    await expect(page.getByTestId("shop-card").getByTestId("shop-rating")).toContainText("3,5");
    expect(await noScroll()).toBe(true);
    await signIn(page, SELLER.email);
    await open(page, "/shop-cabinet?tab=reviews");
    await expect(reviews(page)).toHaveCount(2);
    expect(await noScroll()).toBe(true);
  });
});
