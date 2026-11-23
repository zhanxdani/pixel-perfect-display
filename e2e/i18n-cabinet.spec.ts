import { expect, test } from "@playwright/test";
import { completeProfileSql, forgetLanguage, open, signIn, signOut, sql } from "./support/helpers";

// The English site, third step (docs/i18n.md): translations in the organizer
// cabinet (English and Kyrgyz), the tourist's language in bookings, "Mark
// reviewed" for admins.

const KARAKOL = "e5000000-0000-0000-0000-000000000006";
const ORGANIZER = "e4000000-0000-0000-0000-000000000002";

test.describe("Translations in the cabinet", () => {
  test.beforeAll(() => {
    sql(`
      insert into public.tour_days (tour_id, day_number, title, description)
      values ('${KARAKOL}', 1, 'Каракол', 'Дунганская мечеть и пристань')
      on conflict (tour_id, day_number) do nothing;
    `);
    // The traveller's requests below: a request needs a complete profile.
    completeProfileSql("nurbek@e2e.kg", "nurbek_e2e");
  });

  // Other specs see Karakol and the organizer as they were.
  test.afterAll(() => {
    sql(`
      delete from public.bookings where tour_id = '${KARAKOL}';
      delete from public.tour_translations where tour_id = '${KARAKOL}';
      delete from public.tour_day_translations where tour_day_id in
        (select id from public.tour_days where tour_id = '${KARAKOL}');
      delete from public.organizer_translations where organizer_id = '${ORGANIZER}';
      update public.tours set edited_after_review = false where id = '${KARAKOL}';
      update public.profiles set preferred_language = 'ru', username = null, avatar_url = null
      where id = (select id from auth.users where email = 'nurbek@e2e.kg');
    `);
  });

  test("the organizer writes the English version of a tour and of the profile", async ({
    page,
  }) => {
    await signIn(page, "trek@e2e.kg");
    await open(page, `/organizer/tours/${KARAKOL}/edit`);
    await page.getByRole("tab", { name: "Английская версия" }).click();
    await expect(page).toHaveURL(/tab=translation/);
    const panel = page.getByRole("tabpanel", { name: "Английская версия" });
    await expect(panel.getByText("Перевода пока нет")).toBeVisible();
    await expect(panel.getByText("Тур опубликован: перевод появится")).toBeVisible();
    // The original is shown under the fields.
    await expect(panel.getByText("Каракол за один день")).toBeVisible();

    // Too short a title.
    await panel.locator("#tt-en-title").fill("Ka");
    await panel.getByRole("button", { name: "Сохранить перевод" }).click();
    await expect(panel.locator("#tt-en-title-error")).toHaveText("Название — от 3 до 120 символов");

    await panel.locator("#tt-en-title").fill("Karakol in a day");
    await panel.locator("#tt-en-short").fill("The Dungan mosque and the pier.");
    await panel.getByLabel("Название дня").fill("Karakol");
    await panel.getByLabel("Что будет в этот день").fill("The Dungan mosque and the pier");
    await panel.locator("#tt-en-included").fill("Transport\nGuide");
    await panel.getByRole("button", { name: "Сохранить перевод" }).click();
    await expect(panel.getByText("Перевод сохранён")).toBeVisible();

    // Saved as the organizer's own text; the tour stays published, flagged for the admin.
    expect(
      sql(`select source || ' ' || array_to_string(included, ',') from public.tour_translations
           where tour_id = '${KARAKOL}' and lang = 'en'`),
    ).toBe("organizer Transport,Guide");
    expect(
      sql(`select status || ' ' || edited_after_review from public.tours where id = '${KARAKOL}'`),
    ).toBe("published true");

    // Switching tabs keeps unsaved changes of the main version.
    await page.getByRole("tab", { name: "Основная версия" }).click();
    await page.locator("#tr-title").fill("Каракол за один день!");
    await page.getByRole("tab", { name: "Английская версия" }).click();
    await page.getByRole("tab", { name: "Основная версия" }).click();
    await expect(page.locator("#tr-title")).toHaveValue("Каракол за один день!");

    // The English page shows the organizer's translation without a note.
    await open(page, "/en/tours/karakol-day");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Karakol in a day");
    await expect(page.getByText("Automatically translated")).toHaveCount(0);
    await expect(page.getByText("The Dungan mosque and the pier", { exact: true })).toBeVisible();

    // The profile description in English (a card per language).
    // The English and Kyrgyz pages above set the remembered language, and the
    // profile follows it (docs/i18n.md, «Кабинет организатора на трёх языках»).
    await forgetLanguage(page);
    await open(page, "/organizer/profile");
    const enCard = page
      .locator("form")
      .filter({ has: page.getByRole("heading", { name: "Описание на английском" }) });
    await enCard.locator("#org-translation-en").fill("Treks and day trips around Kyrgyzstan.");
    await enCard.getByRole("button", { name: "Сохранить описание" }).click();
    await expect(enCard.getByText("Описание сохранено")).toBeVisible();
    await open(page, "/en/organizers/ala-too-trek");
    await expect(page.getByText("Treks and day trips around Kyrgyzstan.")).toBeVisible();

    // Removing the tour translation: the English page shows the original again.
    // /en/organizers/… remembered English, and the tour editor follows the
    // remembered language too (docs/i18n.md, «Кабинет организатора на трёх
    // языках»): forgotten, so the editor is Russian as the labels below expect.
    await forgetLanguage(page);
    await open(page, `/organizer/tours/${KARAKOL}/edit?tab=translation`);
    const again = page.getByRole("tabpanel", { name: "Английская версия" });
    await expect(again.locator("#tt-en-title")).toHaveValue("Karakol in a day");
    await again.getByRole("button", { name: "Удалить перевод" }).click();
    await again.getByRole("button", { name: "Удалить", exact: true }).click();
    await expect(again.getByText("Перевод удалён")).toBeVisible();
    expect(sql(`select count(*) from public.tour_translations where tour_id = '${KARAKOL}'`)).toBe(
      "0",
    );
  });

  test("the organizer writes the Kyrgyz version too; the Kyrgyz site and the admin show it", async ({
    page,
  }) => {
    await signIn(page, "trek@e2e.kg");
    await open(page, `/organizer/tours/${KARAKOL}/edit`);
    // A Russian tour has two translations: English and Kyrgyz.
    await expect(page.getByRole("tab")).toHaveText([
      "Основная версия",
      "Английская версия",
      "Кыргызская версия",
    ]);
    await page.getByRole("tab", { name: "Кыргызская версия" }).click();
    await expect(page).toHaveURL(/tab=translation&lang=ky/);
    const panel = page.getByRole("tabpanel", { name: "Кыргызская версия" });
    await expect(panel.getByText("Перевода пока нет")).toBeVisible();
    await panel.locator("#tt-ky-title").fill("Каракол бир күндө");
    await panel.locator("#tt-ky-short").fill("Дуңган мечити жана пристань.");
    await panel.getByRole("button", { name: "Сохранить перевод" }).click();
    await expect(panel.getByText("Перевод сохранён")).toBeVisible();
    expect(
      sql(`select source || ' ' || title from public.tour_translations
           where tour_id = '${KARAKOL}' and lang = 'ky'`),
    ).toBe("organizer Каракол бир күндө");

    // The Kyrgyz page shows it; the English one does not.
    await open(page, "/ky/tours/karakol-day");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Каракол бир күндө");
    await expect(page.getByText("Түп нускасы көрсөтүлдү")).toHaveCount(0);
    await open(page, "/en/tours/karakol-day");
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText("Каракол бир күндө");

    // The profile description in Kyrgyz.
    // The English and Kyrgyz pages above set the remembered language, and the
    // profile follows it (docs/i18n.md, «Кабинет организатора на трёх языках»).
    await forgetLanguage(page);
    await open(page, "/organizer/profile");
    const kyCard = page
      .locator("form")
      .filter({ has: page.getByRole("heading", { name: "Описание на кыргызском" }) });
    await kyCard.locator("#org-translation-ky").fill("Кыргызстан боюнча жөө жүрүштөр.");
    await kyCard.getByRole("button", { name: "Сохранить описание" }).click();
    await expect(kyCard.getByText("Описание сохранено")).toBeVisible();
    await open(page, "/ky/organizers/ala-too-trek");
    await expect(page.getByText("Кыргызстан боюнча жөө жүрүштөр.")).toBeVisible();
    await signOut(page);

    // The admin switches the tour preview to Kyrgyz.
    await signIn(page, "admin@e2e.kg");
    await open(page, `/admin/tours/${KARAKOL}`);
    await page.getByRole("button", { name: "Кыргызская версия" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Каракол бир күндө" })).toBeVisible();
    await expect(page.getByText("Перевод организатора.")).toBeVisible();
  });

  test("a request from the Kyrgyz page reaches the organizer with its language", async ({
    page,
  }) => {
    sql(`delete from public.bookings where tour_id = '${KARAKOL}';`);
    await signIn(page, "nurbek@e2e.kg");
    await open(page, "/ky/tours/karakol-day");
    await page.getByRole("button", { name: "Өтүнмө калтыруу" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Аты").fill("Nurbek");
    await dialog.getByLabel("Телефон").fill("+996 555 300 400");
    await dialog.locator("#bk-date").click();
    // The calendar speaks Kyrgyz: month names and weekdays.
    const calendar = page.locator("[data-radix-popper-content-wrapper]");
    await expect(calendar).toContainText(
      /(январь|февраль|март|апрель|май|июнь|июль|август|сентябрь|октябрь|ноябрь|декабрь)/i,
    );
    await expect(calendar).toContainText("дш");
    await calendar
      .locator("button:not([disabled])")
      .filter({ hasText: /^\d{1,2}$/ })
      .first()
      .click();
    await expect(dialog.locator("#bk-date")).toContainText(/\d{4}-ж\., \d{1,2}-/);
    await dialog.getByRole("button", { name: "Өтүнмө жөнөтүү" }).click();
    await expect(dialog.getByRole("heading", { name: "Өтүнмө жөнөтүлдү" })).toBeVisible();
    expect(sql(`select language from public.bookings where tour_id = '${KARAKOL}'`)).toBe("ky");
    await signOut(page);

    await signIn(page, "trek@e2e.kg");
    await open(page, "/organizer/bookings");
    const row = page.getByRole("button", { name: /Nurbek/ });
    await expect(row.getByText("Язык туриста: кыргызский")).toBeAttached();
    await row.click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText("с версии сайта на языке: кыргызский")).toBeVisible();
    await expect(sheet.getByRole("link", { name: "Написать в WhatsApp" })).toHaveAttribute(
      "href",
      /text=%D0%A1%D0%B0%D0%BB%D0%B0%D0%BC%D0%B0%D1%82%D1%81%D1%8B%D0%B7%D0%B1%D1%8B%2C%20Nurbek/,
    );
    sql(`delete from public.bookings where tour_id = '${KARAKOL}';`);
  });

  test("a request from the English page reaches the organizer with its language", async ({
    page,
  }) => {
    await signIn(page, "nurbek@e2e.kg");
    await open(page, "/en/tours/karakol-day");
    await page.getByRole("button", { name: "Send a request" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("Nurbek");
    await dialog.getByLabel("Phone").fill("+996 555 300 400");
    await dialog.locator("#bk-date").click();
    await page
      .locator("[data-radix-popper-content-wrapper] button:not([disabled])")
      .filter({ hasText: /^\d{1,2}$/ })
      .first()
      .click();
    await dialog.getByRole("button", { name: "Send request" }).click();
    await expect(dialog.getByRole("heading", { name: "Request sent" })).toBeVisible();
    expect(sql(`select language from public.bookings where tour_id = '${KARAKOL}'`)).toBe("en");
    await signOut(page);

    await signIn(page, "trek@e2e.kg");
    await open(page, "/organizer/bookings");
    const row = page.getByRole("button", { name: /Nurbek/ });
    await expect(row.getByText("Язык туриста: английский")).toBeAttached();
    await row.click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByText("с версии сайта на языке: английский")).toBeVisible();
    await expect(sheet.getByRole("link", { name: "Написать в WhatsApp" })).toHaveAttribute(
      "href",
      /text=Hello%2C%20Nurbek/,
    );
  });

  test("the admin reviews a changed translation", async ({ page }) => {
    sql(`
      insert into public.tour_translations (tour_id, lang, title, source)
      values ('${KARAKOL}', 'en', 'Karakol in one day', 'organizer')
      on conflict (tour_id, lang) do update set title = excluded.title;
      update public.tours set edited_after_review = true where id = '${KARAKOL}';
    `);
    await signIn(page, "admin@e2e.kg");

    await open(page, "/admin/tours?edited=true");
    await expect(page.getByText("Каракол за один день").first()).toBeVisible();
    await expect(page.getByText("Башня Бурана за один день")).toHaveCount(0);

    await open(page, `/admin/tours/${KARAKOL}`);
    await expect(page.getByText("организатор изменил перевод после проверки")).toBeVisible();
    await page.getByRole("button", { name: "Английская версия" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Karakol in one day" })).toBeVisible();
    await expect(page.getByText("Перевод организатора.")).toBeVisible();

    await page.getByRole("button", { name: "Отметить проверенным" }).click();
    await expect(page.getByText("Тур отмечен проверенным.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Отметить проверенным" })).toHaveCount(0);
    expect(sql(`select edited_after_review from public.tours where id = '${KARAKOL}'`)).toBe("f");
    expect(
      sql(`select count(*) from public.admin_audit_log where action = 'tour.reviewed'
           and entity_id = '${KARAKOL}'`),
    ).toBe("1");
  });
});
