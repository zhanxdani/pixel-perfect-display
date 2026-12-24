import { expect, test, type Page } from "@playwright/test";
import {
  PASSWORD,
  bishkekDay as day,
  expectNoSideScroll,
  open,
  rpcAs,
  signIn,
  sql,
  setFlag,
} from "./support/helpers";

// «Отели» for the guest (docs/hotels-plan.md, О5), behind the flag `hotels`.
// Closed, the section is nowhere to be seen. Open: the dates hide a property
// whose places are taken; the sum on the page is the database's; what a guest
// filled in waits for them through the sign-in; without a confirmed email they
// are asked to confirm it; the address and the WhatsApp come with an accepted
// request only; a request is cancelled, a stay is reviewed. On a 375 px phone
// nothing sticks out of the screen.

const id = (n: number) => `e9d00000-0000-0000-0000-0000000000${n}`;
const GUEST = { id: id(61), email: "hotels-visitor@e2e.kg" };
const FRESH = { id: id(62), email: "hotels-unconfirmed@e2e.kg" };
const HOST = id(63);
const LAKE = { id: id(64), unit: id(65), slug: "e2e-yurty-u-ozera", title: "Юрты у озера Э2Э" };
const TOWN = { id: id(66), unit: id(67), slug: "e2e-dom-v-gorode", title: "Дом в городе Э2Э" };
// The owner put the dear room first; the bed is priced per person, the cabin asks for three nights.
const HOSTEL = { id: id(68), slug: "e2e-hostel-u-parka", title: "Хостел у парка Э2Э" };
const SUITE = id(69);
const BED = id(70);
const CABIN = id(71);
const CHUY = "e1000000-0000-0000-0000-000000000001";
const ADDRESS = "ул. Озёрная, 7";
const HOTELS = `'${LAKE.id}', '${TOWN.id}', '${HOSTEL.id}'`;

function clean() {
  sql(`
    delete from public.telegram_shop_notifications where kind like 'hotel_%';
    delete from public.hotel_reviews where hotel_id in (${HOTELS});
    delete from public.hotel_requests where hotel_id in (${HOTELS});
    delete from public.hotels where id in (${HOTELS});
    delete from public.hotel_hosts where id = '${HOST}';
    delete from auth.users where id in ('${GUEST.id}', '${FRESH.id}');
  `);
}

const answer = (accept: boolean) => {
  const request = sql(`select id from public.hotel_requests where user_id = '${GUEST.id}'
    and status = 'new' order by created_at desc limit 1`);
  return rpcAs("admin@e2e.kg", "host_answer_hotel_request", {
    p_id: request,
    p_status: accept ? "accepted" : "rejected",
    p_message: accept ? "Ждём вас" : "Мест нет",
  });
};

const result = (page: Page, title: string) =>
  page.getByTestId("hotel-result").filter({ hasText: title });
const form = (page: Page) => page.getByTestId("hotel-request-form");
const unit = (page: Page, title: string) =>
  page.getByTestId("hotel-unit").filter({ hasText: title });
const newRequests = () =>
  sql(
    `select count(*) from public.hotel_requests where user_id = '${GUEST.id}' and status = 'new'`,
  );
const dates = (from: number, to: number) => `in=${day(from)}&out=${day(to)}`;
/** «16 000»: the site groups the digits with a space that does not break. */
const sum = (n: number) => new RegExp(String(n).replace(/\B(?=(\d{3})+$)/g, "\\s?"));

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  clean();
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${GUEST.id}', '${GUEST.email}', '${PASSWORD}', '{"name": "Анна"}', now(), now() - interval '30 days'),
      ('${FRESH.id}', '${FRESH.email}', '${PASSWORD}', '{"name": "Олег"}', now(), now());
    update public.profiles set username = 'hotels_visitor' where id = '${GUEST.id}';
    insert into public.hotel_hosts (id, name, whatsapp, is_active) values ('${HOST}', 'Айбек', '996555300601', true);
    insert into public.hotels (id, host_id, kind, title, title_en, slug, description, region_id, place, address, lat, lng,
        photos, amenities, status, is_active, published_at) values
      ('${LAKE.id}', '${HOST}', 'yurts', '${LAKE.title}', 'Yurts by the lake E2E', '${LAKE.slug}', 'Пять юрт на берегу.',
        '${CHUY}', 'Сон-Куль', '${ADDRESS}', 41.83712, 75.12345,
        array['/demo/kyrgyzstan.jpg', '/demo/kyrgyzstan.jpg?2', '/demo/kyrgyzstan.jpg?3'], array['bonfire'],
        'published', true, now()),
      ('${TOWN.id}', '${HOST}', 'house', '${TOWN.title}', null, '${TOWN.slug}', 'Дом целиком.',
        '${CHUY}', 'Бишкек', 'ул. Тихая, 1', null, null,
        array['/demo/kyrgyzstan.jpg', '/demo/kyrgyzstan.jpg?2', '/demo/kyrgyzstan.jpg?3'], '{}',
        'published', true, now()),
      ('${HOSTEL.id}', '${HOST}', 'hostel', '${HOSTEL.title}', null, '${HOSTEL.slug}', 'Хостел рядом с парком.',
        '${CHUY}', 'Бишкек', 'ул. Парковая, 2', null, null,
        array['/demo/kyrgyzstan.jpg', '/demo/kyrgyzstan.jpg?2', '/demo/kyrgyzstan.jpg?3'], '{}',
        'published', true, now());
    insert into public.hotel_units (id, hotel_id, kind, title, quantity, max_guests, price, price_basis, meals) values
      ('${LAKE.unit}', '${LAKE.id}', 'yurt', 'Юрта на четверых', 3, 4, 4000, 'unit', 'breakfast'),
      ('${TOWN.unit}', '${TOWN.id}', 'house', 'Весь дом', 1, 6, 9000, 'unit', 'none');
    insert into public.hotel_units (id, hotel_id, kind, title, quantity, max_guests, price, price_basis, meals, min_nights, sort_order) values
      ('${SUITE}', '${HOSTEL.id}', 'room', 'Люкс', 2, 2, 7000, 'unit', 'none', 1, 0),
      ('${BED}', '${HOSTEL.id}', 'bed', 'Кровать', 8, 1, 1000, 'person', 'none', 1, 1),
      ('${CABIN}', '${HOSTEL.id}', 'house', 'Домик', 1, 4, 3000, 'unit', 'none', 3, 2);
    insert into public.hotel_unit_prices (unit_id, starts_on, ends_on, price)
      values ('${LAKE.unit}', '${day(21)}', '${day(21)}', 5000);
    insert into public.hotel_unit_blocks (unit_id, day, quantity) values ('${TOWN.unit}', '${day(21)}', 1);
  `);
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test.afterAll(() => {
  setFlag("hotels", "off");
  clean();
});

test("closed: the page says so, nothing on the site leads to it, search does not see it", async ({
  page,
}) => {
  setFlag("hotels", "off");
  await open(page, "/hotels");
  await expect(page.getByTestId("hotels-closed")).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await expect(result(page, LAKE.title)).toHaveCount(0);
  await open(page, "/");
  await expect(page.locator('a[href="/hotels"]')).toHaveCount(0);
  const map = await (await page.request.get("/sitemap-hotels.xml")).text();
  expect(map).toContain("<urlset");
  expect(map).not.toContain(LAKE.slug);
  const index = await (await page.request.get("/sitemap.xml")).text();
  expect(index).toContain("<sitemapindex");
  expect(index).not.toContain("sitemap-hotels");
  await open(page, "/delete-account");
  await expect(page.getByRole("main")).not.toContainText("жиль");
  // The same with an account.
  await signIn(page, GUEST.email);
  await open(page, "/");
  await expect(page.locator('a[href^="/hotels"]')).toHaveCount(0);
  await open(page, "/account/bookings");
  await expect(page.getByTestId("requests-tab-gear")).toBeVisible();
  await expect(page.getByTestId("requests-tab-hotels")).toHaveCount(0);
});

test("the list: from a night's price; the dates hide what is taken and give the whole sum", async ({
  page,
}) => {
  setFlag("hotels", "all");
  await open(page, "/hotels");
  await expect(result(page, LAKE.title)).toContainText(sum(4000));
  await expect(result(page, TOWN.title)).toContainText(sum(9000));

  // One of the two nights in town is closed; one night at the lake costs more.
  await open(page, `/hotels?${dates(20, 22)}&guests=5`);
  await expect(result(page, LAKE.title)).toContainText(sum(18_000));
  await expect(result(page, TOWN.title)).toHaveCount(0);

  // The filters live in the address.
  await page.getByRole("button", { name: "Дом целиком" }).click();
  await expect(page).toHaveURL(/kind=house/);
  await expect(result(page, LAKE.title)).toHaveCount(0);
  await expect(page.getByTestId("hotels-empty")).toBeVisible();

  // A property opened from the filtered list leads back to the same list.
  await open(page, `/hotels?${dates(20, 22)}&guests=5&kind=yurts`);
  await result(page, LAKE.title).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText(LAKE.title);
  await page.getByRole("link", { name: "Все отели" }).click();
  await expect(page).toHaveURL(/kind=yurts/);
});

test("quick taps on the guests all count, and the page stays in its place", async ({ page }) => {
  await open(page, "/hotels");
  await expect(result(page, LAKE.title)).toBeVisible();
  // A slow phone: every answer takes two seconds.
  await page.route("**/rpc/get_hotels", async (route) => {
    await new Promise((done) => setTimeout(done, 2000));
    await route.continue();
  });
  const more = page.getByRole("button", { name: "Больше гостей" });
  for (const n of [2, 3, 4, 5]) {
    await more.click();
    await expect(page.getByTestId("hotels-guests")).toHaveText(String(n), { timeout: 700 });
  }
  await expect(result(page, LAKE.title)).toBeVisible();
  await expect(page).toHaveURL(/guests=5/);
});

test("an old or a broken address opens the plain list", async ({ page }) => {
  await open(page, "/hotels?in=2020-01-01&out=2020-01-03&region=xyz&guests=abc&max=1");
  await expect(result(page, LAKE.title)).toContainText(sum(4000));
  await expect(page.locator("#hotels-in")).toHaveValue("");
  await expect(page.getByTestId("hotels-guests")).toHaveText("1");
  await open(page, `/hotels/${LAKE.slug}?in=2020-01-01&out=2020-01-03`);
  await expect(page.locator("#hotel-in")).toHaveValue("");
  await expect(form(page).getByTestId("hotel-total")).toContainText("Выберите даты");
  // A link from an advertisement is the same page for search.
  await open(page, "/hotels?utm_source=e2e");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index/);
});

test("the page opens with the place the list has offered, and says why another does not fit", async ({
  page,
}) => {
  await open(page, `/hotels?${dates(20, 22)}&guests=3`);
  await expect(result(page, HOSTEL.title)).toContainText(sum(6000));
  await expect(result(page, HOSTEL.title)).toContainText("Кровать");
  await result(page, HOSTEL.title).click();
  await expect(form(page).getByLabel("Место")).toHaveValue(BED);
  await expect(form(page).getByTestId("hotel-total")).toContainText(sum(6000));
  await expect(form(page).getByTestId("hotel-total")).toContainText("3 человека");

  // Two nights where the owner takes guests for three: free, but not for them.
  await expect(unit(page, "Домик")).toContainText("Здесь минимум 3 ночи");
  await expect(unit(page, "Домик")).not.toContainText("мест нет");
  await form(page).getByLabel("Место").selectOption(CABIN);
  await expect(form(page).getByTestId("hotel-total")).toContainText("Здесь минимум 3 ночи");

  // Out of the season it is closed, not full.
  const month = (n: number) => Number(day(n).slice(5, 7));
  sql(`update public.hotels set season_months = array(select m from generate_series(1, 12) m
    where m not in (${month(20)}, ${month(21)}))::smallint[] where id = '${HOSTEL.id}'`);
  await open(page, `/hotels/${HOSTEL.slug}?${dates(20, 22)}`);
  await expect(unit(page, "Кровать")).toContainText("В эти даты закрыто");
  await expect(page.getByTestId("hotel-season")).toBeVisible();
  sql(
    `update public.hotels set season_months = '{1,2,3,4,5,6,7,8,9,10,11,12}' where id = '${HOSTEL.id}'`,
  );

  // The place of the site's list is not said twice when the owner wrote the same name.
  const place = page.getByTestId("hotel-where");
  const locate = (name: string) =>
    sql(`update public.hotels set location_id = (select id from public.locations where name_ru = '${name}' limit 1)
      where id = '${HOSTEL.id}'`);
  locate("Бишкек");
  await open(page, `/hotels/${HOSTEL.slug}`);
  await expect(place).toHaveText(/^Бишкек, /);
  locate("Ала-Арча");
  await open(page, `/hotels/${HOSTEL.slug}`);
  await expect(place).toHaveText(/^Ала-Арча · Бишкек, /);
  // «Чуй» is in the region's name too, and still says more than the region does.
  sql(
    `insert into public.locations (region_id, name_ru, name_en, slug) values ('${CHUY}', 'Чуй', 'Chuy', 'e2e-chuy')`,
  );
  locate("Чуй");
  await open(page, `/hotels/${HOSTEL.slug}`);
  await expect(place).toHaveText(/^Чуй · Бишкек, Чуйская/);
  sql(`update public.hotels set location_id = null where id = '${HOSTEL.id}';
    delete from public.locations where slug = 'e2e-chuy'`);
});

test("open: the menus, the home page, the catalog and search lead to it", async ({ page }) => {
  await open(page, "/");
  await expect(page.getByTestId("home-hotels").getByTestId("hotel-result").first()).toBeVisible();
  await expect(page.getByRole("banner").getByRole("link", { name: "Отели" })).toHaveAttribute(
    "href",
    "/hotels",
  );
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Отели" })).toHaveAttribute(
    "href",
    "/hotels",
  );
  await open(page, "/tours");
  await expect(page.getByTestId("catalog-hotels").first()).toHaveAttribute("href", "/hotels");
  await open(page, "/delete-account");
  await expect(page.getByRole("main")).toContainText("Жильё держит аккаунт");
  await expect(page.getByRole("region", { name: "Что остаётся и сколько хранится" })).toContainText(
    "заявки на жильё остаются у владельца без вашего имени",
  );

  const map = await (await page.request.get("/sitemap-hotels.xml")).text();
  expect(map).toContain(`/hotels/${LAKE.slug}</loc>`);
  // Written in Russian and in English: the Kyrgyz page is not for search.
  expect(map).toContain(`/en/hotels/${LAKE.slug}</loc>`);
  expect(map).not.toContain(`/ky/hotels/${LAKE.slug}</loc>`);
  expect(await (await page.request.get("/sitemap.xml")).text()).toContain("sitemap-hotels.xml");
  await open(page, `/hotels/${LAKE.slug}`);
  const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(ld.join()).toContain("LodgingBusiness");
  expect(ld.join()).not.toContain(ADDRESS);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^index/);
  // With dates and filters the list is a search of its own: not for the robots.
  await open(page, "/hotels?kind=yurts");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /^noindex/);
});

test("a guest: the sum is the database's, what is filled in waits through the sign-in", async ({
  page,
}) => {
  await open(page, `/hotels/${LAKE.slug}?${dates(20, 22)}&guests=5`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(LAKE.title);
  // Neither the address nor the owner's number is on the page or in its data: what
  // the server sends, before the page's scripts take their data out of it.
  const html = await (await page.request.get(`/hotels/${LAKE.slug}?${dates(20, 22)}`)).text();
  expect(html).toContain("night_prices");
  expect(html).not.toContain(ADDRESS);
  expect(html).not.toContain("996555300601");

  await expect(form(page).getByTestId("hotel-total")).toContainText(sum(18_000));
  // The two nights cost differently: the page says how the sum came about.
  await expect(form(page).getByTestId("hotel-total")).toContainText(sum(5000));
  await form(page).getByLabel("Комментарий").fill("Приедем вечером");
  await form(page).getByRole("button", { name: "Оставить заявку" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // The letter that confirms a new account opens another tab: the form waits there too.
  const tab = await page.context().newPage();
  await open(tab, `/hotels/${LAKE.slug}?${dates(20, 22)}&guests=5`);
  await expect(form(tab).getByLabel("Комментарий")).toHaveValue("Приедем вечером");
  await tab.close();
  await page.getByRole("dialog").getByRole("link", { name: "Войти" }).click();
  await page.getByLabel("Email").fill(GUEST.email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.locator('form button[type="submit"]').click();

  await expect(page).toHaveURL(new RegExp(`/hotels/${LAKE.slug}`));
  await expect(form(page).getByLabel("Комментарий")).toHaveValue("Приедем вечером");
  await expect(form(page).getByTestId("hotel-total")).toContainText(sum(18_000));
  await form(page).getByLabel("Имя").fill("Анна");
  await form(page).getByLabel("Телефон").fill("+996 555 300 602");
  await form(page).getByRole("button", { name: "Отправить заявку" }).click();
  await expect(page.getByTestId("hotel-request-sent")).toBeFocused();
  expect(
    sql(`select total || ' ' || quantity || ' ' || guests || ' ' || comment from public.hotel_requests
      where user_id = '${GUEST.id}'`),
  ).toBe("18000 2 5 Приедем вечером");
});

test("the address and the WhatsApp come with the acceptance; then the guest cancels", async ({
  page,
}) => {
  await signIn(page, GUEST.email);
  await open(page, "/account/bookings?tab=hotels");
  const card = page.getByTestId("my-hotel-request").filter({ hasText: LAKE.title });
  await expect(card).toBeVisible();
  await expect(card).not.toContainText(ADDRESS);

  const res = await answer(true);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  await page.reload();
  await expect(card).toContainText(ADDRESS);
  await expect(card.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute(
    "href",
    /996555300601/,
  );

  await card.getByRole("button", { name: "Отменить" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Отменить заявку" }).click();
  await expect(card).not.toContainText(ADDRESS);
  expect(
    sql(
      `select status || ' ' || cancelled_by from public.hotel_requests where user_id = '${GUEST.id}'`,
    ),
  ).toBe("cancelled guest");
});

test("what is in the date fields is what is asked for", async ({ page }) => {
  await signIn(page, GUEST.email);
  await open(page, `/hotels/${LAKE.slug}?${dates(20, 22)}&guests=2`);
  const total = form(page).getByTestId("hotel-total");
  await expect(total).toContainText(sum(9000));
  await form(page).getByLabel("Имя").fill("Анна");
  await form(page).getByLabel("Телефон").fill("+996 555 300 602");
  // The check-out is empty: the sum of the former dates is gone, nothing is sent.
  await page.locator("#hotel-out").fill("");
  await expect(total).not.toContainText(sum(9000));
  await form(page).getByRole("button", { name: "Отправить заявку" }).click();
  await expect(form(page).getByRole("alert")).toContainText("Выберите даты");
  // Forty nights: more than a request can be for.
  await page.locator("#hotel-out").fill(day(60));
  await expect(form(page)).toContainText("не больше 30 ночей");
  await expect(total).not.toContainText(sum(9000));
  await form(page).getByRole("button", { name: "Отправить заявку" }).click();
  expect(newRequests()).toBe("0");
  await page.locator("#hotel-out").fill(day(23));
  await expect(total).toContainText(sum(13_000));
});

test("after a request another place can be asked for; the same one is refused in English too", async ({
  page,
}) => {
  await signIn(page, GUEST.email);
  await open(page, `/hotels/${HOSTEL.slug}?${dates(40, 41)}&guests=2`);
  await expect(form(page).getByTestId("hotel-total")).toContainText(sum(2000));
  await form(page).getByLabel("Имя").fill("Анна");
  await form(page).getByLabel("Телефон").fill("+996 555 300 602");
  await form(page).getByRole("button", { name: "Отправить заявку" }).click();
  await expect(page.getByTestId("hotel-request-sent")).toBeFocused();
  await unit(page, "Люкс").getByRole("button", { name: "Выбрать" }).click();
  await expect(form(page).getByTestId("hotel-total")).toContainText(sum(7000));
  expect(newRequests()).toBe("1");

  await open(page, `/en/hotels/${HOSTEL.slug}?${dates(40, 41)}&guests=2`);
  await form(page).getByLabel("Name").fill("Anna");
  await form(page).getByLabel("Phone").fill("+996 555 300 602");
  await form(page).getByRole("button", { name: "Send the request" }).click();
  await expect(form(page).getByRole("alert")).toContainText(
    "already have a request for this place",
  );
  expect(newRequests()).toBe("1");
});

test("the price changed meanwhile: the new sum is shown before anything is sent", async ({
  page,
}) => {
  await signIn(page, GUEST.email);
  await open(page, `/hotels/${LAKE.slug}?${dates(30, 31)}&guests=2`);
  await expect(form(page).getByTestId("hotel-total")).toContainText(sum(4000));
  sql(`update public.hotel_units set price = 4500 where id = '${LAKE.unit}'`);
  await form(page).getByLabel("Имя").fill("Анна");
  await form(page).getByLabel("Телефон").fill("+996 555 300 602");
  await form(page).getByRole("button", { name: "Отправить заявку" }).click();
  await expect(form(page).getByRole("alert")).toContainText(sum(4500));
  await expect(form(page).getByTestId("hotel-total")).toContainText(sum(4500));
  sql(`update public.hotel_units set price = 4000 where id = '${LAKE.unit}'`);
});

test("without a confirmed email: asked to confirm it, nothing is sent", async ({ page }) => {
  // The sign-in with a password needs a confirmed email; the session of an account
  // that has none (a changed address) says so itself.
  await signIn(page, FRESH.email);
  sql(`update auth.users set email_confirmed_at = null where id = '${FRESH.id}'`);
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage).filter((k) => /^sb-.*-auth-token$/.test(k))) {
      const session = JSON.parse(localStorage.getItem(key)!) as { user: Record<string, unknown> };
      delete session.user["email_confirmed_at"];
      delete session.user["confirmed_at"];
      localStorage.setItem(key, JSON.stringify(session));
    }
  });
  await open(page, `/hotels/${LAKE.slug}?${dates(30, 32)}&guests=2`);
  await expect(form(page)).toContainText(FRESH.email);
  await expect(form(page).getByRole("button", { name: "Отправить заявку" })).toHaveCount(0);
});

test("a review after the stay is on the property's page", async ({ page }) => {
  sql(`insert into public.hotel_requests (hotel_id, unit_id, user_id, hotel_title, unit_title, price_basis, meals,
      check_in, check_out, nights, quantity, guests, name, phone, night_prices, total, status)
    values ('${LAKE.id}', '${LAKE.unit}', '${GUEST.id}', '${LAKE.title}', 'Юрта на четверых', 'unit', 'breakfast',
      '${day(-3)}', '${day(-1)}', 2, 1, 2, 'Анна', '+996555300602', '{4000,4000}', 8000, 'accepted')`);
  await signIn(page, GUEST.email);
  await open(page, "/account/bookings?tab=hotels");
  await page.getByRole("button", { name: "Оставить отзыв" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /5/ }).click();
  await dialog.getByRole("textbox").fill("Тихо, чисто, вкусный завтрак у озера.");
  await dialog.getByRole("button", { name: "Отправить" }).click();
  await expect(dialog).toBeHidden();
  await open(page, `/hotels/${LAKE.slug}`);
  await expect(page.getByTestId("hotel-reviews")).toContainText("вкусный завтрак");
});

test("the author edits a review for seven days", async ({ page }) => {
  await signIn(page, GUEST.email);
  await open(page, "/account/bookings?tab=hotels");
  const edit = page.getByRole("button", { name: "Изменить отзыв" });
  await edit.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: /5/ })).toBeChecked();
  // The word under the stars is of the rating left, not of the star the focus is on.
  await expect(dialog.getByText("Отлично", { exact: true })).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveValue("Тихо, чисто, вкусный завтрак у озера.");
  await dialog.getByRole("radio", { name: /4/ }).click();
  await dialog.getByRole("textbox").fill("Тихо и чисто, но ночью в юрте холодно.");
  await dialog.getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("main")).toContainText("ночью в юрте холодно");
  expect(
    sql(`select rating || ' ' || text from public.hotel_reviews where hotel_id = '${LAKE.id}'`),
  ).toBe("4 Тихо и чисто, но ночью в юрте холодно.");
  await open(page, `/hotels/${LAKE.slug}`);
  await expect(page.getByTestId("hotel-reviews")).toContainText("ночью в юрте холодно");

  sql(`update public.hotel_reviews set created_at = now() - interval '8 days'
    where hotel_id = '${LAKE.id}'`);
  await open(page, "/account/bookings?tab=hotels");
  await expect(page.getByRole("main")).toContainText("ночью в юрте холодно");
  await expect(edit).toHaveCount(0);
});

test("a signed-in visitor reports a review; a guest does not see the button", async ({ page }) => {
  await open(page, `/hotels/${LAKE.slug}`);
  const reviews = page.getByTestId("hotel-reviews");
  await expect(reviews).toContainText("ночью в юрте холодно");
  await expect(reviews.getByRole("button", { name: "Пожаловаться" })).toHaveCount(0);

  // The test before the review has left this account without a confirmed email.
  sql(`update auth.users set email_confirmed_at = now() where id = '${FRESH.id}'`);
  await signIn(page, FRESH.email);
  await open(page, `/hotels/${LAKE.slug}`);
  await reviews.getByRole("button", { name: "Пожаловаться" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: "Другое" }).click();
  await dialog.getByRole("button", { name: "Отправить жалобу" }).click();
  await expect(dialog).toContainText("Опишите, что не так");
  await dialog.getByRole("textbox").fill("Это писал конкурент");
  await dialog.getByRole("button", { name: "Отправить жалобу" }).click();
  await expect(dialog).toContainText("Спасибо");
  await dialog.getByRole("button", { name: "Закрыть" }).first().click();
  await expect(reviews.getByRole("button", { name: "Жалоба отправлена" })).toBeDisabled();
  expect(
    sql(`select r.reason || ' ' || r.comment from public.hotel_review_reports r
      join public.hotel_reviews v on v.id = r.review_id where v.hotel_id = '${LAKE.id}'`),
  ).toBe("other Это писал конкурент");
});

test("every photo of a place opens in full", async ({ page }) => {
  sql(`update public.hotel_units
    set photos = array['/demo/kyrgyzstan.jpg?u1', '/demo/kyrgyzstan.jpg?u2', '/demo/kyrgyzstan.jpg?u3']
    where id = '${LAKE.unit}'`);
  await open(page, `/hotels/${LAKE.slug}`);
  await unit(page, "Юрта на четверых").getByRole("button", { name: /фото/i }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByRole("img")).toHaveAttribute("src", /u1/);
  await expect(viewer).toContainText("1 / 3");
  await viewer.getByRole("button", { name: "Вперёд" }).click();
  await expect(viewer.getByRole("img")).toHaveAttribute("src", /u2/);
  await page.keyboard.press("ArrowRight");
  await expect(viewer.getByRole("img")).toHaveAttribute("src", /u3/);
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
});

test("the switches cannot be read: the open section stays open", async ({ page }) => {
  let failed = 0;
  const fail = () =>
    page.route("**/rest/v1/rpc/get_site_flags*", (route) => {
      failed++;
      return route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
    });
  const closed = page.getByTestId("hotels-closed");

  // From the first read: the page keeps what the server has drawn it with.
  await fail();
  await page.goto("/hotels");
  await expect.poll(() => failed).toBeGreaterThan(0);
  // …and another page does not wait for the read to be given up (about 7 seconds).
  await result(page, LAKE.title).click();
  await expect(page.getByRole("heading", { level: 1, name: LAKE.title })).toBeVisible({
    timeout: 4000,
  });
  await page.goBack();
  await expect(result(page, LAKE.title)).toBeVisible();
  await expect(closed).toHaveCount(0);
  await page.unroute("**/rest/v1/rpc/get_site_flags*");

  // Two minutes later, back in the tab: what was read before stays.
  await page.clock.install();
  await open(page, "/hotels");
  await expect(result(page, LAKE.title)).toBeVisible();
  failed = 0;
  await fail();
  await page.clock.fastForward("02:00");
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => failed).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  await expect(closed).toHaveCount(0);
  await expect(result(page, LAKE.title)).toBeVisible();
});

test("in English; 375 px: the list, the property and the requests fit the phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, `/en/hotels/${LAKE.slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Yurts by the lake");
  await signIn(page, GUEST.email);
  for (const path of [
    `/hotels?${dates(20, 22)}`,
    `/hotels/${LAKE.slug}?${dates(20, 22)}&guests=5`,
    "/account/bookings?tab=hotels",
  ]) {
    await open(page, path);
    await expectNoSideScroll(page, path);
  }
});
