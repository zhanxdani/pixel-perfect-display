import { readFileSync } from "node:fs";
import { devices, expect, test, type Page } from "@playwright/test";
import { PASSWORD, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// «Дом кочевника», the host's side (docs/nomad-homes.md, «Кабинет хозяина»):
// behind the flag nomad_homes; an organizer applies with a photo, the staff
// approve; «Новый дом» saves and goes to moderation, the staff publish it; the
// calendar marks a night busy; a guest's request is accepted and then
// cancelled with a reason, another is refused only with a reason; a review is
// answered once; the tour form offers no «Дом кочевника» kind; on a phone
// «Мой бизнес» leads to the application and then to «Новый дом».

const id = (n: number) => `e9c00000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const HOST = { id: id(1), email: "homes-host@e2e.kg", chat: 600_401 };
const GUEST = { id: id(2), email: "homes-guest@e2e.kg" };
const ORG = id(3);
const ADMIN = "admin@e2e.kg";
const CHUY = "e1000000-0000-0000-0000-000000000001";
const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const jpg = (name: string) => ({ name, mimeType: "image/jpeg", buffer: PHOTO });
const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];

/** yyyy-MM-dd in Bishkek, `plus` days from today. */
const day = (plus: number) =>
  sql(`select ((now() at time zone 'Asia/Bishkek')::date + ${plus})::text`);

const setFlag = (audience: "all" | "off") =>
  sql(`update public.site_flags set audience = '${audience}', percent = null, langs = null
    where key = 'nomad_homes'`);

const homeId = () =>
  sql(`select h.id from public.nomad_homes h where h.organizer_id = '${ORG}' limit 1`);

function clean() {
  sql(`
    delete from public.nomad_home_reviews where home_id in
      (select id from public.nomad_homes where organizer_id = '${ORG}');
    delete from public.nomad_home_requests where home_id in
      (select id from public.nomad_homes where organizer_id = '${ORG}');
    delete from public.nomad_homes where organizer_id = '${ORG}';
    delete from public.nomad_home_applications where user_id = '${HOST.id}';
    delete from storage.objects where bucket_id = 'nomad-homes' and name like '${HOST.id}/%';
    delete from public.telegram_accounts where user_id in ('${HOST.id}', '${GUEST.id}');
    delete from public.organizer_profiles where id = '${ORG}';
    delete from auth.users where id in ('${HOST.id}', '${GUEST.id}');
  `);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  clean();
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${HOST.id}', '${HOST.email}', '${PASSWORD}', '{"name": "Бакыт", "initial_mode": "organizer"}',
        now(), now() - interval '30 days'),
      ('${GUEST.id}', '${GUEST.email}', '${PASSWORD}', '{"name": "Айжан"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Бакыт', last_name = 'Асанов', username = 'homes_host',
      avatar_url = '/demo/kyrgyzstan.jpg', active_mode = 'organizer' where id = '${HOST.id}';
    update public.profiles set first_name = 'Айжан', username = 'homes_guest' where id = '${GUEST.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone, whatsapp)
    values ('${ORG}', '${HOST.id}', 'Сон-Куль Стей', 'individual', '${CHUY}', 'Кочкор',
      '+996 555 700 401', '+996 555 700 401');
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${HOST.id}', ${HOST.chat}, ${HOST.chat}, true);
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  setFlag("off");
  clean();
});

const cabinetNav = (page: Page) => page.getByRole("link", { name: "Дома кочевника" });

test("flag off: no «Дома кочевника» in the cabinet, the section says it is closed", async ({
  page,
}) => {
  setFlag("off");
  await signIn(page, HOST.email);
  await open(page, "/organizer");
  await expect(page.getByRole("link", { name: "Заявки" }).first()).toBeVisible();
  await expect(cabinetNav(page)).toHaveCount(0);
  await open(page, "/organizer/homes");
  await expect(page.getByTestId("homes-closed")).toBeVisible();
  await signOut(page);
});

test.describe("phone", () => {
  test.use(IPHONE);

  test("«Мой бизнес»: «Добавить дом кочевника» leads to the application", async ({ page }) => {
    setFlag("all");
    await signIn(page, HOST.email);
    await open(page, "/account");
    const hub = page.getByTestId("profile-hub");
    await expect(hub.getByRole("link", { name: "Добавить тур" })).toBeVisible();
    await expect(hub.getByRole("link", { name: "Добавить дом кочевника" })).toHaveAttribute(
      "href",
      "/organizer/homes/apply",
    );
    await expect(hub.getByRole("link", { name: "Мои дома кочевника" })).toHaveCount(0);
    await signOut(page);
  });
});

test("the application: sent with a photo, approved by the staff", async ({ page }) => {
  setFlag("all");
  await signIn(page, HOST.email);
  await open(page, "/organizer/homes");
  await expect(cabinetNav(page).first()).toBeVisible();
  await expect(page.getByTestId("homes-not-host")).toBeVisible();
  await page.getByTestId("homes-not-host").getByRole("link", { name: "Подать заявку" }).click();
  await expect(page).toHaveURL(/\/organizer\/homes\/apply$/);

  // The region and WhatsApp come from the organizer's profile.
  await expect(page.locator("#host-region_id")).toHaveValue(CHUY);
  await expect(page.locator("#host-whatsapp")).not.toHaveValue("");
  await page.locator("#host-place").fill("Джайлоо Сон-Куль");
  await page.locator("#host-about").fill("Юрта у озера");
  await page.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(page.getByText("Напишите хотя бы 20 символов")).toBeVisible();
  await expect(page.getByText("Приложите хотя бы одно фото")).toBeVisible();

  await page.locator("#host-about").fill("Две юрты на берегу озера, ужин из местных продуктов.");
  await page.getByTestId("host-photos-input").setInputFiles([jpg("yurt.jpg")]);
  await expect(page.getByTestId("host-photos-list").locator("img")).toHaveCount(1);
  await page.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(page.getByTestId("host-application-pending")).toBeVisible();
  await expect(page.getByTestId("host-application-pending")).toContainText("Джайлоо Сон-Куль");
  expect(
    sql(`select status || ' ' || place || ' ' || whatsapp || ' ' || cardinality(photos)
      from public.nomad_home_applications where user_id = '${HOST.id}'`),
  ).toBe("new Джайлоо Сон-Куль 996555700401 1");

  const app = sql(`select id from public.nomad_home_applications where user_id = '${HOST.id}'`);
  const review = await rpcAs(ADMIN, "staff_review_home_host_application", {
    p_id: app,
    p_approve: true,
  });
  expect(review.status, JSON.stringify(review.body)).toBeLessThan(300);

  await open(page, "/organizer/homes/apply");
  await expect(page.getByTestId("host-application-approved")).toBeVisible();
  await page
    .getByTestId("host-application-approved")
    .getByRole("link", { name: "Добавить дом" })
    .click();
  await expect(page).toHaveURL(/\/organizer\/homes\/new$/);
  await signOut(page);
});

test("«Новый дом»: saved and sent to moderation, published by the staff", async ({ page }) => {
  setFlag("all");
  await signIn(page, HOST.email);
  await open(page, "/organizer/homes");
  await expect(page.getByText("Пока нет домов")).toBeVisible();
  await page.getByRole("link", { name: "Добавить дом" }).first().click();
  await expect(page).toHaveURL(/\/organizer\/homes\/new$/);

  const form = page.getByTestId("home-form");
  await form.getByText("Гостевой дом", { exact: true }).click();
  await expect(form.getByRole("radio", { name: "Гостевой дом" })).toBeChecked();
  await page.locator("#home-title").fill("Гостевой дом у Сон-Куля");
  await page.locator("#home-description").fill("Коротко.");
  await page.locator("#home-region_id").selectOption(CHUY);
  await page.locator("#home-place").fill("Село Кочкор, 2 км от центра");
  await page.locator("#home-price_night").fill("4500");
  await page.getByRole("button", { name: "Круглый год" }).click();

  // Sending needs 50 characters of the description and 3 photos.
  await page.getByRole("button", { name: "Сохранить и отправить на проверку" }).click();
  await expect(page.getByText("Проверьте отмеченные поля")).toBeVisible();
  expect(sql(`select count(*) from public.nomad_homes where organizer_id = '${ORG}'`)).toBe("0");

  await page
    .locator("#home-description")
    .fill(
      "Тёплый дом с печкой, три комнаты, баня и завтрак. До озера — сорок минут на машине по хорошей дороге.",
    );
  await page
    .getByTestId("home-photos-input")
    .setInputFiles([jpg("one.jpg"), jpg("two.jpg"), jpg("three.jpg")]);
  await expect(page.getByTestId("home-photos-list").locator("img")).toHaveCount(3);
  await page.getByRole("button", { name: "Сохранить и отправить на проверку" }).click();

  await expect(page).toHaveURL(/\/organizer\/homes$/);
  const card = page.getByTestId("host-home");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Гостевой дом у Сон-Куля");
  await expect(card).toContainText("4 500 сом за ночь");
  await expect(card.getByTestId("host-home-status")).toHaveText("На проверке");
  expect(
    sql(`select kind || ' ' || status || ' ' || price_night || ' ' || cardinality(photos) || ' '
        || cardinality(season_months)
      from public.nomad_homes where organizer_id = '${ORG}'`),
  ).toBe("guest_house pending 4500 3 12");

  const publish = await rpcAs(ADMIN, "staff_review_home", { p_id: homeId(), p_approve: true });
  expect(publish.status, JSON.stringify(publish.body)).toBeLessThan(300);
  await page.reload();
  await expect(card.getByTestId("host-home-status")).toHaveText("На сайте");
  await expect(card.getByRole("button", { name: "Скрыть" })).toBeVisible();
  await signOut(page);
});

test("the calendar: a night marked busy and freed again", async ({ page }) => {
  setFlag("all");
  await signIn(page, HOST.email);
  await open(page, "/organizer/homes");
  await page.getByTestId("host-home").getByRole("link", { name: "Календарь" }).click();
  await expect(page).toHaveURL(/\/organizer\/homes\/[^/]+\/calendar$/);

  const night = page.locator('button[data-day][data-state="free"]').first();
  const iso = await night.getAttribute("data-day");
  await night.click();
  await expect(page.getByTestId("home-busy-count")).toHaveText("Занято вами ночей: 1");
  await expect(page.locator(`button[data-day="${iso}"]`)).toHaveAttribute("data-state", "marked");
  await expect
    .poll(() => sql(`select count(*) from public.nomad_home_busy where home_id = '${homeId()}'`))
    .toBe("1");

  await page.locator(`button[data-day="${iso}"]`).click();
  await expect(page.locator(`button[data-day="${iso}"]`)).toHaveAttribute("data-state", "free");
  await expect
    .poll(() => sql(`select count(*) from public.nomad_home_busy where home_id = '${homeId()}'`))
    .toBe("0");
  await signOut(page);
});

test("«Заявки» → «Дома»: accepted, cancelled with a reason; another refused only with a reason", async ({
  page,
}) => {
  setFlag("all");
  const first = await rpcAs(GUEST.email, "submit_home_request", {
    p_home: homeId(),
    p_check_in: day(20),
    p_check_out: day(23),
    p_guests: 2,
    p_name: "Айжан Тестова",
    p_phone: "+996 555 123 456",
    p_comment: "Приедем на машине вечером",
  });
  expect(first.status, JSON.stringify(first.body)).toBeLessThan(300);

  await signIn(page, HOST.email);
  await open(page, "/organizer/bookings");
  await page.getByTestId("cabinet-tab-homes").click();
  await expect(page).toHaveURL(/tab=homes/);
  const row = page.getByTestId("home-request");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Айжан Тестова");
  await expect(row).toContainText("Гостевой дом у Сон-Куля");
  await expect(row).toContainText("3 ночи");
  await expect(row).toContainText("13 500 сом");
  await row.click();

  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Приедем на машине вечером");
  await expect(sheet.getByRole("link", { name: "Позвонить" })).toHaveAttribute(
    "href",
    "tel:+996555123456",
  );
  await sheet.getByRole("button", { name: "Принять" }).click();
  await expect(page.getByText("Заявка принята: гость получит адрес и ваш WhatsApp")).toBeVisible();
  await expect(row.getByTestId("home-request-status")).toHaveText("Принята");
  expect(sql(`select status from public.nomad_home_requests where id = '${first.body}'`)).toBe(
    "accepted",
  );

  // The sheet closes after an answer; it is opened again once it is gone.
  await expect(sheet).toBeHidden();
  await row.click();
  await sheet.getByRole("button", { name: "Отменить заявку" }).click();
  await sheet.getByLabel("Почему вы отменяете").fill("Юрту повредило непогодой");
  await sheet.getByRole("button", { name: "Отменить заявку" }).click();
  await expect(page.getByText("Заявка отменена")).toBeVisible();
  await expect(sheet).toBeHidden();
  expect(
    sql(`select status || ' ' || cancelled_by || ' ' || host_message
      from public.nomad_home_requests where id = '${first.body}'`),
  ).toBe("cancelled host Юрту повредило непогодой");

  const second = await rpcAs(GUEST.email, "submit_home_request", {
    p_home: homeId(),
    p_check_in: day(40),
    p_check_out: day(42),
    p_guests: 1,
    p_name: "Айжан Тестова",
    p_phone: "+996 555 123 456",
  });
  expect(second.status, JSON.stringify(second.body)).toBeLessThan(300);
  await page.reload();
  // New ones are shown first.
  await expect(page.getByRole("radio", { name: /Новые/ })).toHaveAttribute("aria-checked", "true");
  await expect(row).toHaveCount(1);
  await row.click();
  await sheet.getByRole("button", { name: "Отказать" }).click();
  await sheet.getByRole("button", { name: "Отказать" }).click();
  await expect(sheet.getByText("Напишите гостю причину")).toBeVisible();
  await sheet.getByLabel("Причина отказа для гостя").fill("На эти даты дом уже занят");
  await sheet.getByRole("button", { name: "Отказать" }).click();
  await expect(page.getByText("Гость получит отказ")).toBeVisible();
  expect(
    sql(
      `select status || ' ' || host_message from public.nomad_home_requests where id = '${second.body}'`,
    ),
  ).toBe("rejected На эти даты дом уже занят");
  await signOut(page);
});

test("«Отзывы» → «Дома»: the host answers a review once", async ({ page }) => {
  setFlag("all");
  const request = sql(`
    insert into public.nomad_home_requests (home_id, user_id, home_title, check_in, check_out, nights,
      guests, name, phone, price_night, total, status, status_at)
    values ('${homeId()}', '${GUEST.id}', 'Гостевой дом у Сон-Куля', '${day(-5)}', '${day(-2)}', 3, 2,
      'Айжан Тестова', '+996 555 123 456', 4500, 13500, 'accepted', now() - interval '10 days')
    returning id`);
  const review = await rpcAs(GUEST.email, "submit_home_review", {
    p_request: request,
    p_rating: 5,
    p_text: "Тепло, чисто, очень вкусный завтрак.",
  });
  expect(review.status, JSON.stringify(review.body)).toBeLessThan(300);

  await signIn(page, HOST.email);
  await open(page, "/organizer/reviews");
  await page.getByTestId("cabinet-tab-homes").click();
  const card = page.getByTestId("home-review");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("Тепло, чисто, очень вкусный завтрак.");
  await expect(card).toContainText("Гостевой дом у Сон-Куля");
  await expect(card.getByLabel("5 / 5")).toBeVisible();

  await card.getByRole("button", { name: "Ответить" }).click();
  await card.getByLabel("Ваш ответ").fill("Спасибо, ждём вас снова!");
  await card.getByRole("button", { name: "Опубликовать ответ" }).click();
  await expect(page.getByText("Ответ опубликован")).toBeVisible();
  await expect(card).toContainText("Спасибо, ждём вас снова!");
  await expect(card.getByRole("button", { name: "Ответить" })).toHaveCount(0);
  expect(sql(`select reply from public.nomad_home_reviews where id = '${review.body}'`)).toBe(
    "Спасибо, ждём вас снова!",
  );
  await signOut(page);
});

test("the tour form offers no «Дом кочевника» kind", async ({ page }) => {
  setFlag("all");
  await signIn(page, HOST.email);
  await open(page, "/organizer/tours/new");
  await page.getByRole("button", { name: "Начать с нуля" }).click();
  const kinds = page.getByRole("radiogroup", { name: "Вид тура" });
  await expect(kinds.getByRole("radio").first()).toBeVisible();
  await expect(kinds.getByRole("radio", { name: "Дом кочевника" })).toHaveCount(0);
  await signOut(page);
});

test.describe("phone, a host", () => {
  test.use(IPHONE);

  test("«Мой бизнес»: «Добавить дом кочевника» and «Мои дома кочевника»", async ({ page }) => {
    setFlag("all");
    await signIn(page, HOST.email);
    await open(page, "/account");
    const hub = page.getByTestId("profile-hub");
    await expect(hub.getByRole("link", { name: "Добавить дом кочевника" })).toHaveAttribute(
      "href",
      "/organizer/homes/new",
    );
    await expect(hub.getByRole("link", { name: "Мои дома кочевника" })).toHaveAttribute(
      "href",
      "/organizer/homes",
    );
    await signOut(page);
  });
});
