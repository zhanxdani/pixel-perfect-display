#!/usr/bin/env node
// Lesson 2 — «Как найти интересный тур» (docs/tutorials-videos-plan.md, «Промпт 2»).
// A guest with a phone: the search line of the home page, the chips of tour
// types, «Фильтры», the sorting and «Схема регионов».
//
//   node scripts/tutorials/find-tour.mjs   →   tutorial-videos/02-find-tour/
import { tutorial } from "./lib.mjs";

await tutorial({
  number: 2,
  slug: "find-tour",
  audience: "tourist",
  title: {
    ru: "Как найти интересный тур",
    en: "How to find a tour",
    ky: "Кызыктуу турду кантип табуу керек",
  },
  description: {
    ru: "На главной в строке поиска напишите место, вид отдыха, срок или бюджет. В каталоге выберите тип тура, в «Фильтрах» — область, длительность, цену и рейтинг, в «Сортировке» — например, «Сначала дешевле». «Схема регионов» покажет туры по областям. Вошедшим на телефоне каталог открывает вкладка «Поиск».",
    en: "On the home page, type a place, a kind of trip, how long or how much into the search line. In the catalogue, choose a tour type; in “Filters” — a region, the duration, the price and the rating; in “Sort by” — for example, “Price: low to high”. “Region map” shows tours by region. Signed in on a phone, you open the catalogue with the “Explore” tab.",
    ky: "Башкы беттеги издөө сабына жерди, эс алуунун түрүн, мөөнөтүн же бюджетин жазыңыз. Каталогдон турдун түрүн, «Чыпкалардан» — аймакты, узактыгын, баасын жана рейтингин, «Иреттөөдөн» — мисалы, «Арзандан кымбатка» дегенди тандаңыз. «Аймактар схемасы» турларды облустар боюнча көрсөтөт. Телефондон кирген колдонуучуларга каталогду «Издөө» өтмөгү ачат.",
  },
  user: null,
  warm: ["/tours", "/tours/issyk-kul-yurt-camp"],
  start: "/",
  async record(t) {
    const page = t.page;

    t.scene("Главная: строка поиска → «Иссык-Куль» → компас");
    await t.caption("Ищите по месту\nили названию", { at: "top" });
    await t.pause(900);
    await t.type(page.getByRole("searchbox").first(), "Иссык-Куль", { delay: 90, pause: 700 });
    await t.tap(page.getByRole("search").locator("button[type=submit]"), { pause: 1500 });

    t.scene("Каталог: чипы типа тура → «Озёра»");
    await t.caption("Выберите,\nкакой тур хотите");
    const chip = page.getByRole("button", { name: /^Озёра/ });
    await chip.evaluate((el) =>
      el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }),
    );
    await t.pause(900);
    await t.tap(chip, { pause: 1600 });

    t.scene("«Фильтры»: «Где», «Сколько длится», «Цена за человека», «Рейтинг 4,5+»");
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: /^Фильтры/ }).last(), { pause: 900 });
    const sheet = page.getByRole("dialog");
    const scroller = sheet.locator(".overflow-y-auto").first();
    await t.caption("«Где» — отметьте\nобласть на схеме");
    await t.pause(700);
    await t.tap(sheet.getByRole("button", { name: /Иссык-Кульская/ }), { pause: 1300 });
    await t.scrollBy(240, { within: scroller, pause: 300 });
    await t.caption("Длительность, цена\nи рейтинг — здесь же", { at: "top" });
    await t.tap(sheet.getByRole("button", { name: "2–3 дня" }), { pause: 700 });
    await t.type(sheet.getByLabel("до, сом"), "13000", { delay: 90, pause: 600 });
    await t.tap(sheet.getByRole("button", { name: "Рейтинг 4,5+" }), { pause: 1200 });
    await t.caption(null);
    await t.tap(sheet.getByRole("button", { name: /^Показать/ }), { pause: 1300 });

    t.scene("«Сортировка» → «Сначала дешевле»");
    await t.scrollTo(page.locator("main select").first(), { at: 0.16, pause: 500 });
    await t.caption("Сортировка:\n«Сначала дешевле»");
    await t.pause(500);
    await t.choose(
      page.locator("main select").first(),
      { label: "Сначала дешевле" },
      { pause: 2000 },
    );

    t.scene("«Схема регионов» → туры области → «Списком»");
    await t.caption("«Схема регионов» —\nтуры по областям");
    await t.tap(page.getByRole("button", { name: "Схема регионов" }), { pause: 1800 });
    await t.scrollBy(230, { pause: 1300 });
    await t.tap(page.getByRole("button", { name: "Списком" }).last(), { pause: 1200 });

    t.scene("Карточка тура → страница тура");
    await t.caption("Нажмите на тур, чтобы\nузнать подробности", { at: "top" });
    const card = page.locator('main a[href^="/tours/"]').first();
    await t.scrollTo(card, { at: 0.3, pause: 900 });
    await t.poster();
    await t.tap(card.getByRole("heading").first(), { pause: 300 });
    await page.getByRole("button", { name: "Оставить заявку" }).first().waitFor();
    await t.pause(2300);
  },
});
