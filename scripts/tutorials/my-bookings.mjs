#!/usr/bin/env node
// Lesson 5 — «Мои заявки и переписка с организатором» (docs/tutorials-videos-plan.md, «Промпт 5»).
// Nurbek has a request waiting for an answer and a confirmed one: the
// statuses, the organizer's contacts, the chat and cancelling.
//
//   node scripts/tutorials/my-bookings.mjs   →   tutorial-videos/05-my-bookings/
import { sql, tutorial } from "./lib.mjs";

const NURBEK = "e0000000-0000-0000-0000-000000000005";
// Recording again on the same stand: the message of the take before is gone.
sql(`delete from public.booking_messages where sender_id = '${NURBEK}'`);

await tutorial({
  number: 5,
  slug: "my-bookings",
  audience: "tourist",
  title: {
    ru: "Мои заявки и переписка с организатором",
    en: "My requests and messages with the organizer",
    ky: "Менин өтүнмөлөрүм жана уюштуруучу менен кат алышуу",
  },
  description: {
    ru: "Во вкладке «Поездки» — «Мои заявки» со статусами: «Ожидает подтверждения», «Подтверждена». После подтверждения видны контакты организатора. «Написать организатору» открывает чат по заявке: ответ придёт туда и в Telegram. Платите организатору только после подтверждения и никому не сообщайте коды из SMS и данные карты. Если планы поменялись — «Отменить заявку».",
    en: "The “Trips” tab holds “My requests” with their statuses: “Awaiting confirmation”, “Confirmed”. Once a request is confirmed you see the organizer's contacts. “Message the operator” opens the chat of the request: the answer comes there and to Telegram. Pay the organizer only after confirmation, and never share SMS codes or card details. If your plans change, tap “Cancel request”.",
    ky: "«Сапарлар» өтмөгүндө — абалдары менен «Менин өтүнмөлөрүм»: «Ырастоону күтүүдө», «Ырасталды». Ырасталгандан кийин уюштуруучунун байланыштары көрүнөт. «Уюштуруучуга жазуу» өтүнмө боюнча чатты ачат: жооп ошол жерге жана Telegram'га келет. Уюштуруучуга ырасталгандан кийин гана төлөңүз, SMS коддорун жана картанын маалыматтарын эч кимге бербеңиз. Пландар өзгөрсө — «Өтүнмөнү жокко чыгаруу».",
  },
  user: "nurbek@example.com",
  warm: ["/account/bookings"],
  start: "/",
  async record(t) {
    const page = t.page;
    // The notice about the new terms: closed as a person closes it, before the lesson.
    await t.cut(async () => {
      await page
        .getByRole("button", { name: "Понятно" })
        .click({ timeout: 4000 })
        .catch(() => {});
    });

    t.scene("Вкладка «Поездки» → «Мои заявки»: «Ожидает подтверждения» и «Подтверждена»");
    await t.pause(700);
    await t.tap(page.getByRole("link", { name: "Поездки" }).last(), { pause: 900 });
    await t.caption("Здесь все ваши заявки\nи их статус");
    await t.poster();
    await t.pause(1200);
    await t.scrollTo(page.getByText("Ожидает подтверждения").last(), { at: 0.3, pause: 1600 });
    const confirmed = page.getByText("Подтверждена", { exact: true }).last();
    await t.scrollTo(confirmed, { at: 0.5, pause: 1500 });

    t.scene("Подтверждённая заявка: «Контакты организатора»");
    await t.caption(null);
    await t.scrollTo(confirmed, { at: 0.14, pause: 300 });
    await t.caption("После подтверждения видны\nконтакты организатора");
    await t.pause(3000);

    t.scene("«Написать организатору» → чат: строка «Tourricon не берёт оплату…»");
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: "Написать организатору" }).nth(1), {
      pause: 1200,
    });
    const chat = page.getByRole("dialog");
    await t.caption("Платите организатору только\nпосле подтверждения", { at: "middle" });
    await t.pause(2600);
    await t.caption("Коды из SMS и данные карты —\nникому", { at: "middle" });
    await t.pause(2600);

    t.scene("Сообщение «Здравствуйте! Во сколько сбор?» → «Отправить»");
    await t.caption(null);
    await t.type(chat.locator("textarea"), "Здравствуйте! Во сколько сбор?", {
      delay: 45,
      pause: 500,
    });
    await t.tap(chat.getByRole("button", { name: "Отправить" }), { pause: 500 });
    await t.caption("Ответ придёт сюда и в Telegram", { at: "middle" });
    await t.pause(2800);

    t.scene("Назад → у ожидающей заявки «Отменить заявку» (без подтверждения)");
    await t.caption(null);
    await t.tap(chat.getByRole("button", { name: "Close" }).first(), { pause: 700 });
    const cancel = page.getByRole("button", { name: "Отменить заявку" }).first();
    await t.scrollTo(cancel, { at: 0.4, pause: 300 });
    await t.caption("Планы поменялись —\nотмените заявку");
    await t.pause(2300);
    await t.caption(null);
    await t.tap(cancel, { pause: 2800 });
    await t.tap(page.getByRole("dialog").getByRole("button", { name: "Назад" }), { pause: 1200 });
  },
});
