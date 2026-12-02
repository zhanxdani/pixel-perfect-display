#!/usr/bin/env node
// Lesson 13 — «Выезды: даты и места» (docs/tutorials-videos-plan.md, «Промпт 13»).
// «Алтын Тоо» adds weekly departures to a group tour, reads how many seats are
// taken, changes the seats of a departure and closes the booking for one.
// (The tour is Son-Kul: its departures already have requests and a waiting list.)
//
//   node scripts/tutorials/departures.mjs   →   tutorial-videos/13-departures/
import { sql, tutorial } from "./lib.mjs";

const TOUR = "f5000000-0000-0000-0000-000000000001";
const KEPT = [1, 2, 3].map((n) => `'f7000000-0000-0000-0000-00000000000${n}'`).join(", ");
// Recording again on the same stand: only the stand's three departures, as they were.
sql(`delete from public.tour_departures where tour_id = '${TOUR}' and id not in (${KEPT});
     update public.tour_departures set status = 'open',
       seats = case id when 'f7000000-0000-0000-0000-000000000002' then 6 else 10 end
     where id in (${KEPT});
     update public.tours set allow_custom_date = true where id = '${TOUR}'`);

/** A day `n` days from now as a date field takes it: yyyy-mm-dd. */
const day = (n) => new Date(Date.now() + n * 86400_000).toISOString().slice(0, 10);

await tutorial({
  number: 13,
  slug: "departures",
  audience: "organizer",
  title: {
    ru: "Выезды: даты и места",
    en: "Departures: dates and seats",
    ky: "Чыгуулар: күндөр жана орундар",
  },
  description: {
    ru: "У группового тура в «Турах» откройте «Выезды» и добавьте даты — по одной или сразу «Каждую неделю» — и число мест. Туристы выбирают выезд и видят, сколько мест осталось. В «Ближайших выездах» видно, сколько мест занято, сколько новых заявок и кто ждёт место. Число мест можно изменить, запись на выезд — закрыть, а заявки на другие даты — выключить.",
    en: "For a group tour, open «Выезды» (departures) in “Tours” and add the dates — one at a time or every week at once — and the number of seats. Travellers choose a departure and see how many seats are left. The list of upcoming departures shows how many seats are taken, how many new requests there are and who is waiting for a seat. You can change the number of seats, close the booking for a departure, and turn off requests for other dates.",
    ky: "Топтук турдун «Турлар» бөлүмүнөн «Выезды» (чыгуулар) барагын ачып, күндөрдү — бирден же дароо ар жума сайын — жана орундардын санын кошуңуз. Саякатчылар чыгууну тандап, канча орун калганын көрүшөт. Жакынкы чыгуулардын тизмесинде канча орун ээленгени, канча жаңы өтүнмө бар экени жана ким орун күтүп жатканы көрүнөт. Орундардын санын өзгөртүүгө, чыгууга жазылууну жабууга жана башка күндөргө өтүнмөлөрдү өчүрүүгө болот.",
  },
  user: "altyn@example.com",
  warm: ["/organizer/tours", `/organizer/tours/${TOUR}/departures`],
  start: "/organizer",
  async record(t) {
    const page = t.page;

    t.scene("«Туры» → «Выезды»");
    await t.pause(500);
    await t.tap(page.getByRole("link", { name: "Туры" }).last(), { pause: 800 });
    const departures = page.locator(`a[href$="${TOUR}/departures"]`);
    await t.scrollTo(departures, { at: 0.4, pause: 500 });
    await t.caption("Укажите даты — туристы выберут\nвыезд и увидят свободные места", {
      at: "top",
    });
    await t.pause(1500);
    await t.tap(departures, { pause: 1500 });

    t.scene("«Добавить выезды» → «Каждую неделю»: «Сб», «С», «По», «Мест» → «Добавить»");
    await t.caption(null);
    const weekly = page.getByRole("tab", { name: "Каждую неделю" });
    await t.scrollTo(weekly, { at: 0.32, pause: 300 });
    await t.tap(weekly, { pause: 900 });
    await t.caption("Сразу на несколько недель:\nдень, с какого по какое, мест", { at: "top" });
    const dates = page.locator('main input[type="date"]');
    // A phone shows its own calendar here; it is not part of the page — the date just appears.
    await t.tap(dates.nth(0), { pause: 300 });
    await dates.nth(0).fill(day(36));
    await t.pause(700);
    await t.tap(dates.nth(1), { pause: 300 });
    await dates.nth(1).fill(day(66));
    await t.pause(700);
    const seats = page.locator('main input[type="number"]').first();
    await t.tap(seats, { pause: 200 });
    await seats.fill("8");
    await t.pause(1300);
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: "Добавить", exact: true }), { pause: 2200 });

    t.scene("«Ближайшие выезды»: «занято X из Y», «новых заявок: N», «ждут место: N»");
    await t.scrollTo(page.getByRole("heading", { name: "Ближайшие выезды" }), {
      at: 0.14,
      pause: 300,
    });
    await t.caption("Здесь видно,\nсколько мест занято");
    await t.poster();
    await t.pause(2300);
    await t.scrollBy(230, { pause: 2000 });

    t.scene("У выезда: «Места» → изменить (сохраняется само); «Закрыть запись»");
    await t.caption(null);
    const first = page.getByLabel(/^Места: /).first();
    await t.scrollTo(first, { at: 0.3, pause: 300 });
    await t.tap(first, { pause: 200 });
    await t.caption("Число мест меняется\nпрямо в списке", { at: "middle" });
    await first.fill("12");
    await t.pause(700);
    // No button: the number is saved when the field is left («Готово» on a phone's keyboard).
    await page.keyboard.press("Enter");
    await t.pause(2000);
    await t.caption(null);
    const close = page.getByRole("button", { name: "Закрыть запись" }).nth(1);
    await t.scrollTo(close, { at: 0.45, pause: 300 });
    await t.caption("Мест нет —\nзакройте запись");
    await t.pause(900);
    await t.tap(close, { pause: 2200 });

    t.scene("Переключатель «Принимать заявки на другие даты»");
    await t.caption(null);
    const other = page.getByRole("switch").first();
    await t.scrollTo(other, { at: 0.3, pause: 300 });
    await t.caption("Только по расписанию?\nВыключите «другие даты»");
    await t.pause(1000);
    await t.tap(other, { pause: 2600 });
  },
});
