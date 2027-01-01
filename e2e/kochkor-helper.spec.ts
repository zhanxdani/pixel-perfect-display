import { expect, test, type Locator, type Page } from "@playwright/test";
import { open, signIn, sql } from "./support/helpers";

// The ram helper in the corner (docs/kochkor-helper.md): rules only, no AI.
// Picking a tour uses the catalog's filters, the packing list follows the
// answers and keeps its ticks, typed questions open a button or search tours.

const HORSE = { id: "e3000000-0000-0000-0000-000000000002", tour: "Конный тур в Чон-Кемин" };
const HIKE = "Поход в ущелье Ала-Арча";

const button = (page: Page) => page.getByTestId("kochkor-button");
const panel = (page: Page) => page.getByTestId("kochkor-panel");
const chips = (page: Page) => panel(page).getByTestId("kochkor-chips");
const chip = (page: Page, name: string) => chips(page).getByRole("button", { name, exact: true });
const pack = (page: Page) => panel(page).getByTestId("kochkor-pack").last();

async function openRam(page: Page) {
  await button(page).click();
  await expect(chip(page, "🧭 Подобрать тур")).toBeVisible();
}

async function pick(page: Page, ...names: string[]) {
  for (const name of names) await chip(page, name).click();
}

async function ask(page: Page, text: string) {
  const input = panel(page).getByRole("textbox");
  await input.fill(text);
  await input.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("tourricon:install-dismissed", new Date().toISOString()),
  );
});

test("a guest opens the ram: a greeting and eight buttons; Esc closes it", async ({ page }) => {
  await open(page, "/");
  await openRam(page);
  await expect(panel(page)).toContainText("Я барашек Tourricon");
  await expect(chips(page).getByRole("button")).toHaveText([
    "🧭 Подобрать тур",
    "🎒 Что взять с собой",
    "❓ Помощь по сайту",
    "🔥 Популярное сейчас",
    "🌤 Когда лучше ехать",
    "🙋 Позвать человека",
    "🗣 Фразы на кыргызском",
    "🎲 Какой вы путешественник?",
  ]);
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(button(page)).toBeFocused();
});

test("«Подобрать тур»: four questions, tours by the catalog's filters, the same address in the catalog", async ({
  page,
}) => {
  await open(page, "/");
  await openRam(page);
  await pick(page, "🧭 Подобрать тур");
  await expect(panel(page)).toContainText("Что вам ближе?");
  // Only kinds of tours that have tours on the site, plus «Не важно».
  await expect(chip(page, "Походы")).toBeVisible();
  await expect(chip(page, "Не важно")).toBeVisible();
  await pick(page, "Конные туры");
  await expect(panel(page)).toContainText("Сколько времени в запасе?");
  await pick(page, "Один день");
  await expect(panel(page)).toContainText("Какой бюджет на человека?");
  await pick(page, "до 15 000 сом");
  await expect(panel(page)).toContainText("Как хотите ехать?");
  await pick(page, "В группе с другими");

  await expect(panel(page)).toContainText(/Подходящих туров: \d+\./);
  await expect(
    panel(page).getByTestId("kochkor-tour").filter({ hasText: HORSE.tour }),
  ).toBeVisible();
  await expect(panel(page).getByTestId("kochkor-tour").filter({ hasText: HIKE })).toHaveCount(0);

  const all = panel(page).getByRole("link", { name: /Все подходящие туры в каталоге/ });
  const href = new URL((await all.getAttribute("href"))!, "http://x");
  expect(href.pathname).toBe("/tours");
  expect(Object.fromEntries(href.searchParams)).toEqual({
    sort: "popular",
    category: HORSE.id,
    max_hours: "24",
    price_max: "15000",
    format: "group",
  });
  await all.click();
  await expect(page).toHaveURL(/\/tours\?.*category=/);
  await expect(page.getByRole("link").filter({ hasText: HORSE.tour }).first()).toBeVisible();
});

test("nothing exact: the answers are loosened and the ram says so", async ({ page }) => {
  await open(page, "/");
  await openRam(page);
  await pick(page, "🧭 Подобрать тур", "Походы", "4 дня и больше", "Не важно", "Не важно");
  await expect(panel(page)).toContainText("Точно под все ответы туров пока нет");
  await expect(panel(page).getByTestId("kochkor-tour").filter({ hasText: HIKE })).toBeVisible();

  // «Оставить запрос»: the month, then a request without the person.
  sql("delete from public.tour_requests where true");
  await pick(page, "📝 Оставить запрос");
  await expect(panel(page)).toContainText("Когда хотите поехать?");
  await pick(page, "Пока не знаю");
  await expect(panel(page)).toContainText("Записал запрос");
  expect(
    sql(`select c.slug || '|' || r.duration || '|' || coalesce(r.month::text, '-') || '|' || r.lang
         from public.tour_requests r join public.categories c on c.id = r.category_id`),
  ).toBe("hiking|long|-|ru");

  // The staff and tour operators see what is looked for.
  await signIn(page, "admin@e2e.kg");
  await open(page, "/admin");
  const demand = page.getByTestId("tour-demand");
  await expect(demand).toContainText("Что ищут туристы");
  await expect(demand).toContainText("Походы · 4 дня и больше");
  await expect(demand).toContainText("1 запрос");
  sql("delete from public.tour_requests where true");
});

test("«Что взять с собой»: the list follows the answers and keeps its ticks after a reload", async ({
  page,
}) => {
  await open(page, "/");
  await openRam(page);
  await pick(page, "🎒 Что взять с собой", "Поход", "Лето", "В палатке");
  await expect(pack(page)).toContainText("Спальник");
  await expect(pack(page)).toContainText("Рюкзак на 20–30 литров");
  await expect(pack(page)).toContainText("Средство от комаров");
  await expect(pack(page)).not.toContainText("Таблетки от укачивания");
  await expect(pack(page)).not.toContainText("Термобельё");

  const passport = pack(page).getByRole("checkbox", { name: "Паспорт или ID-карта" });
  await passport.click();
  await expect(passport).toHaveAttribute("aria-checked", "true");

  // The chat stays for the tab, the ticks stay in the browser.
  await page.reload();
  await button(page).click();
  await expect(pack(page).getByRole("checkbox", { name: "Паспорт или ID-карта" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  await pick(page, "↺ В начало", "🎒 Что взять с собой", "На джипе", "Зима", "Без ночёвки");
  await expect(pack(page)).toContainText("Таблетки от укачивания");
  await expect(pack(page)).toContainText("Термобельё");
  await expect(pack(page)).not.toContainText("Спальник");
  await expect(pack(page)).not.toContainText("Средство от комаров");
});

test("help, seasons, a person and «Популярное»", async ({ page }) => {
  await open(page, "/");
  await openRam(page);
  await pick(page, "❓ Помощь по сайту", "Как отменить заявку");
  await expect(panel(page)).toContainText("нажмите «Отменить заявку»");
  await expect(panel(page).getByRole("link", { name: /Мои заявки/ })).toHaveAttribute(
    "href",
    "/account/bookings",
  );

  await pick(page, "↺ В начало", "🌤 Когда лучше ехать", "Сон-Куль");
  await expect(panel(page)).toContainText("около 3000 м");
  // «Погода сейчас» from MET Norway (the stand-in's forecast), with the credit.
  await expect(panel(page)).toContainText(
    "🌡 Сейчас · Сон-Куль: +7°, переменная облачность. За сутки: +2…+14°.",
  );
  await expect(panel(page).getByTestId("kochkor-credit")).toHaveText("Погода: MET Norway");
  expect((await page.request.get("/api/weather/atlantis")).status()).toBe(404);

  await pick(page, "↺ В начало", "🙋 Позвать человека");
  await expect(panel(page).getByRole("link", { name: /Контакты Tourricon/ })).toHaveAttribute(
    "href",
    "/about#contacts",
  );

  await pick(page, "↺ В начало", "🔥 Популярное сейчас");
  await expect(panel(page)).toContainText("Сейчас чаще всего смотрят");
  await expect(panel(page).getByTestId("kochkor-tour").first()).toBeVisible();
});

test("typed questions: a topic opens its button, a place with «когда» its season, the rest is a tour search", async ({
  page,
}) => {
  await open(page, "/");
  await openRam(page);
  await ask(page, "Что взять в горы?");
  await expect(panel(page)).toContainText("Какой будет тур?");
  await ask(page, "когда лучше ехать на Сон-Куль");
  await expect(panel(page)).toContainText("Юрточные лагеря работают только летом");
  await ask(page, "Ала-Арча");
  await expect(panel(page)).toContainText("Вот что нашёл по запросу «Ала-Арча»");
  await expect(panel(page).getByTestId("kochkor-tour").filter({ hasText: HIKE })).toBeVisible();
  await ask(page, "щщщзз");
  await expect(panel(page)).toContainText("Пока не понял вопрос");
  await expect(chip(page, "🙋 Позвать человека")).toBeVisible();
});

test("a typed question finds the tours the catalog shows for the same words, in the same order", async ({
  page,
}) => {
  const cards = panel(page).getByTestId("kochkor-tour");
  const hrefs = (links: Locator) =>
    links.evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
  for (const { path, name, questions } of [
    {
      path: "",
      name: "🧭 Подобрать тур",
      questions: ["Рядом с Бишкеком на 1 день", "до 3000 сом", "Ала-Арча до $50", "верхом"],
    },
    {
      path: "/en",
      name: "🧭 Pick a tour",
      questions: ["horse riding", "Ala-Archa under $50", "under 1000 dollars"],
    },
    { path: "/ky", name: "🧭 Тур тандоо", questions: ["ат менен", "3000 сомго чейин"] },
  ]) {
    for (const q of questions) {
      await page.goto("about:blank");
      await open(page, `${path}/tours?q=${encodeURIComponent(q)}`);
      const list = page.locator(`main section ul li a[href^='${path}/tours/']:has(h3)`);
      await expect(list.first()).toBeVisible();
      const shown = [...new Set(await hrefs(list))].slice(0, 3);
      await page.evaluate(() => sessionStorage.clear());
      await page.reload();
      await button(page).click();
      await expect(chip(page, name)).toBeVisible();
      await ask(page, q);
      await expect(cards.first(), q).toBeVisible();
      expect(await hrefs(cards), q).toEqual(shown);
    }
  }
});

test("a question asked in full is answered as found, and the rates that failed once are asked for again", async ({
  page,
}) => {
  await open(page, "/");
  await openRam(page);
  await ask(page, "есть ли туры в Ала-Арчу?");
  await expect(panel(page)).toContainText("Вот что нашёл по запросу «есть ли туры в Ала-Арчу?»");
  await page.route("**/api/rates", (route) => route.fulfill({ status: 503 }));
  const cards = panel(page).getByTestId("kochkor-tour");
  // Without the rates the sum is left out: every tour of the place.
  await ask(page, "Ала-Арча до $1");
  await expect(panel(page)).toContainText("Вот что нашёл по запросу «Ала-Арча до $1»");
  await expect(cards.filter({ hasText: HIKE }).last()).toBeVisible();
  await page.unroute("**/api/rates");
  await ask(page, "Ала-Арча до $2");
  await expect(panel(page)).toContainText("Точно такого нет. Вот самое близкое к «Ала-Арча до $2»");
});

test("nothing exact: the ram says these are the closest; nothing to search by — it asks what to look for", async ({
  page,
}) => {
  await open(page, "/");
  await openRam(page);
  await ask(page, "на лошадях до 1000 сом");
  await expect(panel(page)).toContainText(
    "Точно такого нет. Вот самое близкое к «на лошадях до 1000 сом»",
  );
  await expect(
    panel(page).getByTestId("kochkor-tour").filter({ hasText: HORSE.tour }),
  ).toBeVisible();
  await ask(page, "какие есть туры");
  await expect(panel(page)).toContainText("Что вам ближе?");
});

test("speaks the page's language: English and Kyrgyz", async ({ page }) => {
  await open(page, "/en");
  await button(page).click();
  await expect(panel(page)).toContainText("I'm the Tourricon ram");
  await chips(page).getByRole("button", { name: "🧭 Pick a tour", exact: true }).click();
  await expect(panel(page)).toContainText("What do you like most?");
  await expect(chips(page).getByRole("button", { name: "Horse tours", exact: true })).toBeVisible();

  await page.evaluate(() => sessionStorage.clear());
  await open(page, "/ky");
  await button(page).click();
  await expect(panel(page)).toContainText("Мен Tourricon козусумун");
  await expect(
    chips(page).getByRole("button", { name: "🧭 Тур тандоо", exact: true }),
  ).toBeVisible();
});

test("the flag at the avatar: the chat goes on in another language, tours and links follow it", async ({
  page,
}) => {
  await open(page, "/");
  await openRam(page);
  const flag = panel(page).getByTestId("kochkor-lang");
  await expect(flag).toHaveAttribute("data-lang", "ru");
  await expect(flag).toHaveAccessibleName("Язык разговора: Русский");

  // The menu: the three languages, each named in itself; Esc closes the menu, not the chat.
  await flag.click();
  const menu = panel(page).getByTestId("kochkor-lang-menu");
  await expect(menu.getByRole("menuitem")).toHaveText(["Русский", "English", "Кыргызча"]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(panel(page)).toBeVisible();

  await flag.click();
  await menu.getByRole("menuitem", { name: "English" }).click();
  await expect(panel(page)).toContainText("Sure, I'll speak English from now on");
  await expect(panel(page)).toHaveAttribute("lang", "en");
  await expect(flag).toHaveAttribute("data-lang", "en");
  await expect(chip(page, "🧭 Pick a tour")).toBeVisible();
  // What was said before stays as it was.
  await expect(panel(page)).toContainText("Я барашек Tourricon");

  // Tours and links in the chat's language; the page itself stays Russian.
  await pick(page, "🔥 Popular now");
  await expect(panel(page)).toContainText("What people view and like most right now");
  await expect(panel(page).getByTestId("kochkor-tour").first()).toHaveAttribute(
    "href",
    /^\/en\/tours\//,
  );
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");

  // The choice stays with the chat: a reload, then «Начать заново».
  await page.reload();
  await button(page).click();
  await expect(panel(page).getByTestId("kochkor-lang")).toHaveAttribute("data-lang", "en");
  await panel(page).getByRole("button", { name: "Start over" }).click();
  await expect(panel(page)).toContainText("I'm the Tourricon ram");

  // Kyrgyz: no «Kyrgyz phrases» in a Kyrgyz chat.
  await panel(page).getByTestId("kochkor-lang").click();
  await panel(page)
    .getByTestId("kochkor-lang-menu")
    .getByRole("menuitem", { name: "Кыргызча" })
    .click();
  await expect(panel(page)).toContainText("Макул, эми кыргызча сүйлөйм");
  await expect(chip(page, "🧭 Тур тандоо")).toBeVisible();
  await expect(chips(page).last().getByRole("button")).toHaveCount(7);
});

test("a question in another language: the ram answers in it, says so, and offers the way back", async ({
  page,
}) => {
  await open(page, "/");
  await openRam(page);
  const flag = panel(page).getByTestId("kochkor-lang");

  await ask(page, "What should I bring for the mountains?");
  await expect(panel(page)).toContainText(
    "Looks like you're writing in English — I'll answer in English",
  );
  await expect(panel(page)).toContainText("What kind of tour?");
  await expect(flag).toHaveAttribute("data-lang", "en");
  // The way back is named in the language it returns to.
  await expect(chip(page, "↩ Вернуть русский")).toBeVisible();
  await pick(page, "↩ Вернуть русский");
  await expect(panel(page)).toContainText("Хорошо, теперь говорю по-русски");
  await expect(flag).toHaveAttribute("data-lang", "ru");
  await expect(chip(page, "🧭 Подобрать тур")).toBeVisible();

  // One word is no language: a place name in Latin letters keeps Russian.
  await ask(page, "Issyk-Kul");
  await expect(panel(page)).toContainText(
    /Вот что нашёл по запросу «Issyk-Kul»|Пока не понял вопрос/,
  );
  await expect(flag).toHaveAttribute("data-lang", "ru");

  // Kyrgyz by its letters and words; the answer is in Kyrgyz.
  await ask(page, "Ысык-Көлгө качан барса болот");
  await expect(panel(page)).toContainText("Кыргызча жазып жатасыз — кыргызча жооп берем");
  await expect(flag).toHaveAttribute("data-lang", "ky");
  await expect(chip(page, "↩ Вернуть русский")).toBeVisible();
});

test("stays out of the way: not on sign-in pages; on a phone it sits above the bottom bars", async ({
  page,
}) => {
  await open(page, "/login");
  await expect(button(page)).toHaveCount(0);
  await open(page, "/register");
  await expect(button(page)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  // The home page's strip of categories is swiped from its right edge: the
  // ram steps aside while it is on screen and comes back below it.
  await open(page, "/");
  await expect(page.getByTestId("story-strip")).toBeVisible();
  await expect(button(page)).toHaveCount(0);
  await page.mouse.wheel(0, 900);
  await expect(button(page)).toBeVisible();

  await open(page, "/tours/ala-archa-hike");
  const ram = await button(page).boundingBox();
  const book = await page
    .getByRole("button", { name: "Оставить заявку" })
    .or(page.getByRole("link", { name: "Оставить заявку" }))
    .last()
    .boundingBox();
  expect(ram && book && ram.y + ram.height <= book.y).toBe(true);

  // Full screen on a phone; a tour from the chat opens and the window gets out of the way.
  await button(page).click();
  const box = await panel(page).boundingBox();
  expect(box?.width).toBe(390);
  await pick(page, "🔥 Популярное сейчас");
  const card = panel(page).getByTestId("kochkor-tour").first();
  await expect(card).toBeVisible();
  const href = await card.getAttribute("href");
  await card.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await expect(panel(page)).toHaveCount(0);
});

test("the tour page: «Что взять в этот тур» opens the ram with the organizer's items and a list for this tour", async ({
  page,
}) => {
  sql(`update public.tours set what_to_bring = array['Налобный фонарик', 'Перекус на день']
       where slug = 'ala-archa-hike'`);
  try {
    await open(page, "/tours/ala-archa-hike");
    const card = page.getByTestId("tour-pack-card");
    await expect(card).toContainText("Что взять в этот тур");
    await card.getByRole("button", { name: "Собрать список" }).click();

    // No questions: a hike of 8 hours, no night, the season now.
    await expect(panel(page)).toContainText("Что взять в «Поход в ущелье Ала-Арча»?");
    await expect(panel(page)).toContainText(
      /Собрал список для «Поход в ущелье Ала-Арча»: поход, без ночёвки/,
    );
    await expect(pack(page)).toContainText("От организатора");
    await expect(pack(page)).toContainText("Налобный фонарик");
    await expect(pack(page)).toContainText("Перекус на день");
    await expect(pack(page)).toContainText("Треккинговые ботинки");
    await expect(pack(page)).not.toContainText("Спальник");

    // Another night: the kind and the organizer's items stay.
    await pick(page, "Другой сезон или ночёвка", "Лето", "В палатке");
    await expect(pack(page)).toContainText("Налобный фонарик");
    await expect(pack(page)).toContainText("Спальник");
  } finally {
    sql(`update public.tours set what_to_bring = '{}' where slug = 'ala-archa-hike'`);
  }
});

// HA-0023: a tour with departures gets the season of its nearest one, not today's.
test("the tour page: with a departure in January the list is for winter", async ({ page }) => {
  const hike = "e5000000-0000-0000-0000-000000000001";
  // 15 January of next year: always ahead, always winter.
  sql(`insert into public.tour_departures (tour_id, starts_on, seats)
       values ('${hike}', make_date(extract(year from now())::int + 1, 1, 15), 5)`);
  try {
    await open(page, "/tours/ala-archa-hike");
    await expect(page.getByTestId("departure").first()).toBeVisible();
    await page
      .getByTestId("tour-pack-card")
      .getByRole("button", { name: "Собрать список" })
      .click();
    await expect(panel(page)).toContainText(
      /поход, без ночёвки, зима — сезон ближайшего выезда, \S+, 15 января/,
    );
  } finally {
    sql(`delete from public.tour_departures where tour_id = '${hike}'`);
  }
});

test("the tour card is not on a trip abroad or in the admin's preview", async ({ page }) => {
  await open(page, "/tours/ala-archa-hike");
  await expect(page.getByTestId("tour-pack-card")).toBeVisible();
  // A preview of an unpublished tour (the same TourView) has no card.
  sql(`update public.tours set status = 'hidden' where slug = 'ala-archa-hike'`);
  try {
    await open(page, "/tours/ala-archa-hike");
    await expect(page.getByTestId("tour-pack-card")).toHaveCount(0);
  } finally {
    sql(`update public.tours set status = 'published' where slug = 'ala-archa-hike'`);
  }
});

test("the tour's kind of trip comes from its title when its category says nothing", async ({
  page,
}) => {
  const hike = "e5000000-0000-0000-0000-000000000001";
  // Its categories come back exactly as they were: the seed has two («Горные туры»
  // among them), and later specs (top-picks) rely on them.
  const categories = sql(
    `select coalesce(string_agg(category_id::text, ','), '') from public.tour_categories where tour_id = '${hike}'`,
  );
  sql(`update public.tours set title = 'Джип-тур по ущелью Ала-Арча', duration_hours = 72 where id = '${hike}';
       delete from public.tour_categories where tour_id = '${hike}'`);
  try {
    await open(page, "/tours/ala-archa-hike");
    await page
      .getByTestId("tour-pack-card")
      .getByRole("button", { name: "Собрать список" })
      .click();
    // Three days by jeep: not «по городу», a night in a yurt, pills for the road.
    await expect(panel(page)).toContainText(/: на джипе, в юрте/);
    await expect(pack(page)).toContainText("Таблетки от укачивания");
  } finally {
    sql(`update public.tours set title = 'Поход в ущелье Ала-Арча', duration_hours = 8 where id = '${hike}';
         insert into public.tour_categories (tour_id, category_id)
         select '${hike}', unnest(string_to_array('${categories}', ','))::uuid
         on conflict do nothing`);
  }
});

test("«⚖️ Сравнить»: the tours of a list side by side, the cheapest marked", async ({ page }) => {
  await open(page, "/");
  await openRam(page);
  await pick(page, "🔥 Популярное сейчас");
  await expect(chip(page, "⚖️ Сравнить")).toBeVisible();
  const shown = await panel(page).getByTestId("kochkor-tour").count();
  expect(shown).toBeGreaterThanOrEqual(2);
  await pick(page, "⚖️ Сравнить");
  const table = panel(page).getByTestId("kochkor-compare");
  // One column per tour (the empty corner is not a header).
  await expect(table.getByRole("columnheader")).toHaveCount(shown);
  for (const row of ["Цена", "Длится", "Рейтинг", "Формат", "Сложность", "Регион", "Включено"])
    await expect(table.getByRole("rowheader", { name: row })).toBeVisible();
  // The cheapest price is marked: the lowest of the prices in the row.
  const prices = await table
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name: "Цена" }) })
    .getByRole("cell")
    .allInnerTexts();
  const numbers = prices.map((p) => Number(p.replace(/\D/g, "")));
  const best = await table.locator("[data-best]").first().innerText();
  expect(Number(best.replace(/\D/g, ""))).toBe(Math.min(...numbers));
  // A title opens its tour.
  await table.getByRole("columnheader").first().getByRole("link").click();
  await expect(page).toHaveURL(/\/tours\/[^/?]+$/);
});

test("«🗣 Фразы на кыргызском»: the phrases with their meaning; Latin letters for foreigners; not on the Kyrgyz site", async ({
  page,
}) => {
  await open(page, "/");
  await openRam(page);
  await pick(page, "🗣 Фразы на кыргызском");
  const list = panel(page).getByTestId("kochkor-phrases");
  await expect(list).toContainText("Рахмат!");
  await expect(list).toContainText("Спасибо!");
  await expect(list).toContainText("Канча турат?");
  await expect(list).not.toContainText("Rakhmat!");

  await page.evaluate(() => sessionStorage.clear());
  await open(page, "/en");
  await button(page).click();
  await chips(page).getByRole("button", { name: "🗣 Kyrgyz phrases", exact: true }).click();
  await expect(panel(page).getByTestId("kochkor-phrases")).toContainText("Rakhmat!");
  await expect(panel(page).getByTestId("kochkor-phrases")).toContainText("How much is it?");

  await page.evaluate(() => sessionStorage.clear());
  await open(page, "/ky");
  await button(page).click();
  await expect(
    chips(page).getByRole("button", { name: "🧭 Тур тандоо", exact: true }),
  ).toBeVisible();
  await expect(chips(page).getByRole("button", { name: /Кыргызча сөз/ })).toHaveCount(0);
});
