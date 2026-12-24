import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import {
  PASSWORD,
  SUPABASE_URL,
  bishkekDay as day,
  expectNoSideScroll,
  open,
  rpcAs,
  runNotify,
  signIn,
  signOut,
  sql,
} from "./support/helpers";
import { buttons, message, sentTo, target } from "./support/telegram";

// /admin/hotels (docs/hotels-plan.md, О4) — «Отели» for the team, and what the
// bot writes to everyone. A moderator (not an administrator) decides on the
// applications, makes an owner without an account and fills in a property for
// them with the owner's own form, publishes, accepts an edit and takes a
// property off the site with a reason, answers a guest for an owner without
// Telegram, hides a review and dismisses a report — all of it with the section
// closed to visitors too. Every kind of the bot's messages is read from the
// Telegram stand-in: the team and the owner in Russian, the applicant and the
// guest in the language of the form.

/**
 * What the bot wrote. The site starts the bot after an action, but at most once
 * in ten seconds for everyone; what it leaves the schedule sends a minute later,
 * and here this call does.
 */
const heard = async (chat: number, part: string) => {
  await runNotify();
  return message(chat, part);
};

const id = (n: number) => `e9d00000-0000-0000-0000-0000000000${n}`;
const MOD = { id: id(41), email: "hotels-mod@e2e.kg", chat: 600_501 };
const HOST = { id: id(42), email: "hotels-owner@e2e.kg", chat: 600_502 };
const GUEST = { id: id(43), email: "hotels-stranger@e2e.kg", chat: 600_503 };
const OTHER = { id: id(44), email: "hotels-other@e2e.kg" };
const USERS = `'${MOD.id}', '${HOST.id}', '${GUEST.id}', '${OTHER.id}'`;
/** An owner with an account and one without: the team answers for the second. */
const OWN = { host: id(51), hotel: id(52), unit: id(53), title: "Юрты Токтогула" };
const LONE = { host: id(54), hotel: id(55), unit: id(56), title: "Дом у ущелья" };
const CHUY = "e1000000-0000-0000-0000-000000000001";
const PHOTO = readFileSync(new URL("../public/demo/kyrgyzstan.jpg", import.meta.url));
const jpg = (name: string) => ({ name, mimeType: "image/jpeg", buffer: PHOTO });
const PHOTOS = [1, 2, 3].map((n) => `/demo/kyrgyzstan.jpg?${n}`);
const APPLICATION_PHOTO = `${HOST.id}/place.jpg`;

const setFlag = (audience: "all" | "staff" | "off") =>
  sql(`update public.site_flags set audience = '${audience}', percent = null, langs = null
    where key = 'hotels'`);
/** The rows of this spec: its owners' and those it makes itself. */
const HOSTS = `select s.id from public.hotel_hosts s
  where s.user_id in (${USERS}) or s.id in ('${OWN.host}', '${LONE.host}') or s.name like 'Э2Э %'`;
const HOTELS = `select h.id from public.hotels h where h.host_id in (${HOSTS})`;

function clean() {
  sql(`
    delete from public.telegram_shop_notifications where kind like 'hotel_%';
    delete from public.hotel_reviews where hotel_id in (${HOTELS});
    delete from public.hotel_requests where hotel_id in (${HOTELS});
    delete from public.hotels where id in (${HOTELS});
    delete from public.hotel_applications where user_id in (${USERS});
    delete from public.hotel_hosts where id in (${HOSTS});
    delete from storage.objects where bucket_id = 'hotels'
      and (name like '${MOD.id}/%' or name like '${HOST.id}/%');
    delete from public.admin_audit_log where action like 'hotels.%';
    delete from public.telegram_accounts where telegram_id in (${MOD.chat}, ${HOST.chat}, ${GUEST.chat});
    delete from auth.users where id in (${USERS});
  `);
}

/** Calls the database as someone; anything but a success is the test's failure. */
async function as(who: { email: string }, fn: string, args: Record<string, unknown>) {
  const res = await rpcAs(who.email, fn, args);
  expect(res.status, `${fn}: ${JSON.stringify(res.body)}`).toBeLessThan(300);
  return res.body;
}
const apply = (lang: string, name: string) =>
  as(HOST, "submit_hotel_application", {
    p: {
      name,
      kind: "yurts",
      region_id: CHUY,
      place: "Токтогул",
      about: "Пять юрт у водохранилища, свой причал.",
      whatsapp: "0555 300 502",
      photos: [`${SUPABASE_URL}/storage/v1/object/public/hotels/${APPLICATION_PHOTO}`],
      lang,
    },
  });
const request = (unit: string, from: number, lang: string, more: Record<string, unknown> = {}) =>
  as(GUEST, "submit_hotel_request", {
    p_unit: unit,
    p_check_in: day(from),
    p_check_out: day(from + 2),
    p_quantity: 1,
    p_guests: 2,
    p_total: 6000,
    p_name: "Анна <Б>",
    p_phone: "+996 555 300 503",
    p_comment: null,
    p_lang: lang,
    ...more,
  });

const tab = (page: Page, name: string) => page.getByRole("tab", { name: new RegExp(`^${name}`) });
const dialog = (page: Page) => page.getByRole("dialog");
const filter = (page: Page, name: string) =>
  page.getByRole("group").getByRole("button", { name, exact: true }).click();
const hotel = (page: Page, title: string) =>
  page.getByTestId("admin-hotel").filter({ hasText: title });
const hostRow = (page: Page, name: string) =>
  page.getByTestId("admin-hotel-host").filter({ hasText: name });
/** One of the pills: the radio itself is hidden, people tap its label. */
const pick = (page: Page, name: string) =>
  page.getByRole("radio", { name, exact: true }).locator("..").click();
const next = (page: Page, name = "Сохранить и дальше") =>
  page.getByRole("button", { name, exact: true }).click();

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  clean();
  await mock("/__mock/reset", {});
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at, created_at) values
      ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Жылдыз"}', now(), now() - interval '30 days'),
      ('${HOST.id}', '${HOST.email}', '${PASSWORD}', '{"name": "Токтогул"}', now(), now() - interval '30 days'),
      ('${GUEST.id}', '${GUEST.email}', '${PASSWORD}', '{"name": "Анна"}', now(), now() - interval '30 days'),
      ('${OTHER.id}', '${OTHER.email}', '${PASSWORD}', '{"name": "Садыр"}', now(), now() - interval '30 days');
    update public.profiles set is_moderator = true, username = 'hotels_mod' where id = '${MOD.id}';
    update public.profiles set username = 'hotels_owner' where id = '${HOST.id}';
    update public.profiles set username = 'hotels_stranger' where id = '${GUEST.id}';
    update public.profiles set username = 'hotels_other' where id = '${OTHER.id}';
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message) values
      ('${MOD.id}', ${MOD.chat}, ${MOD.chat}, true),
      ('${HOST.id}', ${HOST.chat}, ${HOST.chat}, true),
      ('${GUEST.id}', ${GUEST.chat}, ${GUEST.chat}, true);
    insert into storage.objects (bucket_id, name, owner, metadata)
      values ('hotels', '${APPLICATION_PHOTO}', '${HOST.id}', '{"mimetype": "image/jpeg", "size": 1000}');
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

test("an application: the team hears of it, a refusal and an approval reach the applicant", async ({
  page,
}) => {
  setFlag("all");
  await apply("ky", "Э2Э Токтогул & юрты");
  const news = await heard(MOD.chat, "Новая анкета «Отельный бизнес»");
  expect(news.text).toContain("Э2Э Токтогул &amp; юрты · Юрты");
  expect(news.text).toContain("Токтогул · ");
  expect(news.text).toContain("Аккаунт: @hotels_owner");
  expect(target(news, "Открыть анкеты")).toMatch(/\/admin\/hotels$/);

  // The section is closed to visitors: the team works in it all the same.
  setFlag("off");
  await signIn(page, MOD.email);
  await open(page, "/admin");
  await expect(
    page.getByTestId("moderator-overview").getByRole("link", { name: /Отели/ }),
  ).toContainText("1");
  await open(page, "/admin/hotels");
  await expect(page.getByRole("heading", { level: 1, name: "Отели" })).toBeVisible();
  await expect(page.getByTestId("admin-hotels-flag-note")).toContainText("закрыт");
  await expect(tab(page, "Анкеты")).toContainText("1");
  const card = page.getByTestId("admin-hotel-application");
  await expect(card).toContainText("Пять юрт у водохранилища");
  await expect(card).toContainText("@hotels_owner");
  await card.getByRole("button", { name: "Отклонить" }).click();
  await dialog(page).getByRole("button", { name: "Отклонить" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Укажите причину");
  await dialog(page).getByRole("textbox").fill("Не видно юрт на фото");
  await dialog(page).getByRole("button", { name: "Отклонить" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText("Новых анкет нет")).toBeVisible();
  await filter(page, "Отклонённые");
  await expect(card).toContainText("Не видно юрт на фото");
  await expect(card).toContainText("Жылдыз");

  const refused = await heard(HOST.chat, "анкетасы кабыл алынган жок");
  expect(refused.text).toContain("Себеби: Не видно юрт на фото");
  expect(target(refused, "Анкетаны ачуу")).toMatch(/\/ky\/hotel-business$/);

  setFlag("all");
  await apply("en", "Э2Э Токтогул");
  await open(page, "/admin/hotels");
  await card.getByRole("button", { name: "Одобрить" }).click();
  await dialog(page).getByRole("button", { name: "Одобрить" }).click();
  await expect(card).toHaveCount(0);
  const approved = await heard(HOST.chat, "Your application is approved");
  expect(target(approved, "Open the cabinet")).toMatch(/\/hotel-cabinet$/);
  expect(sql(`select count(*) from public.hotel_hosts where user_id = '${HOST.id}'`)).toBe("1");
});

test("an owner without an account: made by the team, the property is filled in with the owner's form and published", async ({
  page,
}) => {
  test.setTimeout(150_000);
  setFlag("off");
  await signIn(page, MOD.email);
  await open(page, "/admin/hotels?tab=hosts");
  await page.getByRole("button", { name: "Добавить владельца" }).click();
  await dialog(page).getByRole("button", { name: "Сохранить" }).click();
  await expect(dialog(page).locator("#hotel-owner-name")).toHaveAttribute("aria-invalid", "true");
  await dialog(page).locator("#hotel-owner-name").fill("Э2Э Гульнара");
  await dialog(page).locator("#hotel-owner-whatsapp").fill("0700 300 504");
  await dialog(page).locator("#hotel-owner-region_id").selectOption(CHUY);
  await dialog(page).getByRole("button", { name: "Сохранить" }).click();

  // The new owner's page: nothing there yet but the way to the first property.
  await expect(page.getByRole("heading", { level: 1, name: "Э2Э Гульнара" })).toBeVisible();
  await expect(page.getByTestId("admin-hotel-owner")).toContainText("Без аккаунта");
  const owner = sql("select id from public.hotel_hosts where name = 'Э2Э Гульнара'");
  await expect(page).toHaveURL(new RegExp(`host=${owner}`));
  await page.getByRole("button", { name: "Добавить объект" }).first().click();

  await pick(page, "Гостевой дом");
  await page.locator("#hotel-title").fill("Гостевой дом Гульнары");
  await page
    .locator("#hotel-description")
    .fill("Три комнаты в семейном доме, завтрак из своих яиц и молока, сад и парковка.");
  await next(page, "Дальше");
  await expect(page.locator("#hotel-region_id")).toHaveValue(CHUY);
  await page.locator("#hotel-place").fill("Кемин");
  await next(page);
  await page.getByRole("button", { name: "Добавить место" }).click();
  await page.locator("#unit-title").fill("Двухместная комната");
  await page.locator("#unit-quantity").fill("3");
  await page.locator("#unit-price").fill("2500");
  await page.getByRole("button", { name: "Сохранить место" }).click();
  await expect(page.getByRole("heading", { name: "Особые цены" })).toBeVisible();
  await page.getByRole("button", { name: "К списку мест" }).click();
  await next(page, "Дальше");
  await page
    .getByTestId("hotel-photos-input")
    .setInputFiles([jpg("house.jpg"), jpg("room.jpg"), jpg("garden.jpg")]);
  await expect(page.getByTestId("hotel-photos-list").locator("img")).toHaveCount(3);
  // The steps keep the photos not saved yet and ask nothing: it is the same form.
  await page.getByRole("button", { name: "Правила", exact: true }).click();
  await page.getByRole("button", { name: "Отправить на проверку" }).click();
  await expect(page.getByTestId("hotel-card")).toContainText("На проверке");
  expect(
    sql(`select h.status || ' ' || (h.host_id = '${owner}') || ' ' || cardinality(h.photos)
      from public.hotels h where h.title = 'Гостевой дом Гульнары'`),
  ).toBe("pending true 3");

  // Its calendar opens for the team as well.
  await page.getByTestId("hotel-card").getByRole("button", { name: "Календарь" }).click();
  await expect(page.getByTestId("hotel-calendar")).toContainText("Двухместная комната");
  await page.getByRole("button", { name: "К объектам владельца" }).click();

  await page.getByRole("link", { name: "Проверить и опубликовать" }).click();
  await expect(tab(page, "Объекты")).toHaveAttribute("aria-selected", "true");
  const card = hotel(page, "Гостевой дом Гульнары");
  await expect(card).toContainText("Двухместная комната");
  await expect(card).toContainText("2 500 сом");
  await expect(card).toContainText("Э2Э Гульнара");
  await card.getByRole("button", { name: "Опубликовать" }).click();
  await dialog(page).getByRole("button", { name: "Опубликовать" }).click();
  await expect(card).toHaveCount(0);
  await filter(page, "На сайте");
  await expect(card).toBeVisible();
  // The section is closed for everyone: there is no page to open yet.
  await expect(card.getByRole("link", { name: "Открыть на сайте" })).toHaveCount(0);
  expect(
    sql(
      "select status || ' ' || is_active from public.hotels where title = 'Гостевой дом Гульнары'",
    ),
  ).toBe("published true");
});

test("owners: by a nickname, by an unknown one; the search; switched off", async ({ page }) => {
  await signIn(page, MOD.email);
  await open(page, "/admin/hotels?tab=hosts");
  await page.getByRole("button", { name: "Добавить владельца" }).click();
  const form = dialog(page);
  await form.locator("#hotel-owner-name").fill("Э2Э Садыр");
  await form.locator("#hotel-owner-whatsapp").fill("+996 777 300 505");
  await form.locator("#hotel-owner-region_id").selectOption(CHUY);
  await form.locator("#hotel-owner-account").fill("@nobody_here");
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(form.getByRole("alert")).toContainText("Аккаунт не найден");
  await form.locator("#hotel-owner-account").fill("@hotels_owner");
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(form.getByRole("alert")).toContainText("уже есть кабинет");
  await form.locator("#hotel-owner-account").fill("@hotels_other");
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("admin-hotel-owner")).toContainText("@hotels_other");
  await page.getByRole("button", { name: "К владельцам" }).click();

  await page.getByRole("searchbox").fill("0777 300 505");
  await expect(page.getByTestId("admin-hotel-host")).toHaveCount(1);
  const row = hostRow(page, "Э2Э Садыр");
  await expect(row).toContainText("@hotels_other");
  await expect(row).toContainText("Без Telegram");
  await row.getByRole("button", { name: "Изменить" }).click();
  await expect(form.locator("#hotel-owner-account")).toHaveValue("@hotels_other");
  await form.getByRole("switch").click();
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(row).toContainText("Выключен");
  expect(
    sql(
      "select is_active || ' ' || (user_id is not null) from public.hotel_hosts where name = 'Э2Э Садыр'",
    ),
    "the account stays linked",
  ).toBe("false true");

  // An owner without a number (the samples, a deleted account): no number is asked to switch them off.
  sql(`insert into public.hotel_hosts (name, region_id) values ('Э2Э Без номера', '${CHUY}')`);
  await page.getByRole("searchbox").fill("Э2Э Без номера");
  const bare = hostRow(page, "Э2Э Без номера");
  await bare.getByRole("button", { name: "Изменить" }).click();
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(form.locator("#hotel-owner-whatsapp")).toHaveAttribute("aria-invalid", "true");
  await form.getByRole("switch").click();
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(bare).toContainText("Выключен");
});

test("a property: the team hears of it; published, its edit accepted, taken off the site with a reason", async ({
  page,
}) => {
  setFlag("all");
  sql(`
    update public.hotel_hosts set id = '${OWN.host}' where user_id = '${HOST.id}';
    insert into public.hotels (id, host_id, kind, title, slug, description, region_id, place, address, photos, status, is_active)
      values ('${OWN.hotel}', '${OWN.host}', 'yurts', '${OWN.title}', 'e2e-yurty-toktogula',
        'Пять юрт у водохранилища: постели, печка, завтрак и лодка. Причал в ста метрах.', '${CHUY}', 'Токтогул',
        'Второй причал, синий забор', '{${PHOTOS.join(",")}}', 'draft', false);
    insert into public.hotel_units (id, hotel_id, kind, title, title_en, title_ky, quantity, max_guests, price, price_basis, meals)
      values ('${OWN.unit}', '${OWN.hotel}', 'yurt', 'Юрта на четверых', 'Yurt for four', 'Төрт кишилик боз үй', 5, 4, 3000, 'unit', 'none');
  `);
  await as(HOST, "host_submit_hotel", { p_id: OWN.hotel });
  const news = await heard(MOD.chat, OWN.title);
  expect(news.text).toContain("Объект ждёт проверки");
  expect(news.text).toContain("Э2Э Токтогул · ");
  expect(target(news, "Проверить")).toMatch(/\/admin\/hotels\?tab=items$/);

  await signIn(page, MOD.email);
  await open(page, "/admin/hotels?tab=items");
  await expect(tab(page, "Объекты")).toContainText("1");
  const card = hotel(page, OWN.title);
  await expect(card).toContainText("Второй причал, синий забор");
  await card.getByRole("button", { name: "Опубликовать" }).click();
  await dialog(page).getByRole("button", { name: "Опубликовать" }).click();
  await expect(card).toHaveCount(0);
  const published = await heard(HOST.chat, "Объект опубликован");
  expect(published.text).toContain(OWN.title);
  expect(target(published, "Открыть кабинет")).toMatch(/\/hotel-cabinet$/);

  // The owner edits the published one: it waits here and stays on the site.
  sql(`update public.hotels set edited_after_review = true, description = description || ' Есть сауна.',
    updated_at = now() where id = '${OWN.hotel}'`);
  await open(page, "/admin/hotels?tab=items");
  await expect(card).toContainText("Правка после проверки");
  await expect(card).toContainText("Есть сауна");
  // It changes again while the moderator is looking: what was not seen is not approved.
  sql(`update public.hotels set title = '${OWN.title} 2', updated_at = now() + interval '1 second'
    where id = '${OWN.hotel}'`);
  await card.getByRole("button", { name: "Принять правку" }).click();
  await dialog(page).getByRole("button", { name: "Принять правку" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("изменил объект, пока вы смотрели");
  await dialog(page).getByRole("button", { name: "Отмена" }).click();
  await expect(hotel(page, `${OWN.title} 2`)).toBeVisible();
  await card.getByRole("button", { name: "Принять правку" }).click();
  await dialog(page).getByRole("button", { name: "Принять правку" }).click();
  await expect(card).toHaveCount(0);
  await heard(HOST.chat, "Изменения объекта приняты");

  // Published and waiting for nothing: it can still be taken off, with a reason.
  await filter(page, "На сайте");
  await expect(card.getByRole("link", { name: "Открыть на сайте" })).toBeVisible();
  await card.getByRole("button", { name: "Снять с сайта" }).click();
  await dialog(page).getByRole("button", { name: "Снять с сайта" }).click();
  await expect(dialog(page).getByRole("alert")).toContainText("Укажите причину");
  await dialog(page).getByRole("textbox").fill("Гости жалуются: юрт на месте нет");
  await dialog(page).getByRole("button", { name: "Снять с сайта" }).click();
  await expect(card).toHaveCount(0);
  const off = await heard(HOST.chat, "Объект снят с сайта");
  expect(off.text).toContain("Причина: Гости жалуются: юрт на месте нет");
  expect(
    sql(`select status || ' ' || is_active from public.hotels where id = '${OWN.hotel}'`),
  ).toBe("rejected false");
});

test("requests: the owner answers their own, the team — for an owner without Telegram; the guest hears in their language", async ({
  page,
}) => {
  setFlag("all");
  sql(`
    update public.hotels set status = 'published', is_active = true, reject_reason = null, title = '${OWN.title}'
      where id = '${OWN.hotel}';
    insert into public.hotel_hosts (id, name, whatsapp, region_id)
      values ('${LONE.host}', 'Э2Э Бермет', '996700300506', '${CHUY}');
    insert into public.hotels (id, host_id, kind, title, title_en, slug, description, region_id, place, photos, status, is_active)
      values ('${LONE.hotel}', '${LONE.host}', 'house', '${LONE.title}', 'House by the gorge', 'e2e-dom-u-ushchelya',
        'Дом целиком: две спальни, кухня, баня и сад с яблонями у самой реки.', '${CHUY}', 'Ала-Арча, 2 км от ворот',
        '{${PHOTOS.join(",")}}', 'published', true);
    insert into public.hotel_units (id, hotel_id, kind, title, quantity, max_guests, price, price_basis, meals)
      values ('${LONE.unit}', '${LONE.hotel}', 'house', 'Весь дом', 1, 6, 3000, 'unit', 'none');
  `);

  // 1. The owner has Telegram: the request goes to them, the refusal — to the guest in Kyrgyz.
  const own = await request(OWN.unit, 40, "ky", {
    p_quantity: 2,
    p_guests: 5,
    p_total: 12_000,
    p_comment: "Кечинде келебиз",
  });
  const toHost = await heard(HOST.chat, "Новая заявка на жильё");
  expect(toHost.text).toContain(`«${OWN.title}»`);
  expect(toHost.text).toContain("Юрта на четверых × 2");
  expect(toHost.text).toContain("ночей: 2 · гостей: 5");
  expect(toHost.text).toContain("Сумма: 12 000 сом");
  expect(toHost.text).toContain("Гость: Анна &lt;Б&gt;, +996 555 300 503");
  expect(toHost.text).toContain("Комментарий: Кечинде келебиз");
  expect(toHost.text).not.toContain("Владелец:");
  expect(target(toHost, "Написать гостю в WhatsApp")).toBe("https://wa.me/996555300503");
  expect(target(toHost, "Открыть заявки")).toMatch(/\/hotel-cabinet\?tab=requests$/);
  await as(HOST, "host_answer_hotel_request", {
    p_id: own,
    p_status: "rejected",
    p_message: "Бул күндөрү бош эмес",
  });
  const refused = await heard(GUEST.chat, "Турак жайга өтүнмөңүз кабыл алынган жок");
  expect(refused.text).toContain("Төрт кишилик боз үй × 2");
  expect(refused.text).toContain("Ээси жазат: Бул күндөрү бош эмес");
  expect(target(refused, "Менин өтүнмөлөрүм")).toMatch(/\/ky\/account\/bookings\?tab=hotels$/);
  expect(buttons(refused)).toHaveLength(1);

  // 2. The owner has no account: the team is asked and answers in the panel.
  await request(LONE.unit, 40, "en", { p_comment: "A cot, please" });
  const toTeam = await heard(MOD.chat, "Владелец: Э2Э Бермет");
  expect(toTeam.text).toContain("ответьте гостю в админке");
  expect(target(toTeam, "Написать владельцу в WhatsApp")).toBe("https://wa.me/996700300506");
  expect(target(toTeam, "Открыть заявки")).toMatch(/\/admin\/hotels\?tab=requests$/);

  await signIn(page, MOD.email);
  await open(page, "/admin/hotels?tab=requests");
  await expect(tab(page, "Заявки гостей")).toContainText("1");
  const waiting = page.getByTestId("hotel-request");
  await expect(waiting).toHaveCount(1);
  await expect(waiting).toContainText("A cot, please");
  await expect(waiting).toContainText("Э2Э Бермет");
  await expect(waiting).toContainText("Ответить должна команда");
  await waiting.getByRole("button", { name: "Принять" }).click();
  await expect(waiting).toHaveCount(0);
  const accepted = await heard(GUEST.chat, "your stay request is accepted");
  expect(accepted.text).toContain("«House by the gorge»");
  expect(accepted.text).toContain("Address: Ала-Арча, 2 км от ворот");
  expect(accepted.text).toContain("You pay the owner on the spot.");
  expect(target(accepted, "Message the owner on WhatsApp")).toBe("https://wa.me/996700300506");
  expect(target(accepted, "Open the property")).toMatch(/\/en\/hotels\/e2e-dom-u-ushchelya$/);

  // The team cancels it for the owner, with a reason.
  await filter(page, "Принятые");
  await waiting.getByRole("button", { name: "Отменить заявку" }).click();
  await dialog(page).getByRole("textbox").fill("The heating is broken");
  await dialog(page).getByRole("button", { name: "Отменить заявку" }).click();
  await expect(waiting).toHaveCount(0);
  const cancelled = await heard(GUEST.chat, "The owner cancelled your stay request");
  expect(cancelled.text).toContain("The owner writes: The heating is broken");

  // 3. The guest cancels; 4. nobody answers before the day of arrival.
  const [mine, lone] = [
    await request(OWN.unit, 60, "ru"),
    await request(LONE.unit, 60, "ru", { p_comment: null }),
  ];
  await as(HOST, "host_answer_hotel_request", {
    p_id: mine,
    p_status: "accepted",
    p_message: null,
  });
  await as(GUEST, "cancel_hotel_request", { p_id: mine });
  await as(GUEST, "cancel_hotel_request", { p_id: lone });
  sql(`
    insert into public.hotel_requests (hotel_id, unit_id, user_id, hotel_title, unit_title, price_basis, meals,
      check_in, check_out, nights, quantity, guests, name, phone, night_prices, total, status, lang)
    values ('${OWN.hotel}', '${OWN.unit}', '${GUEST.id}', '${OWN.title}', 'Юрта на четверых', 'unit', 'none',
      '${day(0)}', '${day(1)}', 1, 1, 2, 'Анна', '+996555300503', '{3000}', 3000, 'new', 'ru');
    select public.hotels_expire();
  `);
  const gone = await heard(HOST.chat, "Гость отменил заявку на жильё");
  expect(gone.text).toContain("Эти места снова свободны");
  expect(target(gone, "Открыть заявки")).toMatch(/\/hotel-cabinet\?tab=requests$/);
  const goneForTeam = await heard(MOD.chat, "Гость отменил заявку на жильё");
  expect(goneForTeam.text).toContain("Владелец: Э2Э Бермет");
  expect(goneForTeam.text).not.toContain("снова свободны");
  const expired = await heard(GUEST.chat, "Владелец не ответил на заявку на жильё");
  expect(target(expired, "Мои заявки")).toMatch(/[^y]\/account\/bookings\?tab=hotels$/);
});

test("reviews: the owner hears of one; a report is dismissed, another hides the review", async ({
  page,
}) => {
  setFlag("all");
  const past = sql(`
    insert into public.hotel_requests (hotel_id, unit_id, user_id, hotel_title, unit_title, price_basis, meals,
      check_in, check_out, nights, quantity, guests, name, phone, night_prices, total, status, status_at, lang)
    values ('${OWN.hotel}', '${OWN.unit}', '${GUEST.id}', '${OWN.title}', 'Юрта на четверых', 'unit', 'none',
      '${day(-5)}', '${day(-3)}', 2, 1, 2, 'Анна', '+996555300503', '{3000,3000}', 6000, 'accepted', now(), 'ru')
    returning id`);
  const review = await as(GUEST, "submit_hotel_review", {
    p_request: past,
    p_rating: 2,
    p_text: "Печка не грела, а хозяин <ушёл> спать в девять вечера.",
    p_lang: "ru",
  });
  const news = await heard(HOST.chat, "Новый отзыв о жилье");
  expect(news.text).toContain("★★☆☆☆");
  expect(news.text).toContain("хозяин &lt;ушёл&gt; спать");
  expect(target(news, "Открыть отзывы")).toMatch(/\/hotel-cabinet\?tab=reviews$/);

  // One person reports a review once: the second report is somebody else's.
  // The owner does it in the cabinet, a visitor — on the property's page.
  await signIn(page, HOST.email);
  await open(page, "/hotel-cabinet?tab=reviews");
  await page
    .getByTestId("hotel-review")
    .filter({ hasText: "Печка не грела" })
    .getByRole("button", { name: "Пожаловаться" })
    .click();
  await dialog(page).getByRole("radio", { name: "Другое" }).click();
  await dialog(page).getByRole("textbox").fill("Это неправда");
  await dialog(page).getByRole("button", { name: "Отправить жалобу" }).click();
  await expect(dialog(page)).toContainText("Спасибо");
  await signOut(page);
  await signIn(page, MOD.email);
  await open(page, "/admin/hotels?tab=reports");
  await expect(tab(page, "Жалобы")).toContainText("1");
  const card = page.getByTestId("admin-hotel-report");
  await expect(card).toContainText("Печка не грела");
  await expect(card).toContainText("Это неправда");
  await card.getByRole("button", { name: "Отклонить жалобу" }).click();
  await expect(card).toHaveCount(0);

  await as(OTHER, "report_hotel_review", {
    p_id: review,
    p_reason: "insult",
    p_comment: "Оскорбляет людей",
  });
  await open(page, "/admin/hotels?tab=reports");
  await card.getByRole("button", { name: "Скрыть отзыв" }).click();
  await dialog(page).getByRole("button", { name: "Скрыть" }).click();
  await expect(card).toHaveCount(0);
  expect(sql(`select status from public.hotel_reviews where id = '${review}'`)).toBe("hidden");
  await filter(page, "Принятые");
  await card.getByRole("button", { name: "Показать отзыв" }).click();
  await expect(card.getByRole("button", { name: "Скрыть отзыв" })).toBeVisible();
  expect(sql(`select status from public.hotel_reviews where id = '${review}'`)).toBe("published");
});

test("the journal names every action in words; no message of the bot is stuck", async ({
  page,
}) => {
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin/log?action=hotels");
  const rows = page.locator("table.admin-table tbody tr");
  await expect(rows.first()).toBeVisible();
  for (const label of [
    "Анкета жилья одобрена",
    "Анкета жилья отклонена",
    "Владелец жилья добавлен",
    "Объект опубликован",
    "Объект отклонён или снят с сайта",
    "Заявка на жильё принята",
    "Отзыв о жилье скрыт",
    "Жалоба на отзыв о жилье отклонена",
  ])
    await expect(rows.filter({ hasText: label }).first(), label).toBeVisible();
  // No code of an action, of an object or of a field is left without its words.
  await expect(page.locator("#main")).not.toContainText(/hotels\.|[a-z]+_[a-z]+/);
  // What a decision was about is named, not shown as wiped out.
  await expect(rows.filter({ hasText: "Анкета жилья одобрена" }).first()).toContainText(
    "имя: Э2Э Токтогул",
  );
  await expect(rows.filter({ hasText: "Анкета жилья одобрена" }).first()).not.toContainText("→ —");
  await expect(rows.filter({ hasText: "Объект опубликован" }).first()).not.toContainText("удалён");

  expect(
    sql(`select count(distinct kind) || ' ' || count(*) filter (where status <> 'sent')
      from public.telegram_shop_notifications where kind like 'hotel_%'`),
    "all eight kinds were sent",
  ).toBe("8 0");
  // The team's messages never reach the owner's or the guest's chat.
  for (const chat of [HOST.chat, GUEST.chat])
    expect((await sentTo(chat)).filter((c) => c.text?.includes("админке"))).toHaveLength(0);
});

test("two people at once, a stale link, an owner's page left with something typed", async ({
  page,
}) => {
  setFlag("all");
  await signIn(page, "admin@e2e.kg");

  // Someone has answered already: the card does not stay «Новая».
  const taken = await request(LONE.unit, 90, "ru");
  setFlag("staff");
  await open(page, "/admin/hotels?tab=requests");
  await expect(page.getByTestId("admin-hotels-flag-note")).toContainText("скрыт от посетителей");
  const waiting = page.getByTestId("hotel-request");
  await expect(waiting).toHaveCount(1);
  await as(MOD, "host_answer_hotel_request", {
    p_id: taken,
    p_status: "accepted",
    p_message: null,
  });
  await waiting.getByRole("button", { name: "Принять" }).click();
  await expect(page.getByText("Заявка уже обработана")).toBeVisible();
  await expect(waiting).toHaveCount(0);

  // A property is never filled in under another owner's name.
  await open(page, `/admin/hotels?host=${LONE.host}&hotel=${OWN.hotel}`);
  await expect(page.getByText("У этого владельца нет такого объекта.")).toBeVisible();
  await expect(page.locator("#hotel-title")).toHaveCount(0);

  // From one owner's new property straight to another's: what is typed asks first and stays behind.
  await open(page, `/admin/hotels?host=${OWN.host}&hotel=new`);
  await page.getByRole("button", { name: "К объектам" }).click();
  await page.getByRole("button", { name: "К владельцам" }).click();
  await hostRow(page, "Э2Э Бермет").getByRole("button", { name: "Объекты и календарь" }).click();
  await page.getByRole("button", { name: "Добавить объект" }).click();
  await page.locator("#hotel-title").fill("Дом Бермет");
  await page.evaluate(() => history.go(-4));
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(page.getByText("Вы заполняете за владельца «Э2Э Токтогул».")).toBeVisible();
  await expect(page.locator("#hotel-title")).toHaveValue("");

  // Whose cabinet it is now — in the journal, in words.
  await open(page, `/admin/hotels?host=${LONE.host}`);
  await page.getByRole("button", { name: "Изменить данные" }).click();
  await dialog(page).locator("#hotel-owner-account").fill("@hotels_stranger");
  await dialog(page).getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByTestId("admin-hotel-owner")).toContainText("@hotels_stranger");
  await open(page, "/admin/log?action=hotels");
  const change = page
    .locator("table.admin-table tbody tr")
    .filter({ hasText: "Владелец жилья изменён" })
    .first();
  await expect(change).toContainText("аккаунт: нет → привязан");
  await expect(
    page
      .locator("table.admin-table tbody tr")
      .filter({ hasText: "Владелец жилья добавлен" })
      .first(),
  ).toContainText("область: Чуйская область");
});

test("390 px: every tab, an owner's page and the dialogs fit the phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, MOD.email);
  // The longest name there can be, in one word.
  sql(`update public.hotel_hosts set name = 'Э2Э ' || repeat('Щ', 116) where id = '${OWN.host}'`);
  for (const query of [
    "",
    "?tab=items&status=all",
    "?tab=requests&status=all",
    "?tab=reports&status=all",
    "?tab=hosts",
    `?host=${OWN.host}`,
    `?host=${OWN.host}&tab=calendar&hotel=${OWN.hotel}`,
    `?host=${OWN.host}&hotel=${OWN.hotel}`,
  ]) {
    await open(page, `/admin/hotels${query}`);
    await expectNoSideScroll(page, `/admin/hotels${query}`);
  }
  // The longest dialog scrolls inside the screen: its buttons can be reached.
  await open(page, "/admin/hotels?tab=hosts");
  await page.getByRole("button", { name: "Добавить владельца" }).click();
  const save = dialog(page).getByRole("button", { name: "Сохранить" });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport({ ratio: 1 });
  const box = (await dialog(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
});
