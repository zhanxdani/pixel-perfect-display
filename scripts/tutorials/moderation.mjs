#!/usr/bin/env node
// Lesson 12 — «Модерация: если тур отклонили» (docs/tutorials-videos-plan.md, «Промпт 12»).
// «Алтын Тоо» has a tour the moderator rejected for «Нет программы по дням» and
// «Мало фото…» (stand.sql): the reasons on the card, «Исправить», the fixes and
// «Опубликовать» again.
//
//   node scripts/tutorials/moderation.mjs   →   tutorial-videos/12-moderation/
import { photos, sql, storeTourPhotos, tutorial } from "./lib.mjs";

const TOUR = "f5000000-0000-0000-0000-000000000005";
// Recording again on the same stand: the tour is rejected again, the fixes are gone.
sql(`delete from public.tour_days where tour_id = '${TOUR}';
     update public.tours set status = 'rejected', rejection_codes = array['no_program', 'photos'],
       rejection_reason = 'Добавьте программу по дням и ещё два-три фото маршрута.',
       submitted_at = now() - interval '2 days'
     where id = '${TOUR}'`);

// Its one photo: an upload of the organizer's, so that the form can save it.
const [COVER, ...MORE] = photos(3);
await storeTourPhotos(TOUR, [COVER]);

await tutorial({
  number: 12,
  slug: "moderation",
  audience: "organizer",
  title: {
    ru: "Модерация: если тур отклонили",
    en: "Moderation: if a tour is rejected",
    ky: "Модерация: тур четке кагылса",
  },
  description: {
    ru: "Каждый тур перед публикацией проверяет команда Tourricon: в «Турах» видно статус — «На модерации», «Опубликован» или «Отклонён». Если тур отклонён, причина написана прямо на карточке. Нажмите «Исправить»: форма покажет, что поправить, и переведёт к нужному разделу. Затем снова нажмите «Опубликовать» — решение придёт в Telegram.",
    en: "The Tourricon team checks every tour before it is published: “Tours” shows the status — under review, published or rejected. If a tour is rejected, the reason is right on its card. Tap «Исправить» (“Fix”): the form shows what to fix and takes you to the right section. Then tap “Publish” again — the decision comes to Telegram.",
    ky: "Ар бир турду жарыялоонун алдында Tourricon командасы текшерет: «Турлар» бөлүмүндө абалы көрүнөт — текшерүүдө, жарыяланды же четке кагылды. Тур четке кагылса, себеби карточканын өзүндө жазылган. «Исправить» («Оңдоо») баскычын басыңыз: форма эмнени оңдоо керектигин көрсөтүп, керектүү бөлүмгө өткөрөт. Андан соң кайра «Жарыялоо» баскычын басыңыз — чечим Telegram'га келет.",
  },
  user: "altyn@example.com",
  warm: ["/organizer/tours", `/organizer/tours/${TOUR}/edit`],
  start: "/organizer",
  async record(t) {
    const page = t.page;

    t.scene("«Туры»: «Отклонён», «На модерации», «Опубликован»");
    await t.pause(500);
    await t.tap(page.getByRole("link", { name: "Туры" }).last(), { pause: 800 });
    await t.caption("Каждый тур\nпроверяет команда");
    await t.pause(1600);
    await t.scrollTo(page.getByText("На модерации").first(), { at: 0.2, pause: 1300 });
    await t.scrollTo(page.getByText("Опубликован", { exact: true }).first(), {
      at: 0.25,
      pause: 1300,
    });

    t.scene("Отклонённый тур: «Что исправить: …», «Причина: …» → «Исправить»");
    await t.caption(null);
    const fix = page.getByRole("link", { name: "Исправить" }).first();
    await t.scrollTo(fix, { at: 0.3, pause: 300 });
    await t.caption("Причина отказа —\nпрямо на карточке");
    await t.poster();
    await t.pause(2600);
    await t.caption(null);
    await t.tap(fix, { pause: 1300 });

    t.scene("«Тур не прошёл модерацию. Что исправить:» → «Перейти: Программа» → «Добавить день»");
    await t.scrollTo(page.locator("#tour-rejection-title"), { at: 0.14, pause: 300 });
    await t.caption("Форма подскажет,\nчто поправить");
    await t.pause(2400);
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: "Перейти: Программа" }), { pause: 1000 });
    const dayTitle = page.getByPlaceholder("Название дня");
    const dayText = page.getByPlaceholder("Что будет в этот день");
    await t.scrollTo(dayTitle.first(), { at: 0.22, pause: 300 });
    await t.caption("Добавьте программу\nпо дням");
    await t.fast(3, async () => {
      await t.type(dayTitle.first(), "Бишкек — Нарын — долина Ак-Сай", { pause: 300 });
      await t.type(
        dayText.first(),
        "Переезд через перевал Долон, обед в Нарыне, вечером — юрточный лагерь.",
        {
          pause: 400,
        },
      );
    });
    await t.tap(page.getByRole("button", { name: "Добавить день" }), { pause: 500 });
    await t.fast(3, async () => {
      await t.type(dayTitle.nth(1), "Озеро Кёль-Суу — Бишкек", { pause: 500 });
    });

    t.scene("«Перейти: Фото» → добавить фото");
    await t.caption(null);
    const toPhotos = page.getByRole("button", { name: "Перейти: Фото" });
    await t.scrollTo(toPhotos, { at: 0.5, pause: 400 });
    await t.tap(toPhotos, { pause: 1000 });
    const add = page.getByRole("button", { name: "Добавить фото" });
    await t.scrollTo(add, { at: 0.5, pause: 300 });
    await t.caption("И недостающие фото", { at: "top" });
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      t.tap(add, { pause: 0 }),
    ]);
    await chooser.setFiles(MORE);
    await page.getByRole("button", { name: "Сделать обложкой" }).nth(1).waitFor();
    await t.pause(2200);

    t.scene("«Опубликовать» → тур снова на проверке");
    await t.caption(null);
    const publish = page.getByRole("button", { name: "Опубликовать" });
    await t.scrollTo(publish, { at: 0.5, pause: 500 });
    await t.tap(publish, { pause: 300 });
    await page.waitForURL(/\/organizer\/tours$/);
    await t.caption("Решение придёт в Telegram:\n«Тур опубликован»");
    await t.pause(3200);
  },
});
