#!/usr/bin/env node
// Lesson 7 — «Как оставить отзыв после тура» (docs/tutorials-videos-plan.md, «Промпт 7»).
// Nurbek has a completed trip without a review: «Профиль» → «Оцените поездку»
// → «Оставить отзыв», and the review on the tour page.
//
//   node scripts/tutorials/leave-review.mjs   →   tutorial-videos/07-leave-review/
import { sql, tutorial } from "./lib.mjs";

// Recording again on the same stand: the review of the take before is gone.
sql("delete from public.reviews where booking_id = 'f6000000-0000-0000-0000-000000000004'");

await tutorial({
  number: 7,
  slug: "leave-review",
  audience: "tourist",
  title: {
    ru: "Как оставить отзыв после тура",
    en: "How to leave a review after a tour",
    ky: "Турдан кийин пикирди кантип калтыруу керек",
  },
  description: {
    ru: "Когда организатор отметит, что тур состоялся, в «Профиле» появится «Оцените поездку», а тур — в «Завершённых турах». Нажмите «Оставить отзыв», поставьте оценку и напишите пару слов. Отзыв сразу виден на странице тура и помогает другим выбрать поездку.",
    en: "Once the organizer marks the tour as completed, “Rate your trip” appears in “Profile” and the tour moves to “Past tours”. Tap “Write a review”, give a rating and write a few words. The review shows on the tour page at once and helps others choose a trip.",
    ky: "Уюштуруучу тур өткөнүн белгилегенден кийин «Профилде» «Сапарга баа бериңиз» пайда болот, тур «Өткөн турларга» өтөт. «Пикир калтыруу» баскычын басып, баа коюп, бир-эки сөз жазыңыз. Пикир дароо турдун бетинде көрүнөт жана башкаларга сапар тандоого жардам берет.",
  },
  user: "nurbek@example.com",
  warm: ["/account", "/account/completed", "/tours/son-kul-yurts"],
  start: "/",
  async record(t) {
    const page = t.page;
    await t.cut(async () => {
      await page
        .getByRole("button", { name: "Понятно" })
        .click({ timeout: 4000 })
        .catch(() => {});
    });

    t.scene("«Профиль» → «Оцените поездку» → «Завершённые туры»");
    await t.pause(600);
    await t.tap(page.getByRole("link", { name: "Профиль" }).last(), { pause: 600 });
    await t.caption("После тура\nего можно оценить");
    await t.pause(1700);
    await t.tap(page.getByRole("link", { name: /Оцените поездку/ }), { pause: 1300 });
    const leave = page.getByRole("button", { name: "Оставить отзыв" }).first();
    await t.caption(null);
    await t.scrollTo(leave, { at: 0.6, pause: 1300 });

    t.scene("«Оставить отзыв» → «Отзыв о туре»: 5 звёзд, текст → «Опубликовать отзыв»");
    await t.tap(leave, { pause: 1200 });
    const form = page.getByRole("dialog");
    await t.tap(form.locator('button[aria-label^="5"]'), { pause: 900 });
    await t.type(form.locator("textarea"), "Отличный маршрут, гид всё объяснял", {
      delay: 55,
      pause: 800,
    });
    await t.poster();
    await t.tap(form.getByRole("button", { name: "Опубликовать отзыв" }), { pause: 2600 });

    t.scene("Страница тура → «Отзывы»: отзыв на месте");
    await t.tap(page.getByRole("dialog").getByRole("button", { name: "Закрыть" }), { pause: 500 });
    const tour = page.getByRole("link", { name: "Сон-Куль: три дня в юртах" }).first();
    await t.scrollTo(tour, { at: 0.4, pause: 500 });
    await t.tap(tour, { pause: 1200 });
    await t.scrollTo(page.getByRole("heading", { name: "Отзывы", exact: true }), {
      at: 0.3,
      pause: 400,
    });
    await t.caption("Отзывы помогают\nдругим выбрать тур", { at: "top" });
    await t.pause(3400);
  },
});
