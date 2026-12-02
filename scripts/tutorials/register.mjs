#!/usr/bin/env node
// Lesson 1 — «Как зарегистрироваться и войти» (docs/tutorials-videos-plan.md, «Промпт 1»).
// A guest with a phone signs up with an email, confirms it, signs in and fills
// «Расскажите о себе».
//
//   node scripts/tutorials/register.mjs   →   tutorial-videos/01-register/
import { APP_URL, confirmEmail, sql, tutorial } from "./lib.mjs";

const EMAIL = "demo@example.com";
const PASSWORD = "tourricon2026";
// The avatar: the repository's own photo — no faces of real people.
const PHOTO = new URL("../../public/demo/kyrgyzstan.jpg", import.meta.url).pathname;

// Recording again on the same stand: the account of the take before is gone.
sql(`delete from auth.users where email = '${EMAIL}'`);

await tutorial({
  number: 1,
  slug: "register",
  audience: "tourist",
  title: {
    ru: "Как зарегистрироваться и войти",
    en: "How to sign up and sign in",
    ky: "Кантип катталуу жана кирүү керек",
  },
  description: {
    ru: "Создайте аккаунт по почте или в один тап через Telegram или Google. После регистрации по почте подтвердите адрес по ссылке из письма и войдите. Затем в «Профиле» заполните «Расскажите о себе»: фото, имя, фамилию и никнейм — без них нельзя оставить заявку.",
    en: "Create an account with your email, or in one tap with Telegram or Google. After signing up with an email, confirm the address with the link we send and sign in. Then fill in “Tell us about yourself” in “Profile”: a photo, first name, last name and nickname — you need them to send a request.",
    ky: "Аккаунтту email аркылуу же Telegram же Google менен бир басуу аркылуу түзүңүз. Email менен катталгандан кийин каттагы шилтеме аркылуу даректи ырастап, кириңиз. Андан соң «Профилден» «Өзүңүз жөнүндө айтып бериңиз» бөлүгүн толтуруңуз: сүрөт, ат, фамилия жана никнейм — аларсыз табыштама калтырууга болбойт.",
  },
  user: null,
  start: "/",
  async record(t) {
    const page = t.page;

    t.scene("Главная: карточка «Твоё приключение начинается здесь» → «Регистрация»");
    await t.caption("Аккаунт нужен,\nчтобы оставлять заявки", { at: "middle" });
    await t.pause(2000);
    await t.caption(null);
    await t.tap(page.getByTestId("auth-bar").getByRole("link", { name: "Регистрация" }));

    t.scene("«Создайте аккаунт»: «Продолжить с Telegram» и «Продолжить с Google»");
    await t.poster();
    await t.caption("Быстрее всего —\nчерез Telegram или Google");
    await t.pause(2800);

    t.scene("«Имя», «Email», «Пароль», галочка соглашения → «Зарегистрироваться»");
    await t.scrollTo(page.locator("#name"), { at: 0.15, pause: 300 });
    await t.caption("Или по почте:\nимя, email и пароль");
    await t.pause(900);
    await t.fast(2, async () => {
      await t.type(page.locator("#name"), "Айдана", { pause: 300 });
      await t.type(page.locator("#email"), EMAIL, { pause: 300 });
      await t.type(page.locator("#password"), PASSWORD, { pause: 500 });
    });
    await t.caption(null);
    await t.scrollTo(page.locator("#terms"), { at: 0.35, pause: 300 });
    await t.tap(page.locator("#terms"), { pause: 500 });
    await t.tap(page.getByRole("button", { name: "Зарегистрироваться" }), { pause: 300 });
    const checkMail = page.getByRole("heading", { name: "Проверьте почту" });
    await checkMail.waitFor();
    await t.scrollTo(checkMail, { at: 0.2, pause: 200 });
    await t.caption("Подтвердите почту\nпо ссылке из письма");
    await t.pause(3000);

    // The link from the email, as the e2e tests open it. It signs the person in
    // at once; here they sign out, to show the sign-in page too. The notice
    // about the new terms is closed as a person would close it («Понятно»).
    await t.caption(null);
    await t.cut(async () => {
      await confirmEmail(page, EMAIL);
      await page
        .getByRole("button", { name: "Понятно" })
        .click({ timeout: 5000 })
        .catch(() => {});
      await page.evaluate(() => {
        for (const k of Object.keys(localStorage))
          if (k.startsWith("sb-")) localStorage.removeItem(k);
      });
      await page.goto(`${APP_URL}/login`);
    });

    t.scene("«Вход в Tourricon»: email и пароль → «Войти»");
    await t.pause(500);
    await t.scrollTo(page.locator("#email"), { at: 0.22, pause: 300 });
    await t.caption("Почта подтверждена —\nвойдите в аккаунт");
    await t.pause(900);
    await t.fast(2, async () => {
      await t.type(page.locator("#email"), EMAIL, { pause: 300 });
      await t.type(page.locator("#password"), PASSWORD, { pause: 500 });
    });
    await t.tap(page.locator("form button[type=submit]"), { pause: 1100 });

    t.scene("«Профиль» → «Добавьте фото и никнейм…» → «Расскажите о себе»");
    await t.caption(null);
    await t.tap(page.getByRole("link", { name: "Профиль" }).last(), { pause: 700 });
    await t.caption("Фото и никнейм нужны,\nчтобы оставить заявку");
    await t.pause(1500);
    await t.tap(page.getByRole("link", { name: /Добавьте фото и никнейм/ }), { pause: 1100 });

    const [chooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      t.tap(page.getByRole("button", { name: "Загрузить фото" }), { pause: 0 }),
    ]);
    await t.caption(null);
    await chooser.setFiles(PHOTO);
    const crop = page.getByRole("dialog");
    await crop.getByRole("button", { name: "Сохранить" }).waitFor();
    await t.pause(1300);
    await t.tap(crop.getByRole("button", { name: "Сохранить" }), { pause: 900 });

    await t.scrollTo(page.locator("#complete-last"), { at: 0.3, pause: 300 });
    await t.caption("Никнейм — латинскими\nбуквами, от 5 символов");
    await t.fast(2, async () => {
      await t.type(page.locator("#complete-last"), "Темирова", { pause: 300 });
      await t.type(page.locator("#complete-username"), "aidana_trips", { pause: 300 });
    });
    await page.getByText("Свободен").waitFor();
    await t.pause(1600);
    await t.caption(null);
    await t.scrollTo(page.getByRole("button", { name: "Сохранить и продолжить" }), {
      at: 0.55,
      pause: 400,
    });
    await t.tap(page.getByRole("button", { name: "Сохранить и продолжить" }), { pause: 1300 });

    t.scene("Нижняя панель: «Главная / Поиск / Поездки / Конкурсы / Профиль»");
    await t.tap(page.getByRole("link", { name: "Главная" }).last(), { pause: 600 });
    await t.caption("Готово — можно искать тур");
    await t.pause(2600);
  },
});
