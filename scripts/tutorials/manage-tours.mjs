#!/usr/bin/env node
// Lesson 14 — «Мои туры: изменить, скрыть, удалить» (docs/tutorials-videos-plan.md, «Промпт 14»).
// «Ала-Тоо Трек» has several published tours: editing one, hiding and showing
// another, a copy, deleting it and bringing it back. Requests are lesson 15.
//
//   node scripts/tutorials/manage-tours.mjs   →   tutorial-videos/14-manage-tours/
import { photos, sql, storeTourPhotos, tutorial } from "./lib.mjs";

const ORGANIZER = "e4000000-0000-0000-0000-000000000002";
const WEEKEND = "f5000000-0000-0000-0000-000000000003"; // the first card: hidden, shown, copied
const CAMP = "f5000000-0000-0000-0000-000000000004"; // the second card: its price is changed
// Recording again on the same stand: no copies, every tour published, the old price.
sql(`delete from public.tours where organizer_id = '${ORGANIZER}' and title like '%(копия)';
     update public.tours set status = 'published', deleted_at = null, edited_after_review = false
     where organizer_id = '${ORGANIZER}';
     update public.tours set price_kgs = 9500 where id = '${CAMP}'`);
// The edited tour's photos: uploads of the organizer's, so that the form can save them.
await storeTourPhotos(CAMP, photos(3));

await tutorial({
  number: 14,
  slug: "manage-tours",
  audience: "organizer",
  title: {
    ru: "Мои туры: изменить, скрыть, удалить",
    en: "My tours: edit, hide, delete",
    ky: "Менин турларым: өзгөртүү, жашыруу, өчүрүү",
  },
  description: {
    ru: "Во вкладке «Туры» — все ваши туры и их статус. «Редактировать» открывает форму тура; изменения опубликованного тура снова проходят проверку. «Скрыть» убирает тур из каталога на время, «Показать» возвращает. «Копировать» делает черновик похожего тура. Удалённый тур лежит в блоке «Удалённые» 14 дней — его можно восстановить. Как отвечать на заявки — в отдельном уроке.",
    en: "The “Tours” tab lists all your tours and their status. «Редактировать» (edit) opens the tour's form; changes to a published tour are checked again. «Скрыть» (hide) takes a tour out of the catalogue for a while, «Показать» (show) brings it back. «Копировать» (copy) makes a draft of a similar tour. A deleted tour stays under «Удалённые» (deleted) for 14 days — you can restore it. Answering requests is a separate lesson.",
    ky: "«Турлар» өтмөгүндө — бардык турларыңыз жана алардын абалы. «Редактировать» (өзгөртүү) турдун формасын ачат; жарыяланган турдун өзгөртүүлөрү кайра текшерилет. «Скрыть» (жашыруу) турду каталогдон убактылуу алып салат, «Показать» (көрсөтүү) кайтарат. «Копировать» (көчүрүү) окшош турдун каралама нускасын түзөт. Өчүрүлгөн тур «Удалённые» (өчүрүлгөндөр) бөлүгүндө 14 күн сакталат — аны калыбына келтирсе болот. Өтүнмөлөргө жооп берүү — өзүнчө сабакта.",
  },
  user: "trek@example.com",
  warm: ["/organizer/tours", `/organizer/tours/${CAMP}/edit`],
  start: "/organizer",
  async record(t) {
    const page = t.page;
    const card = (name) =>
      page
        .locator("main li")
        .filter({ has: page.getByRole("heading", { name, exact: true }) })
        .first();
    const weekend = card("Иссык-Куль за выходные: Сказка и Джети-Огуз");

    t.scene("Вкладка «Туры» → «Мои туры», статусы");
    await t.pause(500);
    await t.tap(page.getByRole("link", { name: "Туры" }).last(), { pause: 700 });
    await t.caption("Все ваши туры и их статус");
    await t.poster();
    await t.pause(1400);
    await t.scrollBy(330, { pause: 1300 });

    t.scene("«Скрыть» → статус «Скрыт» → «Показать»");
    await t.caption(null);
    await t.scrollTo(weekend.getByRole("button", { name: "Скрыть" }), { at: 0.5, pause: 300 });
    await t.caption("Скройте тур на время —\nзаявки не придут", { at: "top" });
    await t.pause(700);
    await t.tap(weekend.getByRole("button", { name: "Скрыть" }), { pause: 1800 });
    await t.tap(weekend.getByRole("button", { name: "Показать" }), { pause: 1500 });

    t.scene("«Редактировать» → цена → «Сохранить изменения»");
    await t.caption(null);
    const edit = card("Иссык-Куль: два дня в юрточном лагере").getByRole("link", {
      name: "Редактировать",
    });
    await t.scrollTo(edit, { at: 0.45, pause: 300 });
    await t.tap(edit, { pause: 1300 });
    await t.caption("Изменения опубликованного\nтура тоже проверяются");
    await t.pause(2300);
    await t.tap(page.getByRole("button", { name: "Цена и группа", exact: true }), { pause: 900 });
    const price = page.locator("#tr-price");
    await t.scrollTo(price, { at: 0.3, pause: 300 });
    await t.tap(price, { pause: 200 });
    await price.fill("");
    await price.pressSequentially("9900", { delay: 110 });
    await t.pause(800);
    await t.caption(null);
    const save = page.getByRole("button", { name: "Сохранить изменения" });
    await t.scrollTo(save, { at: 0.55, pause: 300 });
    await t.tap(save, { pause: 2000 });
    const back = page.getByRole("link", { name: "Мои туры" }).first();
    await t.scrollTo(back, { at: 0.2, pause: 300 });
    await t.tap(back, { pause: 1500 });

    t.scene("«Копировать» → черновик копии");
    const copy = weekend.getByRole("button", { name: "Копировать" });
    await t.scrollTo(copy, { at: 0.5, pause: 300 });
    await t.caption("Похожий тур — копией,\nбез набора заново", { at: "top" });
    await t.pause(700);
    await t.tap(copy, { pause: 300 });
    await page.waitForURL(/\/edit$/);
    await t.pause(2300);
    await t.caption(null);
    await t.tap(back, { pause: 1300 });

    t.scene("Корзина → «Удалить тур?» → «Удалить» → «Удалённые» → «Восстановить»");
    const draft = card("Иссык-Куль за выходные: Сказка и Джети-Огуз (копия)");
    const remove = draft.getByRole("button", { name: "Удалить" });
    await t.scrollTo(remove, { at: 0.5, pause: 300 });
    await t.tap(remove, { pause: 1500 });
    await t.tap(page.getByRole("alertdialog").getByRole("button", { name: "Удалить" }), {
      pause: 1200,
    });
    const restore = page.getByRole("button", { name: "Восстановить" }).first();
    await t.scrollTo(restore, { at: 0.5, pause: 300 });
    await t.caption("Удалённый тур можно вернуть,\nпока он не стёрся", { at: "top" });
    await t.pause(1700);
    await t.tap(restore, { pause: 2600 });
  },
});
