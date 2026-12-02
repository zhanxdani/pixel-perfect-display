#!/usr/bin/env node
// Lesson 4 — «Как отправить заявку организатору» (docs/tutorials-videos-plan.md, «Промпт 4»).
// Aigul (her profile is complete) sends a request for a departure, finds it in
// «Мои заявки» and asks to be told when a full departure has a seat.
//
//   node scripts/tutorials/send-request.mjs   →   tutorial-videos/04-send-request/
import { sql, tutorial } from "./lib.mjs";

const AIGUL = "e0000000-0000-0000-0000-000000000003";
// Recording again on the same stand: her requests of the take before are gone.
sql(`delete from public.departure_waitlist where user_id = '${AIGUL}';
     delete from public.bookings where tourist_id = '${AIGUL}'`);

await tutorial({
  number: 4,
  slug: "send-request",
  audience: "tourist",
  title: {
    ru: "Как отправить заявку организатору",
    en: "How to send a request",
    ky: "Уюштуруучуга өтүнмөнү кантип жөнөтүү керек",
  },
  description: {
    ru: "Нажмите «Оставить заявку»: контакты подставятся из профиля. Выберите дату выезда из списка — видно, сколько мест осталось — или «Другая дата», укажите число людей и комментарий. Организатор ответит в течение 48 часов; статус — во вкладке «Поездки», в «Моих заявках». Если мест нет, нажмите «Сообщить, если освободится».",
    en: "Tap “Send a request”: your contacts come from your profile. Choose a departure date from the list — you can see how many seats are left — or “Another date”, set the number of people and add a comment. The organizer replies within 48 hours; the status is in the “Trips” tab, under “My requests”. If a departure is full, tap “Tell me if a seat frees up”.",
    ky: "«Өтүнмө калтыруу» баскычын басыңыз: байланыш маалыматтары профилден алынат. Тизмеден чыгуу күнүн тандаңыз — канча орун калганы көрүнүп турат — же «Башка күн», кишилердин санын жана комментарийди жазыңыз. Уюштуруучу 48 сааттын ичинде жооп берет; абалы — «Сапарлар» өтмөгүндөгү «Менин өтүнмөлөрүм» бөлүмүндө. Орун жок болсо, «Орун бошосо, кабарлагыла» баскычын басыңыз.",
  },
  user: "aigul@example.com",
  warm: ["/account/bookings"],
  start: "/tours/son-kul-yurts",
  async record(t) {
    const page = t.page;
    // The notice about the new terms: closed as a person closes it, before the lesson.
    await t.cut(async () => {
      await page
        .getByRole("button", { name: "Понятно" })
        .click({ timeout: 4000 })
        .catch(() => {});
    });

    t.scene("Страница тура → «Оставить заявку» → «Заявка на тур»");
    await t.pause(900);
    await t.tap(page.getByRole("button", { name: "Оставить заявку" }).first(), { pause: 1100 });
    const sheet = page.getByRole("dialog");
    const scroller = sheet.locator(".overflow-y-auto").first();
    await t.caption("Контакты подставятся\nиз профиля", { at: "top" });
    await t.pause(2600);

    t.scene("«Дата выезда»: выезд с «осталось 4 места»; есть «Другая дата»");
    await t.caption(null);
    await t.scrollBy(300, { within: scroller, pause: 300 });
    await t.caption("Выберите дату выезда —\nвидно, сколько осталось мест", { at: "top" });
    await t.pause(1400);
    await t.tap(sheet.locator("label", { hasText: "осталось 4 места" }), { pause: 1700 });

    t.scene("«Количество человек» → «+»: «2 чел. × 18 500 = 37 000 сом»");
    await t.caption(null);
    await t.scrollBy(330, { within: scroller, pause: 300 });
    await t.caption("Оплата — организатору\nнапрямую", { at: "top" });
    await t.tap(sheet.getByRole("button", { name: "Больше" }), { pause: 1500 });

    t.scene("«Комментарий» → «Отправить заявку» → «Заявка отправлена»");
    await t.fast(2, async () => {
      await t.type(sheet.locator("#bk-comment"), "Едем вдвоём. Заберёте от филармонии?", {
        pause: 600,
      });
    });
    await t.caption(null);
    await t.tap(sheet.getByRole("button", { name: "Отправить заявку" }), { pause: 400 });
    await page.getByRole("heading", { name: "Заявка отправлена" }).waitFor();
    await t.poster();
    await t.pause(2600);

    t.scene("«Мои заявки»: заявка «Ожидает подтверждения»");
    await t.tap(page.getByRole("dialog").getByRole("link", { name: "Мои заявки" }), { pause: 900 });
    await t.caption("Статус — во вкладке «Поездки»");
    await t.scrollTo(page.getByText("Ожидает подтверждения").last(), { at: 0.42, pause: 3000 });

    t.scene("Выезд «Мест нет» → «Сообщить, если освободится» → «Ждём место»");
    await t.caption(null);
    await page.goBack();
    const departures = page.getByRole("heading", { name: "Ближайшие выезды" });
    await departures.waitFor();
    await t.pause(400);
    await t.scrollTo(departures, { at: 0.16, pause: 400 });
    await t.caption("Нет мест — сообщим,\nкогда освободится");
    await t.pause(900);
    await t.tap(page.getByRole("button", { name: "Сообщить, если освободится" }), { pause: 3000 });
  },
});
