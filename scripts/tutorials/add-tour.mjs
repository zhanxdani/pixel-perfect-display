#!/usr/bin/env node
// Lesson 11 — «Как организатору добавить тур» (docs/tutorials-videos-plan.md, «Промпт 11»).
// «Алтын Тоо» (a full profile and a linked Telegram: without it «Опубликовать»
// asks to connect it) makes a tour from a template in six steps.
//
//   node scripts/tutorials/add-tour.mjs   →   tutorial-videos/11-add-tour/
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { sql, tutorial } from "./lib.mjs";

const TITLE = "Треккинг к леднику Ак-Сай";
// Recording again on the same stand: the tour of the take before is gone.
sql(`delete from public.tours where title = '${TITLE}'`);

/**
 * Three photos for the tour: the owner's own from public/demo/tutorials/ when
 * there are some, else three different crops of the repository's one photo.
 */
function photos() {
  const own = fileURLToPath(new URL("../../public/demo/tutorials/", import.meta.url));
  const found = existsSync(own)
    ? readdirSync(own)
        .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
        .sort()
    : [];
  if (found.length >= 3) return found.slice(0, 3).map((f) => join(own, f));
  const demo = fileURLToPath(new URL("../../public/demo/kyrgyzstan.jpg", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "tutorial-photos-"));
  return [0, 0.2, 0.4].map((left, i) => {
    const file = join(dir, `photo-${i + 1}.jpg`);
    const crop = `crop=iw*0.6:ih*0.8:iw*${left}:ih*0.1`;
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      "-i",
      demo,
      "-vf",
      crop,
      "-q:v",
      "3",
      file,
    ]);
    return file;
  });
}

await tutorial({
  number: 11,
  slug: "add-tour",
  audience: "organizer",
  title: {
    ru: "Как организатору добавить тур",
    en: "How to add a tour",
    ky: "Уюштуруучу турду кантип кошот",
  },
  description: {
    ru: "Во вкладке «Туры» нажмите «Создать тур» и начните с шаблона — часть полей заполнится сама. Шесть шагов: «Старт», «Основное», «Фото», «Цена и группа», «Программа», «Связь»; тур сохраняется сам. В конце нажмите «Опубликовать»: после проверки тур появится в каталоге. Чтобы опубликовать тур, подключите Telegram — туда придут решение модератора и заявки.",
    en: "In the “Tours” tab start a new tour and begin with a template — part of the fields fills in by itself. There are six steps: “Start”, “Basics”, “Photos”, “Price and group”, “Program”, “Contact”; the tour saves itself. At the end tap “Publish”: after a check the tour appears in the catalogue. To publish a tour, connect Telegram — the moderator's decision and the requests come there.",
    ky: "«Турлар» өтмөгүнөн жаңы тур түзүп, шаблондон баштаңыз — талаалардын бир бөлүгү өзү толтурулат. Алты кадам: «Баштоо», «Негизгиси», «Сүрөттөр», «Баасы жана топ», «Программа», «Байланыш»; тур өзү сакталат. Аягында «Жарыялоо» баскычын басыңыз: текшерүүдөн кийин тур каталогдо пайда болот. Турду жарыялоо үчүн Telegram'ды туташтырыңыз — модератордун чечими жана өтүнмөлөр ошол жакка келет.",
  },
  user: "altyn@example.com",
  warm: ["/organizer/tours", "/organizer/tours/new"],
  start: "/organizer",
  async record(t) {
    const page = t.page;
    const files = photos();
    t.scene("Вкладка «Туры» → «Создать тур» → «Старт»: «Популярные шаблоны» → «Треккинг»");
    await t.pause(500);
    await t.tap(page.getByRole("link", { name: "Туры" }).last(), { pause: 900 });
    await t.tap(page.getByRole("link", { name: "Создать тур" }).first(), { pause: 1200 });
    const template = page.locator("button", { hasText: "Треккинг" }).last();
    await t.scrollTo(template, { at: 0.4, pause: 300 });
    await t.caption("Начните с шаблона — часть\nполей заполнится сама");
    await t.pause(1700);
    await t.tap(template, { pause: 1300 });

    t.scene("«Основное»: «Название», «Вид тура», «Места», «Длительность», «Формат»");
    await t.caption(null);
    await t.scrollTo(page.locator("#tr-title"), { at: 0.2, pause: 300 });
    await t.fast(3, async () => {
      await t.type(page.locator("#tr-title"), TITLE, { pause: 500 });
    });
    const region = page.getByRole("combobox", { name: "Регион" });
    await t.scrollTo(region, { at: 0.2, pause: 300 });
    await t.choose(region, { label: "Чуйская область" }, { pause: 700 });
    await t.tap(page.locator("main button", { hasText: "Ала-Арча" }), { pause: 600 });
    const days = page.getByRole("button", { name: "Больше, дни" });
    await t.scrollTo(days, { at: 0.35, pause: 300 });
    await t.caption("Тур сохраняется сам");
    await t.tap(days, { pause: 350 });
    await t.tap(days, { pause: 350 });
    const hours = page.locator("#tr-duration");
    await t.tap(hours, { pause: 200 });
    await hours.fill("0");
    await t.pause(1500);

    t.scene("«Фото» → «Добавить фото» (3 фото) → «Сделать обложкой»");
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: /^Далее: фото/ }), { pause: 900 });
    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      t.tap(page.getByRole("button", { name: "Добавить фото" }), { pause: 0 }),
    ]);
    await chooser.setFiles(files);
    const cover = page.getByRole("button", { name: "Сделать обложкой" });
    await cover.nth(1).waitFor();
    await t.caption("Первое фото — обложка,\nдо 10 фото", { at: "top" });
    await t.scrollTo(cover.first(), { at: 0.55, pause: 1500 });
    await t.tap(cover.first(), { pause: 1500 });

    t.scene("«Цена и группа»: «Цена за человека, сом», «Максимум участников», «Сложность»");
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: /^Далее: цена/ }), { pause: 900 });
    await t.scrollTo(page.locator("#tr-price"), { at: 0.22, pause: 300 });
    await t.caption("Цена за человека\nи размер группы");
    await t.type(page.locator("#tr-price"), "7500", { delay: 90, pause: 500 });
    await t.type(page.locator("#tr-max"), "8", { delay: 90, pause: 1100 });

    t.scene("«Программа»: дни, «Кратко о туре», «Включено в стоимость»");
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: /^Далее: программа/ }), { pause: 900 });
    const dayTitle = page.getByPlaceholder("Название дня");
    const dayText = page.getByPlaceholder("Что будет в этот день");
    await t.scrollTo(dayTitle.first(), { at: 0.2, pause: 300 });
    await t.caption("Программа по дням");
    await t.fast(3, async () => {
      await t.type(dayTitle.first(), "Бишкек — Ала-Арча — стоянка Рацека", { pause: 300 });
      await t.type(dayText.first(), "Подъём по тропе вдоль реки Ак-Сай, ночёвка в хижине.", {
        pause: 400,
      });
    });
    await t.tap(page.getByRole("button", { name: "Добавить день" }), { pause: 500 });
    await t.fast(3, async () => {
      await t.type(dayTitle.nth(1), "Ледник Ак-Сай — Бишкек", { pause: 300 });
    });
    await t.caption(null);
    await t.scrollTo(page.locator("#tr-short"), { at: 0.2, pause: 300 });
    await t.caption("Описание — то, что туристы\nувидят в каталоге");
    await t.fast(3, async () => {
      await t.type(page.locator("#tr-short"), "Два дня в Ала-Арче: тропа к леднику Ак-Сай.", {
        pause: 300,
      });
      await t.type(
        page.locator("#tr-descr"),
        "Маршрут для тех, кто уже ходил в горы: ночуем в хижине на стоянке Рацека, утром выходим к леднику.",
        { pause: 500 },
      );
    });
    await t.caption(null);
    await t.scrollTo(page.locator("#tr-included"), { at: 0.25, pause: 300 });
    await t.caption("«Включено» и «Что взять» —\nуже из шаблона");
    await t.pause(2100);

    t.scene("«Связь» → «Проверка перед модерацией» → «Опубликовать»");
    await t.caption(null);
    await t.tap(page.getByRole("button", { name: /^Далее: связь/ }), { pause: 1100 });
    const publish = page.getByRole("button", { name: "Опубликовать" });
    await t.scrollTo(page.getByRole("heading", { name: "Проверка перед модерацией" }), {
      at: 0.2,
      pause: 1000,
    });
    await t.scrollTo(publish, { at: 0.45, pause: 400 });
    await t.caption("Всё готово — «Опубликовать»", { at: "top" });
    await t.pause(1500);
    await t.tap(publish, { pause: 300 });
    await page.waitForURL(/\/organizer\/tours$/);
    await t.caption("После проверки тур\nпоявится в каталоге");
    await t.pause(2800);
    await t.poster();
  },
});
