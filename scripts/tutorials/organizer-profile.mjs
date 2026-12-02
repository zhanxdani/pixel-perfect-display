#!/usr/bin/env node
// Lesson 16 — «Профиль организатора и отзывы» (docs/tutorials-videos-plan.md, «Промпт 16»).
// «Ала-Тоо Трек»: the organizer's profile, the public page, an answer to a
// review and the chat with the Tourricon team.
//
//   node scripts/tutorials/organizer-profile.mjs   →   tutorial-videos/16-organizer-profile/
import { sql, tutorial } from "./lib.mjs";

const ORGANIZER = "e4000000-0000-0000-0000-000000000002";
// Recording again on the same stand: the reviews have no answers.
sql(`update public.reviews set organizer_reply = null, organizer_replied_at = null
     where organizer_id = '${ORGANIZER}'`);

await tutorial({
  number: 16,
  slug: "organizer-profile",
  audience: "organizer",
  title: {
    ru: "Профиль организатора и отзывы",
    en: "The tour operator's profile and reviews",
    ky: "Уюштуруучунун профили жана пикирлер",
  },
  description: {
    ru: "В «Профиле» → «Мой бизнес» → «Профиль организатора» — логотип, описание, контакты и переключатель кнопки «Написать в WhatsApp». «Посмотреть публичный профиль» открывает вашу страницу, как её видят туристы: туры, отзывы и «Поделиться». Во вкладке «Отзывы» на отзыв можно ответить — ответ виден всем, ответить можно один раз. Вопрос или идея — «Сообщения» → «Команда Tourricon».",
    en: "“Profile” → your business → the tour operator's profile holds the logo, the description, the contacts and the switch of the “Message on WhatsApp” button. From there you open your public page as travellers see it: tours, reviews and “Share”. In the “Reviews” tab you can answer a review — everyone sees the answer, and you can answer once. A question or an idea — write to the Tourricon team in the messages.",
    ky: "«Профиль» → бизнесиңиз → уюштуруучунун профилинде — логотип, сүрөттөмө, байланыштар жана «WhatsApp аркылуу жазуу» баскычынын которгучу. Ошол жерден коомдук баракчаңызды саякатчылар көргөндөй ачасыз: турлар, пикирлер жана «Бөлүшүү». «Пикирлер» өтмөгүндө пикирге жооп берсе болот — жоопту баары көрөт, бир гана жолу жооп берүүгө болот. Суроо же идея болсо — билдирүүлөрдөн Tourricon командасына жазыңыз.",
  },
  user: "trek@example.com",
  warm: [
    "/account",
    "/organizer/profile",
    "/organizers/ala-too-trek",
    "/organizer/reviews",
    "/organizer/messages",
  ],
  start: "/organizer",
  async record(t) {
    let page = t.page;

    t.scene("«Профиль» → «Мой бизнес» → «Профиль организатора»");
    await t.pause(500);
    await t.tap(page.getByRole("link", { name: "Профиль" }).last(), { pause: 900 });
    const profile = page.getByRole("link", { name: "Профиль организатора" });
    await t.scrollTo(profile, { at: 0.45, pause: 500 });
    await t.tap(profile, { pause: 1200 });
    await t.caption("Профиль — ваша витрина\nдля туристов");
    await t.pause(1400);
    await t.scrollTo(page.getByText("Логотип или фото").first(), { at: 0.3, pause: 1500 });
    await t.caption(null);
    const whatsapp = page.locator("#org-whatsapp-public");
    await t.scrollTo(whatsapp, { at: 0.35, pause: 300 });
    await t.caption("Кнопку «Написать в WhatsApp»\nможно показать всем", { at: "top" });
    await t.pause(2600);

    t.scene(
      "«Посмотреть публичный профиль» → страница компании: «Туры», «Отзывы о турах», «Поделиться»",
    );
    await t.caption(null);
    const view = page.getByRole("link", { name: "Посмотреть публичный профиль" });
    await t.scrollTo(view, { at: 0.3, pause: 400 });
    // The link may open a new tab: then the recording follows it there.
    const [tab] = await Promise.all([
      page
        .context()
        .waitForEvent("page", { timeout: 4000 })
        .catch(() => null),
      t.tap(view, { pause: 300 }),
    ]);
    if (tab) {
      await tab.waitForLoadState("networkidle").catch(() => {});
      await t.use(tab);
      page = tab;
    }
    await page.getByRole("heading", { name: "Ала-Тоо Трек", level: 1 }).waitFor();
    await t.pause(900);
    await t.caption("Так вашу страницу\nвидят туристы");
    await t.poster();
    await t.pause(1600);
    const share = page.getByRole("button", { name: "Поделиться" });
    await t.scrollTo(share, { at: 0.4, pause: 300 });
    await t.caption("Делитесь ссылкой\nна свою страницу", { at: "top" });
    await t.pause(2300);
    await t.caption(null);
    await t.scrollTo(page.getByRole("heading", { name: "Туры", exact: true }), {
      at: 0.14,
      pause: 1300,
    });
    await t.scrollTo(page.getByRole("heading", { name: "Отзывы о турах" }), {
      at: 0.14,
      pause: 1700,
    });

    t.scene("Вкладка «Отзывы» → «Ответить» → текст → «Опубликовать ответ»");
    await t.tap(page.getByRole("link", { name: "Отзывы" }).last(), { pause: 1100 });
    await t.tap(page.getByRole("button", { name: "Ответить" }).first(), { pause: 700 });
    await t.caption("Ответ виден всем,\nответить можно один раз", { at: "top" });
    await t.pause(900);
    await t.fast(2, async () => {
      await t.type(
        page.getByPlaceholder("Поблагодарите за отзыв или ответьте на замечания"),
        "Бегимай, спасибо! Будем рады видеть вас снова.",
        { pause: 700 },
      );
    });
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: "Опубликовать ответ" }), { pause: 2300 });

    t.scene("«Профиль» → «Сообщения» → «Команда Tourricon»");
    await t.tap(page.getByRole("link", { name: "Профиль" }).last(), { pause: 800 });
    const messages = page.getByRole("link", { name: "Сообщения" });
    await t.scrollTo(messages, { at: 0.45, pause: 300 });
    await t.tap(messages, { pause: 1000 });
    await t.caption("Вопрос или идея —\nнапишите команде", { at: "middle" });
    await t.pause(1300);
    await t.tap(page.getByRole("button", { name: /Команда Tourricon/ }), { pause: 2400 });
  },
});
