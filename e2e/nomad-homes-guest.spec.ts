import { devices, expect, test, type Page } from "@playwright/test";
import { PASSWORD, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// «Дом кочевника», the guests' side and the staff's (docs/nomad-homes.md,
// «Гостям», «Входы в раздел», «Модерация»): behind the flag nomad_homes the
// section is closed and nothing leads to it; open, the home page has the strip
// and the tile, the catalog a link; the list filters by the address and puts a
// sample last; a guest picks the nights, is asked to sign in, sends the
// request; the host accepts — the guest sees the address, then cancels; after
// a stay the guest leaves a review; a review is reported and hidden in
// /admin/homes, where a host's application and a new home are decided too; on
// a phone the request is a button at the bottom.

const id = (n: number) => `e9d00000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const HOST = { id: id(1), email: "homes-g-host@e2e.kg" };
const GUEST = { id: id(2), email: "homes-g-guest@e2e.kg" };
const OTHER = { id: id(3), email: "homes-g-other@e2e.kg" };
const ORG = id(4);
const OTHER_ORG = id(5);
const HOME = { id: id(6), slug: "e2e-yurt-chok-tal", title: "Юрта у Чок-Тала" };
const SAMPLE = { id: id(7), slug: "demo-e2e-sample-yurt", title: "Пример юрты" };
const PENDING = { id: id(8), slug: "e2e-pending-house", title: "Гостевой дом на проверке" };
/** The category «Дом кочевника» as on the live site (the seed has none): its tile leads to the homes. */
const CATEGORY = id(9);
const ADMIN = "admin@e2e.kg";
const CHUY = "e1000000-0000-0000-0000-000000000001";
const { defaultBrowserType: _browser, ...IPHONE } = devices["iPhone 13"];

/** yyyy-MM-dd in Bishkek, `plus` days from today. */
const day = (plus: number) =>
  sql(`select ((now() at time zone 'Asia/Bishkek')::date + ${plus})::text`);

const setFlag = (audience: "all" | "off") =>
  sql(`update public.site_flags set audience = '${audience}', percent = null, langs = null
    where key = 'nomad_homes'`);

const ORGS = `'${ORG}', '${OTHER_ORG}'`;
const USERS = `'${HOST.id}', '${GUEST.id}', '${OTHER.id}'`;

function clean() {
  sql(`
    delete from public.nomad_home_review_reports where review_id in (select v.id from public.nomad_home_reviews v
      join public.nomad_homes h on h.id = v.home_id where h.organizer_id in (${ORGS}));
    delete from public.nomad_home_reviews where home_id in
      (select id from public.nomad_homes where organizer_id in (${ORGS}));
    delete from public.nomad_home_requests where home_id in
      (select id from public.nomad_homes where organizer_id in (${ORGS}));
    delete from public.nomad_homes where organizer_id in (${ORGS});
    delete from public.nomad_home_applications where user_id in (${USERS});
    delete from public.organizer_profiles where id in (${ORGS});
    delete from auth.users where id in (${USERS});
    delete from public.categories where id = '${CATEGORY}';
  `);
}

/** A stay that ended: an accepted request of `user`, `ago` days after the check-out. */
const pastStay = (user: string, name: string, ago: number) =>
  sql(`
    insert into public.nomad_home_requests (home_id, user_id, home_title, check_in, check_out, nights,
      guests, name, phone, price_night, total, status, status_at, created_at)
    values ('${HOME.id}', '${user}', '${HOME.title}', '${day(-ago - 2)}', '${day(-ago)}', 2, 2,
      '${name}', '+996 555 000 111', 4000, 8000, 'accepted', now() - interval '20 days',
      now() - interval '25 days')
    returning id`);

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  clean();
  sql(`
    insert into public.categories (id, name_ru, name_en, names, slug, icon, sort_order, is_active)
    values ('${CATEGORY}', 'Дом кочевника', 'Nomad home', '{"ky": "Көчмөн үйү"}', 'type-nomad-home', 'tent', 125,
      true);
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${HOST.id}', '${HOST.email}', '${PASSWORD}', '{"name": "Нурбек Хозяин"}', now(), now() - interval '30 days'),
      ('${GUEST.id}', '${GUEST.email}', '${PASSWORD}', '{"name": "Айжан Гость"}', now(), now() - interval '30 days'),
      ('${OTHER.id}', '${OTHER.email}', '${PASSWORD}', '{"name": "Эрмек"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Айжан', last_name = 'Гость' where id = '${GUEST.id}';
    insert into public.organizer_profiles (id, user_id, display_name, type, region_id, city, phone, whatsapp) values
      ('${ORG}', '${HOST.id}', 'Чок-Тал Стей', 'individual', '${CHUY}', 'Чок-Тал', '+996 555 700 501',
        '+996 555 700 501'),
      ('${OTHER_ORG}', '${OTHER.id}', 'Эрмек Тур', 'individual', '${CHUY}', 'Бишкек', null, null);
    insert into public.nomad_home_applications (user_id, organizer_id, region_id, place, about, whatsapp, photos,
      status, reviewed_at)
    values ('${HOST.id}', '${ORG}', '${CHUY}', 'Чок-Тал', 'Юрта на берегу, ужин из своих продуктов.',
      '996555700501', array['/demo/kyrgyzstan.jpg'], 'approved', now());
    insert into public.nomad_homes (id, organizer_id, slug, kind, title, title_en, description, region_id,
      place, address, whatsapp, photos, max_guests, rooms, price_night, min_nights, amenities, status, is_active,
      published_at, sort_order)
    values
      ('${HOME.id}', '${ORG}', '${HOME.slug}', 'yurt', '${HOME.title}', 'Yurt at Chok-Tal',
        'Войлочная юрта в саду у озера: завтрак из своих продуктов, баня по вечерам.', '${CHUY}',
        'Чок-Тал', 'ул. Береговая, 7', '996555700501', array['/demo/kyrgyzstan.jpg'], 4, 1, 4000, 1,
        array['breakfast', 'banya'], 'published', true, now(), 0),
      ('${SAMPLE.id}', '${ORG}', '${SAMPLE.slug}', 'yurt', '${SAMPLE.title}', null,
        'Пример дома. Юрта для проверки раздела.', '${CHUY}', 'Чок-Тал', null, null,
        array['/demo/kyrgyzstan.jpg'], 6, 1, 3000, 1, '{}', 'published', true, now(), 1000),
      ('${PENDING.id}', '${ORG}', '${PENDING.slug}', 'guest_house', '${PENDING.title}', null,
        'Гостевой дом в селе, три комнаты и баня, хозяйка готовит ужин.', '${CHUY}', 'Чок-Тал', null, null,
        array['/demo/kyrgyzstan.jpg'], 6, 3, 3500, 1, '{}', 'pending', false, null, 0);
    update public.nomad_homes set is_sample = true where id = '${SAMPLE.id}';
    update public.nomad_homes set submitted_at = now() where id = '${PENDING.id}';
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

const homesTile = (page: Page) => page.getByTestId("story-strip").locator("a[data-homes]");

/** Opens the month of `iso` in the home's calendar and taps the day. */
async function pickDay(page: Page, iso: string) {
  const calendar = page.getByTestId("home-calendar");
  const cell = calendar.locator(`td[data-day="${iso}"] button`);
  await expect(async () => {
    if ((await cell.count()) === 0) await calendar.getByRole("button", { name: /next/i }).click();
    await expect(cell).toHaveCount(1, { timeout: 1000 });
  }).toPass();
  await cell.click();
}

test("flag off: the section is closed, nothing leads to it", async ({ page }) => {
  setFlag("off");
  await open(page, "/nomad-homes");
  await expect(page.getByTestId("homes-closed")).toBeVisible();
  await expect(page.getByTestId("homes-list")).toHaveCount(0);
  await open(page, `/nomad-homes/${HOME.slug}`);
  await expect(page.getByTestId("home-page")).toHaveCount(0);

  await open(page, "/tours");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.getByTestId("catalog-homes")).toHaveCount(0);
  await open(page, "/");
  await expect(page.getByTestId("story-strip").locator("a").first()).toBeVisible();
  await expect(homesTile(page)).toHaveCount(0);
  await expect(page.getByTestId("home-nomad-homes")).toHaveCount(0);
});

test("open: the strip and the tile on the home page, the catalog's link, the footer", async ({
  page,
}) => {
  setFlag("all");
  await open(page, "/");
  const strip = page.getByTestId("home-nomad-homes");
  await strip.scrollIntoViewIfNeeded();
  await expect(strip).toBeVisible({ timeout: 15_000 });
  await expect(strip.getByTestId("home-card").first()).toContainText(HOME.title);
  await expect(homesTile(page)).toHaveAttribute("href", "/nomad-homes");
  await expect(homesTile(page)).toContainText("Дом кочевника");
  await expect(page.locator("footer").getByRole("link", { name: "Дом кочевника" })).toHaveAttribute(
    "href",
    "/nomad-homes",
  );

  await open(page, "/tours");
  await expect(page.getByTestId("catalog-homes")).toHaveAttribute("href", "/nomad-homes");
  await page.getByTestId("catalog-homes").click();
  await expect(page).toHaveURL(/\/nomad-homes$/);
  await expect(page.getByTestId("homes-list")).toBeVisible();
});

test("the list: the sample last, filters in the address", async ({ page }) => {
  setFlag("all");
  await open(page, "/nomad-homes");
  const cards = page.getByTestId("homes-list").getByTestId("home-card");
  await expect(cards.first()).toBeVisible();
  const titles = await cards.allTextContents();
  const real = titles.findIndex((t) => t.includes(HOME.title));
  const sample = titles.findIndex((t) => t.includes(SAMPLE.title));
  expect(real).toBeGreaterThanOrEqual(0);
  expect(sample).toBeGreaterThan(real);
  await expect(cards.nth(sample).getByTestId("home-sample")).toBeVisible();
  await expect(cards.nth(real).getByTestId("home-sample")).toHaveCount(0);
  await expect(cards.nth(real)).toContainText("4 000 сом / ночь");
  // A home on moderation is not on the site.
  await expect(page.getByText(PENDING.title)).toHaveCount(0);

  // From six guests: the yurt for four goes, the sample for six stays.
  await page.getByTestId("homes-guests").selectOption("6");
  await expect(page).toHaveURL(/guests=6/);
  await expect(cards.filter({ hasText: HOME.title })).toHaveCount(0);
  await expect(cards.filter({ hasText: SAMPLE.title })).toHaveCount(1);
  // Guest houses only: the one on moderation is not on the site — nothing.
  await page.getByTestId("homes-kind-guest_house").click();
  await expect(page).toHaveURL(/kind=guest_house/);
  await expect(page.getByTestId("homes-empty")).toBeVisible();

  // The address alone brings the filter back.
  await open(page, "/nomad-homes?kind=yurt&price=3000");
  await expect(page.getByTestId("homes-kind-yurt")).toHaveAttribute("aria-pressed", "true");
  await expect(cards.filter({ hasText: SAMPLE.title })).toHaveCount(1);
  await expect(cards.filter({ hasText: HOME.title })).toHaveCount(0);
});

test("a sample takes no requests", async ({ page }) => {
  setFlag("all");
  await open(page, `/nomad-homes/${SAMPLE.slug}`);
  await expect(page.getByTestId("home-sample-note")).toBeVisible();
  await expect(page.getByTestId("home-request-closed")).toContainText("Это пример дома");
  await expect(page.getByTestId("home-request-submit")).toHaveCount(0);
});

test("a request: the nights, sign in, sent; accepted — the address; cancelled", async ({
  page,
}) => {
  setFlag("all");
  const checkIn = day(20);
  const checkOut = day(23);
  await open(page, `/nomad-homes/${HOME.slug}`);
  await expect(page.getByTestId("home-title")).toHaveText(HOME.title);
  await expect(page.getByTestId("home-amenities")).toContainText("Баня");
  await expect(page.getByTestId("home-host")).toContainText("Чок-Тал Стей");
  // The address is the guest's once the request is accepted.
  await expect(page.getByText("ул. Береговая, 7")).toHaveCount(0);

  await page.getByTestId("home-request-submit").click();
  await expect(page.getByText("Выберите дни заезда и выезда")).toBeVisible();
  await pickDay(page, checkIn);
  await pickDay(page, checkOut);
  await expect(page.getByTestId("home-total")).toContainText("12 000 сом");
  await expect(page.getByTestId("home-total")).toContainText("3 ночи");
  await page.getByRole("button", { name: "Больше гостей" }).click();
  await expect(page.getByTestId("home-guests")).toHaveText("3");
  await page.locator("#hr-comment").fill("Приедем к вечеру");

  // A guest is asked to sign in; what they picked waits.
  await page.getByTestId("home-request-submit").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "Войти" })).toHaveAttribute(
    "href",
    new RegExp(`/login\\?redirect=.*${HOME.slug}`),
  );
  await signIn(page, GUEST.email);
  await open(page, `/nomad-homes/${HOME.slug}`);
  await expect(page.getByTestId("home-total")).toContainText("12 000 сом");
  await expect(page.getByTestId("home-guests")).toHaveText("3");
  await expect(page.locator("#hr-comment")).toHaveValue("Приедем к вечеру");
  await expect(page.locator("#hr-name")).toHaveValue(/Айжан/);
  await page.getByTestId("home-request-submit").click();
  await expect(page.getByText("Укажите телефон: от 7 до 15 цифр")).toBeVisible();
  await page.locator("#hr-phone").fill("+996 555 123 456");
  await page.getByTestId("home-request-submit").click();
  await expect(page.getByTestId("home-request-sent")).toBeVisible();
  expect(
    sql(`select status || ' ' || nights || ' ' || guests || ' ' || total || ' ' || coalesce(comment, '')
      from public.nomad_home_requests where home_id = '${HOME.id}' and user_id = '${GUEST.id}'`),
  ).toBe("new 3 3 12000 Приедем к вечеру");

  await page.getByTestId("home-request-sent").getByRole("link").click();
  await expect(page).toHaveURL(/\/account\/bookings\?tab=homes/);
  const card = page.getByTestId("my-home-request");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("my-home-request-status")).toHaveText("Ждёт ответа");
  await expect(card.getByTestId("my-home-request-contacts")).toHaveCount(0);

  // The host accepts: the address and WhatsApp.
  const request = sql(`select id from public.nomad_home_requests
    where home_id = '${HOME.id}' and user_id = '${GUEST.id}'`);
  const answer = await rpcAs(HOST.email, "host_answer_home_request", {
    p_id: request,
    p_status: "accepted",
    p_message: "Ждём, баня будет натоплена",
  });
  expect(answer.status, JSON.stringify(answer.body)).toBeLessThan(300);
  await page.reload();
  await expect(card.getByTestId("my-home-request-status")).toHaveText("Принята");
  await expect(card.getByTestId("my-home-request-message")).toContainText("баня будет натоплена");
  const contacts = card.getByTestId("my-home-request-contacts");
  await expect(contacts).toContainText("ул. Береговая, 7");
  await expect(contacts.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute(
    "href",
    /wa\.me\/996555700501/,
  );

  // Cancelled before the check-in.
  await card.getByTestId("my-home-request-cancel").click();
  await page.getByTestId("my-home-request-cancel-confirm").click();
  await expect(card.getByTestId("my-home-request-status")).toHaveText("Отменена");
  expect(
    sql(
      `select status || ' ' || cancelled_by from public.nomad_home_requests where id = '${request}'`,
    ),
  ).toBe("cancelled guest");
  await signOut(page);
});

test("after a stay: the guest's review on the home's page", async ({ page }) => {
  setFlag("all");
  pastStay(GUEST.id, "Айжан Гость", 3);
  await signIn(page, GUEST.email);
  await open(page, "/account/bookings?tab=homes");
  const card = page.getByTestId("my-home-request").filter({ hasText: "Принята" });
  await card.getByTestId("my-home-request-review").click();
  const form = page.getByTestId("home-review-form");
  await form.getByRole("radio", { name: /^5 — / }).click();
  await form.locator("textarea").fill("Юрта тёплая, вид на озеро, хозяева очень приветливые.");
  await form.getByRole("button", { name: "Опубликовать" }).click();
  await expect(page.getByText("Отзыв опубликован")).toBeVisible();
  await expect(card.getByTestId("my-home-review")).toContainText("Юрта тёплая");

  await open(page, `/nomad-homes/${HOME.slug}`);
  const review = page.getByTestId("home-review").filter({ hasText: "Юрта тёплая" });
  await expect(review).toHaveCount(1);
  await expect(review).toContainText("Айжан");
  expect(
    sql(`select rating_count || ' ' || rating_avg from public.nomad_homes where id = '${HOME.id}'`),
  ).toBe("1 5.0");
  await signOut(page);
});

test("a review reported, hidden in /admin/homes; an application and a home decided", async ({
  page,
}) => {
  setFlag("all");
  // Another guest's review, reported by our guest.
  const stay = pastStay(OTHER.id, "Эрмек", 5);
  sql(`insert into public.nomad_home_reviews (request_id, home_id, user_id, rating, text)
    values ('${stay}', '${HOME.id}', '${OTHER.id}', 1, 'Купите у нас дешёвые туры, пишите в директ!!!')`);
  await signIn(page, GUEST.email);
  await open(page, `/nomad-homes/${HOME.slug}`);
  const spam = page.getByTestId("home-review").filter({ hasText: "дешёвые туры" });
  await spam.getByRole("button", { name: "Пожаловаться на отзыв" }).click();
  const report = page.getByTestId("home-report-form");
  await report.getByRole("radio", { name: "Спам или реклама" }).click();
  await report.getByRole("button", { name: "Отправить жалобу" }).click();
  await expect(
    page.getByRole("heading", { name: "Спасибо: модератор проверит отзыв." }),
  ).toBeVisible();
  await signOut(page);

  // A host's application waits too.
  sql(`insert into public.nomad_home_applications (user_id, organizer_id, region_id, place, about, whatsapp, photos)
    values ('${OTHER.id}', '${OTHER_ORG}', '${CHUY}', 'Кызарт', 'Гостевой дом у перевала, принимаем всадников.',
      '996555700502', array['/demo/kyrgyzstan.jpg'])`);

  await signIn(page, ADMIN);
  await open(page, "/admin");
  await expect(page.getByRole("link", { name: /Дом кочевника/ }).first()).toBeVisible();
  await open(page, "/admin/homes");
  await expect(
    page.getByRole("heading", { name: "Дом кочевника", exact: true }).first(),
  ).toBeVisible();

  // «Хозяева: заявки»: approved.
  const application = page.getByTestId("admin-home-application").filter({ hasText: "Кызарт" });
  await expect(application).toContainText("Гостевой дом у перевала");
  await application.getByRole("button", { name: "Одобрить" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Одобрить" }).click();
  await expect(page.getByText("«Эрмек Тур»: заявка одобрена")).toBeVisible();
  expect(
    sql(`select status from public.nomad_home_applications where user_id = '${OTHER.id}'`),
  ).toBe("approved");

  // «Дома»: a rejection needs a reason; then published.
  await page.getByRole("tab", { name: /Дома/ }).click();
  await expect(page).toHaveURL(/tab=homes/);
  const home = page.getByTestId("admin-home").filter({ hasText: PENDING.title });
  await expect(home).toContainText("3 500 сом");
  await home.getByRole("button", { name: "Отклонить" }).click();
  const decision = page.getByRole("dialog");
  await decision.getByRole("button", { name: "Отклонить" }).click();
  await expect(decision.getByText("Укажите причину")).toBeVisible();
  await decision.getByRole("button", { name: "Отмена" }).click();
  await home.getByRole("button", { name: "Одобрить" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Одобрить" }).click();
  await expect(page.getByText(`«${PENDING.title}» опубликован`)).toBeVisible();
  expect(
    sql(`select status || ' ' || is_active from public.nomad_homes where id = '${PENDING.id}'`),
  ).toBe("published true");

  // «Заявки гостей»: to look at.
  await page.getByRole("tab", { name: "Заявки гостей" }).click();
  await page.getByRole("button", { name: "Все", exact: true }).click();
  await expect(page.getByTestId("admin-home-request").first()).toContainText(HOME.title);

  // «Жалобы на отзывы»: the review hidden, gone from the page.
  await page.getByRole("tab", { name: /Жалобы на отзывы/ }).click();
  const reported = page.getByTestId("admin-home-report").filter({ hasText: "дешёвые туры" });
  await expect(reported).toContainText("Спам или реклама");
  await reported.getByRole("button", { name: "Скрыть отзыв" }).click();
  await page.getByTestId("admin-home-hide-confirm").click();
  await expect(page.getByText("Отзыв скрыт")).toBeVisible();
  expect(
    sql(`select v.status || ' ' || r.status from public.nomad_home_reviews v
      join public.nomad_home_review_reports r on r.review_id = v.id where v.request_id = '${stay}'`),
  ).toBe("hidden resolved");
  expect(
    sql(`select count(*) from public.admin_audit_log where action = 'homes.review.hide' and entity_id = (
      select id from public.nomad_home_reviews where request_id = '${stay}')`),
  ).toBe("1");
  await signOut(page);

  await open(page, `/nomad-homes/${HOME.slug}`);
  await expect(page.getByTestId("home-review").filter({ hasText: "Юрта тёплая" })).toHaveCount(1);
  await expect(page.getByText("дешёвые туры")).toHaveCount(0);
});

test.describe("phone", () => {
  test.use(IPHONE);

  test("the request is a button at the bottom; the menu has the section", async ({ page }) => {
    setFlag("all");
    await open(page, `/nomad-homes/${HOME.slug}`);
    const bar = page.getByTestId("home-request-bar");
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("4 000 сом / ночь");
    await bar.getByRole("button").click();
    await expect(page.getByTestId("home-request-form")).toBeInViewport();
    await expect(bar).toHaveCount(0);

    await open(page, "/nomad-homes");
    await page.getByRole("button", { name: "Открыть меню" }).click();
    await expect(page.getByTestId("menu-homes")).toHaveAttribute("href", "/nomad-homes");
  });
});
