#!/usr/bin/env node
// Lesson 10 — «Как стать организатором» (docs/tutorials-videos-plan.md, «Промпт 10»).
// Aigul, a traveller, lists herself as a guide: «Разместить тур бесплатно», the
// form «Расскажите о себе», the organizer's tabs and the two modes of an account.
//
//   node scripts/tutorials/become-organizer.mjs   →   tutorial-videos/10-become-organizer/
import { sql, tutorial } from "./lib.mjs";

const AIGUL = "e0000000-0000-0000-0000-000000000003";
// Recording again on the same stand: she is a traveller with no requests yet.
sql(`delete from public.organizer_profiles where user_id = '${AIGUL}';
     delete from public.bookings where tourist_id = '${AIGUL}';
     delete from public.group_trips where host_id = '${AIGUL}';
     update public.profiles set active_mode = 'tourist' where id = '${AIGUL}'`);

await tutorial({
  number: 10,
  slug: "become-organizer",
  audience: "organizer",
  title: {
    ru: "Как стать организатором",
    en: "How to become a tour operator",
    ky: "Кантип уюштуруучу болуу керек",
  },
  description: {
    ru: "Размещать туры на Tourricon бесплатно. Нажмите «Разместить тур бесплатно» и заполните «Расскажите о себе»: обязательны название или имя, регион и телефон, остальное можно добавить позже. После «Создать профиль» внизу появятся вкладки организатора: «Сводка», «Туры», «Заявки», «Отзывы». Аккаунт один, режимов два: «Путешественник» и «Организатор» переключаются в «Профиле».",
    en: "Listing tours on Tourricon is free. Tap “List a tour for free” and fill in “Tell us about yourself”: a name, a region and a phone are required, the rest can be added later. After “Create profile” the tour operator's tabs appear at the bottom: “Overview”, “Tours”, “Requests”, “Reviews”. One account has two modes: you switch between “Traveller” and “Tour operator” in “Profile”.",
    ky: "Tourricon'го турларды жайгаштыруу акысыз. «Турду акысыз жайгаштыруу» баскычын басып, «Өзүңүз жөнүндө айтып бериңиз» формасын толтуруңуз: аталышы же аты, аймак жана телефон милдеттүү, калганын кийин кошсо болот. «Профиль түзүү» баскычынан кийин ылдыйда уюштуруучунун өтмөктөрү пайда болот: «Жалпы», «Турлар», «Өтүнмөлөр», «Пикирлер». Аккаунт бирөө, режим экөө: «Саякатчы» жана «Уюштуруучу» «Профилден» которулат.",
  },
  user: "aigul@example.com",
  warm: ["/organizer/onboarding", "/organizer", "/account"],
  start: "/for-organizers",
  async record(t) {
    const page = t.page;
    await t.cut(async () => {
      await page
        .getByRole("button", { name: "Понятно" })
        .click({ timeout: 4000 })
        .catch(() => {});
    });

    t.scene("«Туристы ищут ваши туры…» → «Разместить тур бесплатно»");
    await t.caption("Размещать туры бесплатно");
    await t.poster();
    await t.pause(2400);
    await t.caption(null);
    await t.tap(page.getByRole("link", { name: "Разместить тур бесплатно" }).first(), {
      pause: 1500,
    });

    t.scene("«Расскажите о себе»: «Название или имя», «Тип», «Регион», «Телефон», «WhatsApp»");
    await t.scrollTo(page.locator("#org-name"), { at: 0.2, pause: 300 });
    await t.caption("Обязательны название,\nрегион и телефон");
    await t.pause(900);
    await t.fast(2, async () => {
      await t.type(page.locator("#org-name"), "Айгуль Касымова", { pause: 400 });
    });
    await t.tap(page.locator("button", { hasText: "Частный гид" }), { pause: 800 });
    await t.scrollTo(page.locator("#org-region"), { at: 0.25, pause: 300 });
    await t.choose(page.locator("#org-region"), { label: "Бишкек" }, { pause: 900 });
    await t.caption(null);
    await t.scrollTo(page.locator("#org-phone"), { at: 0.25, pause: 300 });
    await t.caption("Остальное можно\nдобавить позже");
    await t.pause(1000);
    await t.fast(2, async () => {
      await t.type(page.locator("#org-phone"), "+996 555 000 101", { pause: 400 });
      await t.type(page.locator("#org-whatsapp"), "+996 555 000 101", { pause: 600 });
    });

    t.scene("«Создать профиль» → «Добро пожаловать в режим организатора!» → вкладки организатора");
    const create = page.getByRole("button", { name: "Создать профиль" });
    await t.caption(null);
    await t.scrollTo(create, { at: 0.5, pause: 500 });
    await t.tap(create, { pause: 300 });
    await page.waitForURL(/\/organizer$/);
    await t.pause(600);
    await t.caption("Внизу — вкладки организатора", { at: "middle" });
    await t.pause(3000);

    t.scene("«Профиль» → «Режим аккаунта»: «Путешественник» и «Организатор» → «Перейти»");
    await t.caption(null);
    await t.tap(page.getByRole("link", { name: "Профиль" }).last(), { pause: 900 });
    await t.caption("Один аккаунт — два режима:\nпереключайтесь в «Профиле»");
    await t.pause(2200);
    await t.tap(page.getByRole("button", { name: /Путешественник/ }), { pause: 2300 });
    await t.tap(page.getByRole("button", { name: /Организатор/ }), { pause: 2000 });
  },
});
