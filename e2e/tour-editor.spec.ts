import { devices, expect, test, type Page } from "@playwright/test";
import { PASSWORD, SUPABASE_URL, open, signIn, sql } from "./support/helpers";

// The organizer's tour editor on a phone: the duration as days and hours with
// − / +, the action bar at the end of the form (not over the fields), and
// Telegram (docs/telegram.md) asked for only on «Опубликовать» — the draft is
// saved first — with a quiet line on the cabinet's pages instead of a card.

const { defaultBrowserType: _browser, ...PHONE } = devices["iPhone 15"];
const id = (n: number) => `e9c00000-0000-0000-0000-00000000000${n}`;
const USER = { id: id(1), email: "tour-editor@e2e.kg" };
const ORG = id(2);
/** A draft with everything moderation needs. */
const READY = id(3);

test.use(PHONE);
test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`
    -- Not a brand-new account: no «Расскажите о себе» after the sign-in.
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at)
    values ('${USER.id}', '${USER.email}', '${PASSWORD}', '{"name": "Нурлан", "initial_mode": "organizer"}',
      now(), now() - interval '30 days');
    -- A new tour needs a complete profile (name, nickname, photo).
    update public.profiles set first_name = 'Нурлан', last_name = 'Асанов', username = 'nurlan_tours',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${USER.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone)
    values ('${ORG}', '${USER.id}', 'Нурлан Тур', 'individual',
      'e1000000-0000-0000-0000-000000000001', 'Бишкек', '+996 555 900 100');
    insert into public.tours (id, organizer_id, slug, title, short_description, description, price_kgs,
      duration_hours, max_participants, format, status)
    values ('${READY}', '${ORG}', 'tour-editor-ready', 'Готовый черновик', 'Коротко.', 'Подробно.',
      3000, 30, 10, 'group', 'draft');
    insert into public.tour_media (tour_id, url, is_cover, sort_order)
    -- An upload of this organizer (the save checks it), served from the local stand-in.
    values ('${READY}', '${SUPABASE_URL}/storage/v1/object/public/tour-media/${USER.id}/cover.jpg', true, 0);
    insert into public.tour_locations (tour_id, location_id)
    values ('${READY}', 'e2000000-0000-0000-0000-000000000001');
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  sql(`
    delete from public.tours where organizer_id = '${ORG}';
    delete from auth.users where id = '${USER.id}';
  `);
});

const days = (page: Page) => page.locator("#tr-duration-days");
const hours = (page: Page) => page.locator("#tr-duration");
const publish = (page: Page) => page.getByRole("button", { name: "Опубликовать", exact: true });
const telegramWindow = (page: Page) => page.getByRole("dialog", { name: "Подключите Telegram" });
const nudge = (page: Page) => page.getByRole("button", { name: /Заявки — сразу в Telegram/ });

test("duration in days and hours with − and +, the bar at the end of the form, no Telegram card", async ({
  page,
}) => {
  await signIn(page, USER.email);
  await open(page, "/organizer/tours/new");
  await expect(page.getByRole("heading", { level: 1, name: "Новый тур" })).toBeVisible();
  // Nothing about Telegram while the tour is filled in.
  await expect(page.locator("form").getByText(/Telegram/)).toHaveCount(0);

  // The wizard (docs/tour-wizard.md): «Начать с нуля», the duration is on «Основное».
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  await page.locator("#tr-title").fill("Ночь в юрте у Сон-Куля");

  // Not set yet: zeros and the hint; «−» is off.
  await expect(days(page)).toHaveValue("0");
  await expect(hours(page)).toHaveValue("0");
  await expect(
    page.getByText("Многодневный тур — дни, прогулка — часы.", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Меньше, дни" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Меньше, часы" })).toBeDisabled();

  await page.getByRole("button", { name: "Больше, дни" }).click();
  await page.getByRole("button", { name: "Больше, дни" }).click();
  await expect(days(page)).toHaveValue("2");
  await expect(page.getByText("Итого: 2 дня")).toBeVisible();

  // Typed hours carry over into days: 2 days + 36 hours = 3 days 12 hours.
  await hours(page).fill("36");
  await expect(days(page)).toHaveValue("3");
  await expect(hours(page)).toHaveValue("12");
  await expect(page.getByText("Итого: 3 дня 12 часов")).toBeVisible();

  // «+» at 23 hours is the next day; «−» at 0 hours the day before.
  await hours(page).fill("23");
  await page.getByRole("button", { name: "Больше, часы" }).click();
  await expect(days(page)).toHaveValue("4");
  await expect(hours(page)).toHaveValue("0");
  await page.getByRole("button", { name: "Меньше, часы" }).click();
  await expect(days(page)).toHaveValue("3");
  await expect(hours(page)).toHaveValue("23");
  await page.getByRole("button", { name: "Больше, часы" }).click();
  await expect(page.getByText("Итого: 4 дня")).toBeVisible();

  await page.getByTestId("step-price").click();
  await page.locator("#tr-price").fill("6500");
  // «Связь», the last step: one main action, «Опубликовать»; no «Черновик» (docs/tour-wizard.md).
  await page.getByTestId("step-contact").click();
  await expect(page.getByRole("button", { name: "Черновик" })).toHaveCount(0);
  await expect(page.getByTestId("tour-publish-hint")).toContainText("Тур сохраняется сам");

  // The action bar is a part of the page at the end of the form: off the first screen, never sticky.
  const button = publish(page);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  const viewport = page.viewportSize()!;
  expect((await button.boundingBox())!.y).toBeGreaterThan(viewport.height);
  const position = await button.evaluate((el) => getComputedStyle(el.closest(".glass")!).position);
  expect(position).toBe("static");
  // The main button is the full width of the bar on a phone.
  await button.scrollIntoViewIfNeeded();
  const bar = (await button.evaluate((el) => el.closest(".glass")!.getBoundingClientRect().width))!;
  expect((await button.boundingBox())!.width).toBeGreaterThan(bar - 40);

  // Without the bot «Опубликовать» saves the tour and asks for Telegram.
  await button.click();
  await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]{36}\/edit\?telegram=connect$/);
  const tourId = page.url().match(/tours\/([0-9a-f-]{36})\/edit/)![1]!;
  expect(
    sql(`select duration_hours || ' ' || status from public.tours where id = '${tourId}'`),
  ).toBe("96 draft");
  // The edit page loads the tour first, then the window opens: wait for it, or
  // Escape lands before it and the window covers the form.
  await expect(telegramWindow(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(telegramWindow(page)).toHaveCount(0);

  // A tour not yet published saves itself: a change, two seconds, no button.
  await page.getByTestId("step-main").click();
  await page.locator("#tr-title").fill("Ночь в юрте у Сон-Куля, две ночи");
  await expect(page.getByTestId("wizard-saved")).toHaveText("Сохранено");
  await expect
    .poll(() => sql(`select title from public.tours where id = '${tourId}'`), { timeout: 10_000 })
    .toBe("Ночь в юрте у Сон-Куля, две ночи");
  // An existing tour's hours open as days and hours.
  await page.getByTestId("step-main").click();
  await expect(days(page)).toHaveValue("4");
  await expect(hours(page)).toHaveValue("0");
});

test("«Опубликовать» without the bot saves the draft and asks for Telegram; the cabinet has a quiet line", async ({
  page,
}) => {
  await signIn(page, USER.email);

  await open(page, "/organizer");
  await expect(nudge(page)).toBeVisible();
  await open(page, "/organizer/tours");
  await expect(nudge(page)).toBeVisible();
  await nudge(page).click();
  await expect(telegramWindow(page)).toBeVisible();
  await expect(
    telegramWindow(page).getByRole("button", { name: "Привязать Telegram" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(telegramWindow(page)).toHaveCount(0);

  // A new tour: saved, opened on its edit page with the window.
  await open(page, "/organizer/tours/new");
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  await page.locator("#tr-title").fill("Конная прогулка у Иссык-Куля");
  await page.getByTestId("step-price").click();
  await page.locator("#tr-price").fill("3500");
  await page.getByTestId("step-contact").click();
  await publish(page).click();
  await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]{36}\/edit\?telegram=connect$/);
  const tourId = page.url().match(/tours\/([0-9a-f-]{36})\/edit/)![1]!;
  await expect(telegramWindow(page)).toBeVisible();
  await expect(telegramWindow(page)).toContainText("Тур сохранён.");
  expect(sql(`select status from public.tours where id = '${tourId}'`)).toBe("draft");
  // Closed: the address forgets it, and a reload does not open it again.
  await page.keyboard.press("Escape");
  await expect(telegramWindow(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/edit$/);

  // An existing draft: saved, the window right there.
  await open(page, `/organizer/tours/${READY}/edit`);
  await page.locator("#tr-title").fill("Готовый черновик, правка");
  await page.getByTestId("step-contact").click();
  await publish(page).click();
  await expect(telegramWindow(page)).toBeVisible();
  await expect
    .poll(() => sql(`select title || ' · ' || status from public.tours where id = '${READY}'`))
    .toBe("Готовый черновик, правка · draft");
  await page.keyboard.press("Escape");

  // «Опубликовать» in the list (a tour not yet published): the same window, not an error.
  await open(page, "/organizer/tours");
  await expect(page.getByText("Не опубликован").first()).toBeVisible();
  await page.getByRole("button", { name: "Опубликовать" }).first().click();
  await expect(telegramWindow(page)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(
    sql(`select count(*) from public.tours where organizer_id = '${ORG}' and status <> 'draft'`),
  ).toBe("0");
});

test("with the bot connected the window continues to moderation, and the line is gone", async ({
  page,
}) => {
  // As if the organizer pressed Start in the bot.
  sql(`insert into public.telegram_accounts (user_id, telegram_id, telegram_username, chat_id, bot_can_message)
       values ('${USER.id}', 600001, 'nurlan_tg', 600001, true)`);
  await signIn(page, USER.email);

  // Back from Telegram's sign-in: the window opens again and continues the submit.
  await open(page, `/organizer/tours/${READY}/edit?telegram=connect`);
  await expect(telegramWindow(page)).toBeVisible();
  await expect(telegramWindow(page).getByText("Бот подключён")).toBeVisible();
  await telegramWindow(page).getByRole("button", { name: "Опубликовать тур" }).click();
  await expect(page).toHaveURL(/\/organizer\/tours$/);
  expect(sql(`select status from public.tours where id = '${READY}'`)).toBe("pending_review");

  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(nudge(page)).toHaveCount(0);
});

test("one kind per tour, and a chosen place is not shown twice", async ({ page }) => {
  // A draft saved with two kinds before the rule (docs/catalog.md, «Один вид»).
  const LEGACY = id(4);
  sql(`
    insert into public.tours (id, organizer_id, slug, title, price_kgs, status)
    values ('${LEGACY}', '${ORG}', 'tour-editor-two-kinds', 'Два вида', 3000, 'draft');
    insert into public.tour_categories (tour_id, category_id) values
      ('${LEGACY}', 'e3000000-0000-0000-0000-000000000001'),
      ('${LEGACY}', '998c3112-6685-4a03-b5ca-c1c606977e6b');
  `);
  await signIn(page, USER.email);

  await open(page, "/organizer/tours/new");
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  const kinds = page.getByRole("radiogroup", { name: "Вид тура" });
  await expect(page.getByText("Один тур — один вид.", { exact: false })).toBeVisible();
  await kinds.getByRole("radio", { name: "Походы" }).click();
  await expect(kinds.getByRole("radio", { name: "Походы" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  // Another kind replaces it; a tap on the chosen one clears it.
  await kinds.getByRole("radio", { name: "Горные туры" }).click();
  await expect(kinds.getByRole("radio", { name: "Походы" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await expect(kinds.getByRole("radio", { name: "Горные туры" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(kinds.getByRole("radio", { checked: true })).toHaveCount(1);

  // A place of the open region is shown once, in its region; another region's on top.
  await page.getByRole("combobox", { name: "Регион", exact: true }).selectOption({
    label: "Чуйская область",
  });
  await page.getByRole("checkbox", { name: "Ала-Арча", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: /Ала-Арча/ })).toHaveCount(1);
  await page.getByRole("combobox", { name: "Регион", exact: true }).selectOption({
    label: "Иссык-Кульская область",
  });
  await expect(page.getByRole("checkbox", { name: "Ала-Арча ×" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Ала-Арча/ })).toHaveCount(1);

  // The old draft: both kinds shown, a request to keep one; one tap leaves one.
  await open(page, `/organizer/tours/${LEGACY}/edit`);
  const legacyKinds = page.getByRole("radiogroup", { name: "Вид тура" });
  await expect(legacyKinds.getByRole("radio", { checked: true })).toHaveCount(2);
  await expect(page.getByText("Выберите один вид тура", { exact: false })).toBeVisible();
  await legacyKinds.getByRole("radio", { name: "Походы" }).click();
  await expect(legacyKinds.getByRole("radio", { checked: true })).toHaveCount(1);
  await expect(page.getByText("Выберите один вид тура", { exact: false })).toHaveCount(0);
  // A draft goes step by step: «Далее» saves it.
  await page.getByTestId("wizard-next").click();
  await expect
    .poll(() =>
      sql(`select string_agg(c.slug, ',') from public.tour_categories tc
           join public.categories c on c.id = tc.category_id where tc.tour_id = '${LEGACY}'`),
    )
    .toBe("hiking");
});
