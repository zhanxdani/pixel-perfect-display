import { readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { PASSWORD, bishkekDay as day, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// «Отельный бизнес» (docs/hotels-plan.md, О3): the owner's side, behind the
// flag `hotels`. A person without an organizer profile sends the application
// with a photo, is refused with a reason, sends it again and is approved; adds
// a campsite with two kinds of places and a special price; sends it for
// review; the calendar closes places for a night; an accepted request takes
// places in the calendar, another is refused only with a reason; a review is
// answered once. With the section closed the owner still sees the requests and
// can refuse. On a 375 px phone nothing sticks out of the screen.

const id = (n: number) => `e9d00000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`;
const HOST = { id: id(1), email: "hotels-host@e2e.kg" };
const GUEST = { id: id(2), email: "hotels-host-guest@e2e.kg" };
const USERS = `'${HOST.id}', '${GUEST.id}'`;
const ADMIN = "admin@e2e.kg";
const CHUY = "e1000000-0000-0000-0000-000000000001";
const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const jpg = (name: string) => ({ name, mimeType: "image/jpeg", buffer: PHOTO });
const TITLE = "Кемпинг у озера";
const TENTS = "Палатка на двоих";
const PITCHES = "Место под свою палатку";

const setFlag = (audience: "all" | "off") =>
  sql(`update public.site_flags set audience = '${audience}', percent = null, langs = null
    where key = 'hotels'`);

const HOST_HOTELS = `select h.id from public.hotels h join public.hotel_hosts s on s.id = h.host_id
  where s.user_id in (${USERS})`;
const hotelId = () => sql(`${HOST_HOTELS} limit 1`);
const unitId = (title: string) =>
  sql(
    `select id from public.hotel_units where title = '${title}' and hotel_id in (${HOST_HOTELS})`,
  );
const applicationId = () =>
  sql(`select id from public.hotel_applications where user_id = '${HOST.id}'
    order by created_at desc limit 1`);

function clean() {
  sql(`
    delete from public.hotel_reviews where hotel_id in (${HOST_HOTELS});
    delete from public.hotel_requests where hotel_id in (${HOST_HOTELS});
    delete from public.hotels where id in (${HOST_HOTELS});
    delete from public.hotel_hosts where user_id in (${USERS});
    delete from public.hotel_applications where user_id in (${USERS});
    delete from storage.objects where bucket_id = 'hotels'
      and (name like '${HOST.id}/%' or name like '${GUEST.id}/%');
    delete from auth.users where id in (${USERS});
  `);
}

/** Staff functions answer nothing: anything but a success is the test's failure. */
async function staff(fn: string, args: Record<string, unknown>) {
  const res = await rpcAs(ADMIN, fn, args);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
}

/** The guest's request, as the site of О5 will send it. */
async function request(args: Record<string, unknown>) {
  const res = await rpcAs(GUEST.email, "submit_hotel_request", {
    p_name: "Айжан",
    p_phone: "+996 555 300 402",
    p_comment: null,
    p_lang: "ru",
    ...args,
  });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
}

/**
 * Nothing sticks out of the screen sideways: the site clips what overflows, so
 * each element is measured (as in admin-mobile.spec.ts). Wider than the screen
 * is fine only inside a box that scrolls or clips by itself.
 */
async function expectFits(page: Page, what: string) {
  const sticking = await page.evaluate(() => {
    const main = document.getElementById("main")!;
    const width = document.documentElement.clientWidth;
    const contained = (el: Element) => {
      for (let a: Element | null = el; a && a !== main; a = a.parentElement) {
        const css = getComputedStyle(a);
        if (["auto", "scroll", "hidden", "clip"].includes(css.overflowX)) return a !== el;
        if (css.clipPath !== "none" || css.position === "fixed") return true;
      }
      return false;
    };
    return Array.from(main.querySelectorAll("*"))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        if (r.width <= 1 || r.height <= 1) return false;
        return (r.right > width + 1 || r.left < -1) && !contained(el);
      })
      .slice(0, 5)
      .map((el) => {
        const r = el.getBoundingClientRect();
        const text = (el.textContent ?? "").trim().slice(0, 30);
        return `${el.tagName}#${el.id} «${text}» ${Math.round(r.left)}…${Math.round(r.right)}`;
      });
  });
  expect.soft(sticking, `${what}: sticks out of the screen`).toEqual([]);
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const next = (page: Page, name = "Сохранить и дальше") =>
  page.getByRole("button", { name, exact: true }).click();
/** One of the pills: the radio itself is hidden, people tap its label. */
const pick = async (scope: Page | Locator, name: string) => {
  const radio = scope.getByRole("radio", { name, exact: true });
  await radio.locator("..").click();
  await expect(radio).toBeChecked();
};
/** The profile's rows are the phone's; the header's menu is the desktop's. */
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 900 };
const card = (page: Page) => page.getByTestId("hotel-card").filter({ hasText: TITLE });

/** The night's button in the calendar: the months are turned until it is there. */
async function night(page: Page, iso: string) {
  const cell = page.locator(`[data-day="${iso}"]`);
  await expect(page.locator("[data-day]").first()).toBeVisible();
  for (let i = 0; i < 4 && !(await cell.isVisible()); i++) {
    await page.getByRole("button", { name: "Следующий месяц" }).click();
    await expect(page.locator("[data-day]").first()).toBeVisible();
  }
  await expect(cell).toBeVisible();
  return cell;
}

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  clean();
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${HOST.id}', '${HOST.email}', '${PASSWORD}', '{"name": "Бакыт"}', now(), now() - interval '30 days'),
      ('${GUEST.id}', '${GUEST.email}', '${PASSWORD}', '{"name": "Айжан"}', now(), now() - interval '30 days');
    update public.profiles set first_name = 'Бакыт', last_name = 'Асанов', username = 'hotels_host',
      avatar_url = '/demo/kyrgyzstan.jpg' where id = '${HOST.id}';
    update public.profiles set first_name = 'Айжан', username = 'hotels_guest' where id = '${GUEST.id}';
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

test("the flag is off: the page says so, the profile and the menu have no entry", async ({
  page,
}) => {
  setFlag("off");
  await open(page, "/hotel-business");
  await expect(page.getByTestId("hotels-closed")).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await signIn(page, HOST.email);
  await page.setViewportSize(PHONE);
  await open(page, "/account");
  const hub = page.getByTestId("profile-hub");
  await expect(hub).toBeVisible();
  await expect(hub.locator('a[href*="/hotel-"]')).toHaveCount(0);
  await open(page, "/hotel-cabinet");
  await expect(page.getByTestId("hotels-closed")).toBeVisible();
});

test("the application: who it is for, sign in, a refusal with the reason, approval", async ({
  page,
}) => {
  setFlag("all");
  await open(page, "/hotel-business");
  await expect(page.getByRole("heading", { level: 1, name: "Отельный бизнес" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Как это работает" })).toBeVisible();
  await expect(page.getByTestId("hotel-app-guest")).toBeVisible();

  await signIn(page, HOST.email);
  await open(page, "/hotel-business");
  const form = page.getByTestId("hotel-app-form");
  const send = form.getByRole("button", { name: "Отправить анкету" });
  await send.click();
  await expect(form.locator("#hotel-app-name")).toBeFocused();
  await expect(form.getByText("Выберите, что у вас")).toBeVisible();
  await expect(form.getByText("Приложите хотя бы одно фото")).toBeVisible();

  await form.locator("#hotel-app-name").fill("Бакыт и палатки");
  await form.getByText("Кемпинг", { exact: true }).click();
  await form.locator("#hotel-app-region_id").selectOption(CHUY);
  await form.locator("#hotel-app-place").fill("Берег озера, село Кочкор");
  await form.locator("#hotel-app-about").fill("Мало слов");
  await form.locator("#hotel-app-whatsapp").fill("0555 300 401");
  await form.getByTestId("hotel-app-photos-input").setInputFiles([jpg("place.jpg")]);
  await expect(form.getByTestId("hotel-app-photos-list").locator("img")).toHaveCount(1);
  await send.click();
  await expect(form.getByText("Напишите хотя бы 20 символов")).toBeVisible();
  await form
    .locator("#hotel-app-about")
    .fill("Шесть готовых палаток и поляна под свои, рядом вода и костёр.");
  await send.click();
  await expect(page.getByTestId("hotel-app-pending")).toContainText("Бакыт и палатки");
  expect(
    sql(`select status || ' ' || kind || ' ' || whatsapp || ' ' || lang || ' ' || cardinality(photos)
      from public.hotel_applications where user_id = '${HOST.id}'`),
  ).toBe("new campsite 996555300401 ru 1");

  // An application that waits keeps its row in the profile.
  await page.setViewportSize(PHONE);
  await open(page, "/account");
  await expect(
    page.getByTestId("profile-hub").getByRole("link", { name: "Анкета владельца жилья" }),
  ).toHaveAttribute("href", "/hotel-business");
  await page.setViewportSize(DESKTOP);

  await staff("staff_review_hotel_application", {
    p_id: applicationId(),
    p_approve: false,
    p_reason: "Не видно палаток на фото",
  });
  await open(page, "/hotel-business");
  await expect(page.getByTestId("hotel-app-rejected")).toContainText("Не видно палаток на фото");
  // What was written the first time is still there.
  await expect(form.locator("#hotel-app-name")).toHaveValue("Бакыт и палатки");
  await form.getByTestId("hotel-app-photos-input").setInputFiles([jpg("tents.jpg")]);
  await expect(form.getByTestId("hotel-app-photos-list").locator("img")).toHaveCount(2);
  await send.click();
  await expect(page.getByTestId("hotel-app-pending")).toBeVisible();

  await staff("staff_review_hotel_application", { p_id: applicationId(), p_approve: true });
  await open(page, "/hotel-business");
  await page
    .getByTestId("hotel-app-host")
    .getByRole("link", { name: "Открыть «Отельный бизнес»" })
    .click();
  await expect(page).toHaveURL(/\/hotel-cabinet$/);
  await expect(page.getByRole("heading", { level: 1, name: "Бакыт и палатки" })).toBeVisible();
  expect(
    sql(`select count(*) from public.organizer_profiles where user_id = '${HOST.id}'`),
    "no organizer profile was needed",
  ).toBe("0");
});

test("the application in English: the page and a database error speak it", async ({ page }) => {
  await signIn(page, GUEST.email);
  await open(page, "/en/hotel-business");
  await expect(page.getByRole("heading", { level: 1, name: "Hotel business" })).toBeVisible();
  const form = page.getByTestId("hotel-app-form");
  await form.locator("#hotel-app-name").fill("Lake house");
  await form.getByText("Guest house", { exact: true }).click();
  await form.locator("#hotel-app-region_id").selectOption(CHUY);
  await form.locator("#hotel-app-place").fill("Kochkor");
  await form.locator("#hotel-app-about").fill("Three rooms in a family house near the lake.");
  await form.locator("#hotel-app-whatsapp").fill("+996 555 300 402");
  await form.getByTestId("hotel-app-photos-input").setInputFiles([jpg("house.jpg")]);
  await expect(form.getByTestId("hotel-app-photos-list").locator("img")).toHaveCount(1);
  sql(`delete from storage.objects where bucket_id = 'hotels' and name like '${GUEST.id}/%'`);
  await form.getByRole("button", { name: "Send the application" }).click();
  await expect(form.getByRole("alert")).toContainText("upload it again on this page");
  await open(page, "/ky/hotel-business");
  await expect(page.getByRole("heading", { level: 1, name: "Мейманкана бизнеси" })).toBeVisible();
});

test("a property step by step: two kinds of places, a special price, sent for review", async ({
  page,
}) => {
  await signIn(page, HOST.email);
  await open(page, "/hotel-cabinet");
  await page.getByRole("button", { name: "Добавить объект" }).first().click();

  // 1. What it is: nothing is saved yet, the step is only checked.
  await next(page, "Дальше");
  await expect(page.locator("#hotel-title")).toHaveAttribute("aria-invalid", "true");
  await pick(page, "Кемпинг");
  await page.locator("#hotel-title").fill(TITLE);
  await page.locator("#hotel-description").fill("Палатки у воды");
  await page.getByRole("button", { name: "Костёр", exact: true }).click();
  await next(page, "Дальше");

  // 2. Where: the draft is saved here, the region comes from the owner's profile.
  await expect(page.locator("#hotel-region_id")).toHaveValue(CHUY);
  await page.locator("#hotel-place").fill("Берег озера, 3 км от села Кочкор");
  await page.locator("#hotel-address").fill("От моста направо, синие ворота");
  await page.locator("#hotel-point").fill("где-то тут");
  await next(page);
  await expect(page.locator("#hotel-point")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#hotel-point").fill("42.2163, 75.7552");
  await next(page);
  await expect(page).toHaveURL(/hotel=[0-9a-f-]{36}/);
  expect(
    sql(`select status || ' ' || kind || ' ' || lat || ' ' || lng || ' ' || amenities::text
      from public.hotels where id = '${hotelId()}'`),
  ).toBe("draft campsite 42.21630 75.75520 {bonfire}");

  // 3. Places and prices.
  await page.getByRole("button", { name: "Добавить место" }).click();
  const unit = page.getByTestId("hotel-unit-form");
  await pick(unit, "Палатка");
  await unit.locator("#unit-title").fill(TENTS);
  await unit.locator("#unit-quantity").fill("10");
  await unit.locator("#unit-max_guests").fill("2");
  await unit.locator("#unit-price").fill("20");
  await unit.getByRole("button", { name: "Сохранить место" }).click();
  await expect(unit.getByText("От 50 до 1 000 000 сом")).toBeVisible();
  await unit.locator("#unit-price").fill("1200");
  await unit.getByRole("button", { name: "Сохранить место" }).click();

  // The special price: the place is saved, so its periods can be added.
  await expect(unit.getByRole("heading", { name: "Особые цены" })).toBeVisible();
  const [from, to] = [day(40), day(42)];
  await unit.locator("#price-from").fill(from);
  await unit.locator("#price-to").fill(to);
  await unit.locator("#price-value").fill("1500");
  await unit.getByRole("button", { name: "Добавить цену" }).click();
  await expect(unit.getByTestId("hotel-price")).toContainText("1 500 сом");
  // The same nights again: the database says why not.
  await unit.locator("#price-from").fill(from);
  await unit.locator("#price-to").fill(from);
  await unit.locator("#price-value").fill("1700");
  await unit.getByRole("button", { name: "Добавить цену" }).click();
  await expect(unit.getByText("На часть этих ночей цена уже задана")).toBeVisible();
  await unit.getByRole("button", { name: "К списку мест" }).click();

  await page.getByRole("button", { name: "Добавить место" }).click();
  await pick(unit, "Место под палатку");
  await unit.locator("#unit-title").fill(PITCHES);
  await unit.locator("#unit-quantity").fill("20");
  await unit.locator("#unit-max_guests").fill("4");
  await pick(unit, "С человека");
  await unit.locator("#unit-price").fill("300");
  await unit.locator("#unit-meals").selectOption("breakfast");
  await unit.getByRole("button", { name: "Сохранить место" }).click();
  await expect(unit.getByRole("heading", { name: "Особые цены" })).toBeVisible();
  await unit.getByRole("button", { name: "К списку мест" }).click();
  const units = page.getByTestId("hotel-unit");
  await expect(units).toHaveCount(2);
  await expect(units.filter({ hasText: TENTS })).toContainText("1 200 сом за место");
  await expect(units.filter({ hasText: PITCHES })).toContainText("300 сом с человека");
  await expect(units.filter({ hasText: PITCHES })).toContainText("Завтрак");
  await next(page, "Дальше");

  // 4. Photos.
  await page
    .getByTestId("hotel-photos-input")
    .setInputFiles([jpg("lake.jpg"), jpg("tent.jpg"), jpg("fire.jpg")]);
  await expect(page.getByTestId("hotel-photos-list").locator("img")).toHaveCount(3);
  await next(page);

  // 5. Rules; what is missing is said, with the way to it.
  await page.locator("#hotel-rules").fill("Тишина после 23:00");
  await page.getByRole("button", { name: "Отправить на проверку" }).click();
  await expect(page.getByTestId("hotel-missing")).toContainText("от 50 символов");
  await page.getByTestId("hotel-missing").getByRole("button").click();
  await page
    .locator("#hotel-description")
    .fill("Шесть палаток с матрасами на берегу озера и поляна под свои палатки. Вода рядом.");
  await page.getByRole("button", { name: "Правила", exact: true }).click();
  await page.getByRole("button", { name: "Отправить на проверку" }).click();
  await expect(card(page)).toContainText("На проверке");
  expect(
    sql(`select status || ' ' || rules || ' ' || cardinality(photos) || ' ' || char_length(description)
      from public.hotels where id = '${hotelId()}'`),
  ).toBe("pending Тишина после 23:00 3 80");
});

test("the team refuses with a reason, the owner corrects and sends it again", async ({ page }) => {
  await staff("staff_review_hotel", {
    p_id: hotelId(),
    p_approve: false,
    p_reason: "Нет фото палатки внутри",
  });
  await signIn(page, HOST.email);
  await open(page, "/hotel-cabinet");
  await expect(card(page)).toContainText("Отклонён");
  await expect(card(page)).toContainText("Нет фото палатки внутри");
  await card(page).getByRole("button", { name: "На проверку" }).click();
  await expect(card(page)).toContainText("На проверке");
  await staff("staff_review_hotel", { p_id: hotelId(), p_approve: true });
  await open(page, "/hotel-cabinet");
  await expect(card(page)).toContainText("На сайте");

  // An edited text of a published property goes to the team again; it stays on the site.
  await card(page).getByRole("button", { name: "Изменить" }).click();
  await page.locator("#hotel-title").fill(`${TITLE} Кочкор`);
  // Leaving with unsaved changes asks first.
  await page.getByRole("button", { name: "К объектам" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Остаться" }).click();
  await next(page);
  await expect(page.locator("#hotel-place")).toBeVisible();
  await page.getByRole("button", { name: "К объектам" }).click();
  await expect(card(page)).toContainText("Изменения на проверке");

  // Hidden and shown again.
  await card(page).getByRole("switch").click();
  await expect(card(page)).toContainText("Скрыт");
  await card(page).getByRole("switch").click();
  await expect(card(page)).toContainText("На сайте");
});

test("the calendar: places are closed and opened night by night", async ({ page }) => {
  await signIn(page, HOST.email);
  await open(page, "/hotel-cabinet?tab=calendar");
  await page.locator("#calendar-unit").selectOption(unitId(TENTS));
  const iso = day(45);
  const cell = await night(page, iso);
  await expect(cell).toContainText("10 из 10");
  await page.locator("#calendar-quantity").fill("3");
  await cell.click();
  await expect(cell).toContainText("7 из 10");
  await expect(cell).toHaveAttribute("aria-label", /свободно 7 из 10, закрыто вами 3/);
  const closed = () =>
    sql(`select quantity from public.hotel_unit_blocks
      where unit_id = '${unitId(TENTS)}' and day = '${iso}'`);
  await expect.poll(closed).toBe("3");
  // Another booking made elsewhere closes one more: the first three stay closed.
  await page.locator("#calendar-quantity").fill("1");
  await cell.click();
  await expect(cell).toContainText("6 из 10");
  await expect.poll(closed).toBe("4");
  // «Открыть» gives back as many as chosen, and no more than the owner has closed.
  await pick(page, "Открыть");
  await page.locator("#calendar-quantity").fill("3");
  await cell.click();
  await expect(cell).toContainText("9 из 10");
  await cell.click();
  await expect(cell).toContainText("10 из 10");
  await expect(cell).toBeDisabled();
  await expect.poll(closed).toBe("");
  // A special price is seen on its nights.
  await expect(await nightPrice(page, day(40))).toContain("1 500");
});

/** What the calendar's button says about a night's price. */
async function nightPrice(page: Page, iso: string) {
  await page.reload();
  await page.waitForLoadState("networkidle");
  await page.locator("#calendar-unit").selectOption(unitId(TENTS));
  const label = await (await night(page, iso)).getAttribute("aria-label");
  // The thousands are parted by a space that does not break.
  return label?.replace(/\s/g, " ");
}

test("requests: accepted — fewer places are free; refused — with a reason", async ({ page }) => {
  await request({
    p_unit: unitId(TENTS),
    p_check_in: day(40),
    p_check_out: day(42),
    p_quantity: 4,
    p_guests: 8,
    p_total: 12_000,
    p_comment: "Приедем поздно вечером",
  });
  await request({
    p_unit: unitId(PITCHES),
    p_check_in: day(50),
    p_check_out: day(51),
    p_quantity: 2,
    p_guests: 3,
    p_total: 900,
  });
  await signIn(page, HOST.email);

  // The profile and the header's menu lead to the cabinet, with the count.
  await page.setViewportSize(PHONE);
  await open(page, "/account");
  const row = page.getByTestId("profile-hub").getByRole("link", { name: /Отельный бизнес/ });
  await expect(row).toContainText("2");
  await expect(row).toHaveAttribute("href", "/hotel-cabinet");
  await page.setViewportSize(DESKTOP);
  await page.getByRole("button", { name: "Меню пользователя" }).click();
  await page.getByTestId("menu-hotel-business").click();
  await expect(page).toHaveURL(/\/hotel-cabinet$/);
  await expect(tab(page, "Заявки")).toContainText("2");
  await tab(page, "Заявки").click();

  const requests = page.getByTestId("hotel-request");
  await expect(requests).toHaveCount(2);
  const tents = requests.filter({ hasText: TENTS });
  await expect(tents).toContainText("12 000 сом");
  await expect(tents).toContainText("Приедем поздно вечером");
  await expect(tents.getByRole("link", { name: "WhatsApp" })).toHaveAttribute(
    "href",
    /wa\.me\/996555300402/,
  );
  await tents.getByRole("button", { name: "Принять" }).click();
  await expect(page.getByText("Заявка принята")).toBeVisible();
  await expect(requests).toHaveCount(1);

  await requests.getByRole("button", { name: "Отказать" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Отказать" }).click();
  await expect(dialog.getByText("Напишите гостю причину")).toBeVisible();
  await dialog.getByRole("textbox").fill("Поляна занята школьным лагерем");
  await dialog.getByRole("button", { name: "Отказать" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(requests).toHaveCount(0);
  await page.getByRole("button", { name: "Отклонённые" }).click();
  await expect(requests).toContainText("Поляна занята школьным лагерем");

  // The calendar: two nights with 4 places taken; the day of leaving is free again.
  await tab(page, "Календарь").click();
  await page.locator("#calendar-unit").selectOption(unitId(TENTS));
  await expect(await night(page, day(40))).toContainText("6 из 10");
  await expect(await night(page, day(41))).toContainText("6 из 10");
  await expect(await night(page, day(42))).toContainText("10 из 10");
  // «Все» closes what the accepted requests left.
  await page.getByRole("button", { name: "Все", exact: true }).click();
  const taken = await night(page, day(40));
  await taken.click();
  await expect(taken).toHaveAttribute("data-free", "0");
  await expect
    .poll(() =>
      sql(`select quantity from public.hotel_unit_blocks
        where unit_id = '${unitId(TENTS)}' and day = '${day(40)}'`),
    )
    .toBe("6");
});

test("an accepted request is cancelled with a reason: its places are free again", async ({
  page,
}) => {
  await signIn(page, HOST.email);
  await open(page, "/hotel-cabinet?tab=requests&status=accepted");
  await page.getByTestId("hotel-request").getByRole("button", { name: "Отменить заявку" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("Палатки повредил ветер");
  await dialog.getByRole("button", { name: "Отменить заявку" }).click();
  await expect(page.getByTestId("hotel-request")).toHaveCount(0);
  await tab(page, "Календарь").click();
  await page.locator("#calendar-unit").selectOption(unitId(TENTS));
  await expect(await night(page, day(41))).toContainText("10 из 10");
});

test("a review is answered once; the owner's profile is saved", async ({ page }) => {
  const past = sql(`
    insert into public.hotel_requests (hotel_id, unit_id, user_id, hotel_title, unit_title, price_basis, meals,
      check_in, check_out, nights, quantity, guests, name, phone, night_prices, total, status, status_at, lang)
    values ('${hotelId()}', '${unitId(TENTS)}', '${GUEST.id}', '${TITLE}', '${TENTS}', 'unit', 'none',
      '${day(-5)}', '${day(-3)}', 2, 1, 2, 'Айжан', '+996555300402', '{1200,1200}', 2400, 'accepted', now(), 'ru')
    returning id`);
  const res = await rpcAs(GUEST.email, "submit_hotel_review", {
    p_request: past,
    p_rating: 5,
    p_text: "Чистые палатки, тёплые спальники и костёр каждый вечер.",
    p_lang: "ru",
  });
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);

  await signIn(page, HOST.email);
  await open(page, "/hotel-cabinet?tab=reviews");
  const review = page.getByTestId("hotel-review");
  await expect(review).toContainText("костёр каждый вечер");
  await review.getByRole("button", { name: "Ответить" }).click();
  await review.getByRole("textbox").fill("Спасибо! Ждём вас летом.");
  await review.getByRole("button", { name: "Опубликовать ответ" }).click();
  await expect(review).toContainText("Спасибо! Ждём вас летом.");
  await expect(review.getByRole("button", { name: "Ответить" })).toHaveCount(0);

  await tab(page, "Профиль").click();
  await page.locator("#host-name").fill("Кемпинг Бакыта");
  await page.locator("#host-whatsapp").fill("123");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.locator("#host-whatsapp")).toHaveAttribute("aria-invalid", "true");
  await page.locator("#host-whatsapp").fill("+996 700 111 222");
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Кемпинг Бакыта" })).toBeVisible();
  expect(sql(`select whatsapp from public.hotel_hosts where user_id = '${HOST.id}'`)).toBe(
    "996700111222",
  );
});

test("375 px: every tab and every step of the form fits the phone", async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page, "/hotel-business");
  await expect(page.getByTestId("hotel-app-guest")).toBeVisible();
  await expectFits(page, "/hotel-business, guest");
  await signIn(page, GUEST.email);
  await open(page, "/ky/hotel-business");
  await expect(page.getByTestId("hotel-app-form")).toBeVisible();
  await expectFits(page, "/ky/hotel-business, form");
  await signOut(page);

  await request({
    p_unit: unitId(PITCHES),
    p_check_in: day(50),
    p_check_out: day(51),
    p_quantity: 2,
    p_guests: 3,
    p_total: 900,
  });
  await signIn(page, HOST.email);
  for (const [query, ready] of [
    ["", "hotel-card"],
    ["?tab=requests", "hotel-request"],
    ["?tab=calendar", "hotel-calendar"],
    ["?tab=reviews", "hotel-review"],
    ["?tab=profile", "hotel-host-form"],
  ] as const) {
    await open(page, `/hotel-cabinet${query}`);
    await expect(page.getByTestId(ready).first()).toBeVisible();
    await expectFits(page, `/hotel-cabinet${query}`);
  }
  for (const step of ["what", "where", "units", "photos", "rules"]) {
    await open(page, `/hotel-cabinet?hotel=${hotelId()}&step=${step}`);
    await expect(page.getByTestId("hotel-form")).toBeVisible();
    await expectFits(page, `the form, ${step}`);
  }
  await open(page, `/hotel-cabinet?hotel=${hotelId()}&step=units`);
  await page
    .getByTestId("hotel-unit")
    .filter({ hasText: TENTS })
    .getByRole("button", { name: "Изменить" })
    .click();
  await expect(page.getByTestId("hotel-price")).toBeVisible();
  await expectFits(page, "a place with its special price");
});

test("the section is closed: the owner still sees the requests and can refuse", async ({
  page,
}) => {
  setFlag("off");
  await signIn(page, HOST.email);
  await open(page, "/hotel-cabinet");
  await expect(page.getByTestId("hotel-cabinet-closed")).toBeVisible();
  await expect(tab(page, "Объекты")).toHaveCount(0);
  const waiting = page.getByTestId("hotel-request");
  await expect(waiting).toHaveCount(1);
  await expect(waiting.getByRole("button", { name: "Принять" })).toHaveCount(0);
  await waiting.getByRole("button", { name: "Отказать" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("Раздел закрыли, приходите позже");
  await dialog.getByRole("button", { name: "Отказать" }).click();
  await expect(waiting).toHaveCount(0);
  setFlag("all");

  // Switched off by the team: everything is to be read, nothing to be changed.
  sql(`update public.hotel_hosts set is_active = false where user_id = '${HOST.id}'`);
  await open(page, "/hotel-cabinet");
  await expect(page.getByTestId("hotel-cabinet-inactive")).toBeVisible();
  await expect(card(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Добавить объект" })).toBeDisabled();
});
