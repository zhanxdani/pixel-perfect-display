import { expect, test } from "@playwright/test";
import { open, signIn, signOut, sql } from "./support/helpers";

// The English site, third step (docs/i18n.md): translations in the organizer
// cabinet, the tourist's language in bookings, "Mark reviewed" for admins.

const KARAKOL = "e5000000-0000-0000-0000-000000000006";
const ORGANIZER = "e4000000-0000-0000-0000-000000000002";

test.describe("Translations in the cabinet", () => {
  test.beforeAll(() => {
    sql(`
      insert into public.tour_days (tour_id, day_number, title, description)
      values ('${KARAKOL}', 1, 'Каракол', 'Дунганская мечеть и пристань')
      on conflict (tour_id, day_number) do nothing;
    `);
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
      update public.profiles set preferred_language = 'ru'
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
    await panel.locator("#tt-title").fill("Ka");
    await panel.getByRole("button", { name: "Сохранить перевод" }).click();
    await expect(panel.locator("#tt-title-error")).toHaveText("Название — от 3 до 120 символов");

    await panel.locator("#tt-title").fill("Karakol in a day");
    await panel.locator("#tt-short").fill("The Dungan mosque and the pier.");
    await panel.getByLabel("Название дня").fill("Karakol");
    await panel.getByLabel("Что будет в этот день").fill("The Dungan mosque and the pier");
    await panel.locator("#tt-included").fill("Transport\nGuide");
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

    // The profile description in English.
    await open(page, "/organizer/profile");
    await expect(page.getByRole("heading", { name: "Описание на английском" })).toBeVisible();
    await page.locator("#org-translation").fill("Treks and day trips around Kyrgyzstan.");
    await page.getByRole("button", { name: "Сохранить описание" }).click();
    await expect(page.getByText("Описание сохранено")).toBeVisible();
    await open(page, "/en/organizers/ala-too-trek");
    await expect(page.getByText("Treks and day trips around Kyrgyzstan.")).toBeVisible();

    // Removing the tour translation: the English page shows the original again.
    await open(page, `/organizer/tours/${KARAKOL}/edit?tab=translation`);
    const again = page.getByRole("tabpanel", { name: "Английская версия" });
    await expect(again.locator("#tt-title")).toHaveValue("Karakol in a day");
    await again.getByRole("button", { name: "Удалить перевод" }).click();
    await again.getByRole("button", { name: "Удалить", exact: true }).click();
    await expect(again.getByText("Перевод удалён")).toBeVisible();
    expect(sql(`select count(*) from public.tour_translations where tour_id = '${KARAKOL}'`)).toBe(
      "0",
    );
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
    await expect(dialog.getByText("Request sent!")).toBeVisible();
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
