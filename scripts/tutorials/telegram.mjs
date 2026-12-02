#!/usr/bin/env node
// Lesson 6 — «Как получать уведомления в Telegram» (docs/tutorials-videos-plan.md, «Промпт 6»).
// Aigul connects the bot: «Профиль» → «Настройки» → «Telegram-бот» →
// «Подключить бота». Telegram itself is not in the video: the stand sends the
// bot's «/start» the way the e2e tests do (e2e/telegram.spec.ts).
//
//   node scripts/tutorials/telegram.mjs   →   tutorial-videos/06-telegram/
import { sql, tutorial } from "./lib.mjs";

const AIGUL = "e0000000-0000-0000-0000-000000000003";
const TELEGRAM_ID = 5550001010;
const SUPABASE_URL = process.env["E2E_SUPABASE_URL"];

// Recording again on the same stand: her Telegram is not connected yet.
sql(`delete from public.telegram_accounts where user_id = '${AIGUL}';
     delete from public.telegram_link_tokens where user_id = '${AIGUL}'`);

/** What Telegram sends the bot when the person presses «Start» in its chat. */
const pressStart = (token) =>
  fetch(`${SUPABASE_URL}/functions/v1/telegram-webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-telegram-bot-api-secret-token": "e2e-webhook-secret",
    },
    body: JSON.stringify({
      message: {
        message_id: 1,
        chat: { id: TELEGRAM_ID, type: "private" },
        from: {
          id: TELEGRAM_ID,
          first_name: "Айгуль",
          username: "aigul_travels",
          language_code: "ru",
        },
        text: `/start ${token}`,
      },
    }),
  });

await tutorial({
  number: 6,
  slug: "telegram",
  audience: "tourist",
  title: {
    ru: "Как получать уведомления в Telegram",
    en: "How to get notifications in Telegram",
    ky: "Telegram'дан билдирмелерди кантип алуу керек",
  },
  description: {
    ru: "Откройте «Профиль» → «Настройки» → «Telegram-бот» и нажмите «Подключить бота»: откроется Telegram, нажмите там «Start». После этого ответы организаторов и новости о заявках приходят в Telegram; переключатели рядом выбирают, о чём сообщать. Организаторам бот подключается так же — им приходят новые заявки с кнопками.",
    en: "Open “Profile” → “Settings” → “Telegram bot” and tap “Connect the bot”: Telegram opens, press “Start” there. After that, the organizers' answers and news about your requests come to Telegram; the switches next to it choose what to notify you about. Organizers connect the bot the same way — they get new requests with buttons.",
    ky: "«Профиль» → «Жөндөөлөр» → «Telegram-бот» бөлүмүн ачып, «Ботту туташтыруу» баскычын басыңыз: Telegram ачылат, ал жерден «Start» баскычын басыңыз. Андан кийин уюштуруучулардын жооптору жана өтүнмөлөр боюнча жаңылыктар Telegram'га келет; жанындагы которгучтар эмне жөнүндө кабарлоону тандайт. Уюштуруучулар ботту ушундай эле туташтырат — аларга жаңы өтүнмөлөр баскычтары менен келет.",
  },
  user: "aigul@example.com",
  warm: ["/account", "/account/settings", "/account/profile"],
  start: "/",
  async record(t) {
    const page = t.page;
    // Telegram does not open on the stand: its address is only read for the token.
    let token = null;
    await page.context().route(/^https:\/\/t\.me\//, (route) => {
      token = /start=([0-9a-f]+)/.exec(route.request().url())?.[1] ?? token;
      return route.abort();
    });
    page.context().on("page", (popup) => popup.close().catch(() => {}));
    await t.cut(async () => {
      await page
        .getByRole("button", { name: "Понятно" })
        .click({ timeout: 4000 })
        .catch(() => {});
    });

    t.scene("«Профиль» → «Настройки» → «Telegram-бот»");
    await t.caption("Ответы организаторов —\nсразу в Telegram", { at: "middle" });
    await t.pause(1200);
    await t.tap(page.getByRole("link", { name: "Профиль" }).last(), { pause: 900 });
    const settings = page.getByRole("link", { name: "Настройки" });
    await t.scrollTo(settings, { at: 0.5, pause: 400 });
    await t.caption(null);
    await t.tap(settings, { pause: 1200 });
    await t.tap(page.getByRole("link", { name: /Telegram-бот/ }), { pause: 1400 });

    t.scene("«Подключить бота» → «Ждём, когда вы нажмёте «Start» в Telegram…»");
    const connect = page.getByRole("button", { name: "Подключить бота" });
    await t.scrollTo(connect, { at: 0.4, pause: 500 });
    await t.caption("Откроется Telegram —\nнажмите «Start»");
    await t.pause(900);
    await t.tap(connect, { pause: 2600 });
    if (!token) throw new Error("the page did not open t.me with a token");
    await pressStart(token);
    await page
      .getByText(/Бот подключён/)
      .first()
      .waitFor();
    await t.caption(null);

    t.scene("«Бот подключён» → переключатели → «Отправить тестовое сообщение»");
    await t.scrollTo(page.getByText(/Бот подключён/).first(), { at: 0.16, pause: 500 });
    await t.poster();
    await t.caption("Выберите, о чём сообщать");
    await t.pause(2400);
    const test = page.getByRole("button", { name: "Отправить тестовое сообщение" });
    await t.scrollTo(test, { at: 0.5, pause: 700 });
    await t.tap(test, { pause: 2600 });

    // «Как это работает» is not in the lesson: on a phone its window «Telegram на
    // Tourricon» is taller than the screen — the title and the cross are cut off.
    await t.caption(null);
    await t.pause(600);
  },
});
