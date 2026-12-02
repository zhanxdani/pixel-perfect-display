#!/usr/bin/env node
// Lesson 15 — «Как отвечать на заявки» (docs/tutorials-videos-plan.md, «Промпт 15»).
// «Алтын Тоо» has three new requests (stand.sql), one of them from a group of
// friends: the list, a request's panel, the chat, «Принять», «Отклонить».
//
//   node scripts/tutorials/organizer-requests.mjs   →   tutorial-videos/15-organizer-requests/
import { sql, tutorial } from "./lib.mjs";

const NEW = [16, 17, 19].map((n) => `'f6000000-0000-0000-0000-0000000000${n}'`).join(", ");
// Recording again on the same stand: the three requests are new again, the chat is empty.
sql(`delete from public.booking_messages where booking_id in (${NEW});
     update public.bookings set status = 'new', cancel_reason = null, status_changed_at = created_at
     where id in (${NEW});
     update public.group_trips set status = 'requested' where id = 'f8000000-0000-0000-0000-000000000001';
     delete from public.booking_emails`);

await tutorial({
  number: 15,
  slug: "organizer-requests",
  audience: "organizer",
  title: {
    ru: "Как отвечать на заявки",
    en: "How to answer requests",
    ky: "Өтүнмөлөргө кантип жооп берүү керек",
  },
  description: {
    ru: "Новые заявки — во вкладке «Заявки», со значком. Откройте заявку: дата, число людей, комментарий и контакты туриста; можно написать ему в WhatsApp или в чат по заявке. «Принять» — турист сразу увидит, что заявка подтверждена; «Отклонить» — с причиной. Друзья могут прислать одну заявку на всю компанию. Если подключён Telegram, заявки приходят туда с кнопками «Подтвердить» и «Отклонить», а через 12 часов без ответа — напоминание.",
    en: "New requests are in the “Requests” tab, with a badge. Open a request: the date, the number of people, the comment and the traveller's contacts; you can message them on WhatsApp or in the chat of the request. «Принять» (accept) — the traveller sees at once that the request is confirmed; «Отклонить» (reject) — with a reason. Friends can send one request for the whole group. With Telegram connected, requests come there with buttons to confirm or reject, and a reminder after 12 hours without an answer.",
    ky: "Жаңы өтүнмөлөр — «Өтүнмөлөр» өтмөгүндө, белгиси менен. Өтүнмөнү ачыңыз: күнү, кишилердин саны, комментарий жана саякатчынын байланыштары; ага WhatsApp'тан же өтүнмө боюнча чаттан жазса болот. «Принять» (кабыл алуу) — саякатчы өтүнмө ырасталганын дароо көрөт; «Отклонить» (четке кагуу) — себеби менен. Достор бүт топко бир өтүнмө жөнөтө алышат. Telegram туташтырылса, өтүнмөлөр ошол жакка ырастоо жана четке кагуу баскычтары менен келет, 12 саат жооп болбосо — эскертме.",
  },
  user: "altyn@example.com",
  warm: ["/organizer/bookings"],
  start: "/organizer",
  async record(t) {
    const page = t.page;
    const request = (text) => page.locator("main button", { hasText: text }).first();
    const panel = page.getByRole("dialog");

    t.scene("Вкладка «Заявки» со значком → список, «Все туры» и фильтр по статусу");
    await t.pause(700);
    await t.caption("Новые заявки — со значком", { at: "middle" });
    await t.pause(1500);
    await t.tap(page.getByRole("link", { name: /Заявки/ }).last(), { pause: 900 });
    await t.poster();
    await t.pause(900);
    await t.caption(null);
    await t.scrollBy(210, { pause: 900 });

    t.scene("Заявка → панель: «Турист», телефон, «Написать в WhatsApp», «Написать туристу»");
    await t.tap(request("Бегимай Токтосунова"), { pause: 1100 });
    await t.caption("В заявке — дата, люди,\nкомментарий и контакты");
    await t.pause(1500);
    await t.scrollBy(230, { within: panel, pause: 1800 });

    t.scene("«Написать туристу» → «Чат по заявке» → ответ → назад");
    await t.caption(null);
    await t.tap(panel.getByRole("button", { name: "Написать туристу" }), { pause: 1100 });
    await t.caption("Ответьте в чате\nили в WhatsApp", { at: "middle" });
    await t.fast(2, async () => {
      await t.type(panel.locator("textarea"), "Здравствуйте! Сбор в 8:00 у филармонии", {
        pause: 500,
      });
    });
    await t.tap(panel.getByRole("button", { name: "Отправить" }), { pause: 1700 });
    await t.caption(null);
    await t.tap(panel.getByRole("button", { name: "Close" }).first(), { pause: 900 });

    t.scene("«Принять»");
    await t.caption("Турист сразу увидит,\nчто заявка подтверждена", { at: "middle" });
    await t.pause(600);
    await t.tap(panel.getByRole("button", { name: "Принять" }), { pause: 2400 });
    await t.caption(null);
    await t.tap(panel.getByRole("button", { name: "Close" }).first(), { pause: 800 });

    t.scene("Другая заявка → «Отклонить» → причина → «Подтвердить»");
    await t.tap(request("Тимур Ибраев"), { pause: 1300 });
    await t.tap(panel.getByRole("button", { name: "Отклонить" }), { pause: 900 });
    const reject = page.getByRole("dialog").last();
    await t.caption("Если не можете —\nоткажите с причиной", { at: "middle" });
    await t.pause(900);
    await t.tap(reject.getByText("Даты не подходят"), { pause: 1300 });
    await t.caption(null);
    await t.tap(reject.getByRole("button", { name: "Подтвердить" }), { pause: 1500 });
    if (await panel.isVisible())
      await t.tap(panel.getByRole("button", { name: "Close" }).first(), { pause: 700 });

    t.scene("Заявка «Группа друзей · 4 чел.»");
    await t.scrollBy(-400, { pause: 400 });
    await t.tap(request("Группа друзей"), { pause: 1000 });
    await t.caption("Друзья могут прислать\nодну заявку на всех");
    await t.pause(2800);

    t.scene("Про Telegram — подписью, без его интерфейса");
    await t.caption("В Telegram заявки приходят\nс кнопками ответа");
    await t.pause(2600);
    await t.caption("Нет ответа 12 часов —\nпридёт напоминание");
    await t.pause(2600);
  },
});
