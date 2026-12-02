#!/usr/bin/env node
// Lesson 3 — «Как посмотреть подробности тура» (docs/tutorials-videos-plan.md, «Промпт 3»).
// A guest with a phone on a tour page: the photos, the organizer, the key
// facts, the programme, what is included, the reviews, the departures.
//
//   node scripts/tutorials/tour-page.mjs   →   tutorial-videos/03-tour-page/
import { tutorial } from "./lib.mjs";

await tutorial({
  number: 3,
  slug: "tour-page",
  audience: "tourist",
  title: {
    ru: "Как посмотреть подробности тура",
    en: "How to read a tour page",
    ky: "Тур жөнүндө толук маалыматты кантип көрүү керек",
  },
  description: {
    ru: "Галерея на весь экран, главное о туре — длительность, группа, сложность, старт, — программа по дням, что включено, отзывы и организатор. Внизу — цена за человека, ближайшие выезды со свободными местами и кнопки «Оставить заявку» и «Написать в WhatsApp».",
    en: "The full-screen gallery, the key facts — duration, group size, difficulty, start — the day-by-day itinerary, what is included, reviews and the organizer. At the bottom: the price per person, upcoming departures with free seats, and the “Send a request” and “Message on WhatsApp” buttons.",
    ky: "Толук экрандагы галерея, тур жөнүндө негизгиси — узактыгы, топ, татаалдыгы, башталышы, — күндөр боюнча программа, эмне кирет, пикирлер жана уюштуруучу. Ылдыйда — бир кишинин баасы, бош орундары бар жакынкы чыгуулар жана «Өтүнмө калтыруу» менен «WhatsApp аркылуу жазуу» баскычтары.",
  },
  user: null,
  warm: ["/organizers/altyn-too"],
  start: "/tours/son-kul-yurts",
  async record(t) {
    const page = t.page;
    const heading = (name) => page.getByRole("heading", { name, exact: true });

    t.scene("Фото: нажать на фото → на весь экран → пролистать → закрыть");
    await t.caption("Листайте фото тура");
    await t.pause(900);
    await t.tap(page.getByRole("button", { name: "Фото 1" }).first(), { pause: 1100 });
    const photo = page.getByRole("dialog").locator("img").first();
    await t.swipe(photo, { dx: -200, pause: 1000 });
    await t.swipe(photo, { dx: -200, pause: 1000 });
    await t.tap(page.getByRole("dialog").getByRole("button", { name: "Закрыть" }), { pause: 800 });

    t.scene("Имя организатора → страница организатора → назад");
    await t.caption("Кто проводит тур —\nна странице организатора", { at: "top" });
    await t.scrollTo(page.getByRole("link", { name: "Алтын Тоо" }).first(), {
      at: 0.6,
      pause: 500,
    });
    await t.tap(page.getByRole("link", { name: "Алтын Тоо" }).first(), { pause: 1500 });
    await t.scrollBy(520, { pause: 1300 });
    await t.scrollBy(600, { pause: 1300 });
    await t.caption(null);
    await page.goBack();
    await page.getByRole("heading", { level: 1 }).waitFor();
    await t.pause(700);

    t.scene("Карточка «Длительность / Группа / Формат / Сложность / Старт / Финиш»");
    await t.scrollTo(page.getByText("Длительность", { exact: true }).first(), {
      at: 0.22,
      pause: 300,
    });
    await t.caption("Главное — в одном блоке");
    await t.pause(2600);

    t.scene("«Программа»: «День 1», «День 2»");
    await t.scrollTo(heading("Программа"), { at: 0.14, pause: 300 });
    await t.caption("Что будет по дням");
    await t.pause(1700);
    await t.scrollBy(300, { pause: 1500 });

    t.scene("«Включено / Не включено / Что взять с собой»");
    await t.scrollTo(heading("Включено"), { at: 0.14, pause: 300 });
    await t.caption("Что входит в цену\nи что взять с собой");
    await t.pause(1500);
    await t.scrollBy(300, { pause: 1700 });

    t.scene("«Отзывы»");
    await t.scrollTo(heading("Отзывы"), { at: 0.14, pause: 300 });
    await t.caption("Отзывы тех, кто уже ездил");
    await t.pause(1500);
    await t.scrollBy(330, { pause: 1700 });

    t.scene("Цена «за человека», «Ближайшие выезды», «Оставить заявку», «Написать в WhatsApp»");
    await t.caption(null);
    await t.scrollTo(heading("Ближайшие выезды"), { at: 0.3, pause: 1500 });
    await t.scrollBy(110, { pause: 300 });
    await t.caption("Понравился тур — оставьте заявку");
    await t.pause(3300);
  },
});
