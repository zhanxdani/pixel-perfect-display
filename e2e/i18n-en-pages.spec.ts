import { expect, test } from "@playwright/test";
import {
  completeProfileSql,
  forgetLanguage,
  open,
  signIn,
  sql,
  pickLanguage,
} from "./support/helpers";

// The English site, second step (docs/i18n.md): tour and organizer pages,
// booking and sign-in in English.

const BURANA = "e5000000-0000-0000-0000-000000000007";

test.describe("English pages", () => {
  test.beforeAll(() => {
    // An automatic English version of one tour with its days; the other tours stay Russian.
    sql(`
      insert into public.tour_days (tour_id, day_number, title, description)
      values ('${BURANA}', 1, 'Бурана', 'Минарет, балбалы и музей')
      on conflict (tour_id, day_number) do nothing;
      insert into public.tour_translations (tour_id, lang, title, short_description, description, source, is_demo)
      values ('${BURANA}', 'en', 'Burana Tower in a day', 'An ancient minaret and petroglyphs.',
        'A day trip to the Burana Tower.', 'auto', true)
      on conflict (tour_id, lang) do update set title = excluded.title;
      insert into public.tour_day_translations (tour_day_id, lang, title, description, is_demo)
      select id, 'en', 'Burana', 'The minaret, stone balbals and the museum', true
      from public.tour_days where tour_id = '${BURANA}' and day_number = 1
      on conflict (tour_day_id, lang) do nothing;
    `);
  });

  test("tour page: translation, notes, review language, similar tours", async ({ page }) => {
    await open(page, "/en/tours/burana-day");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Burana Tower in a day");
    await expect(page.getByText("Automatically translated")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Itinerary" })).toBeVisible();
    await expect(page.getByText("The minaret, stone balbals and the museum")).toBeVisible();
    await expect(page.getByText("Duration", { exact: true })).toBeVisible();
    await expect(page.locator("main dl").getByText("8 hours")).toBeVisible();
    await expect(page.getByText("2,500 som").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Send a request" })).toBeVisible();
    // The review is in Russian and says so.
    await expect(page.getByRole("heading", { name: "Reviews" })).toBeVisible();
    await expect(page.getByText("Review in Russian")).toBeVisible();
    // The organizer link and similar tours stay English.
    await expect(page.getByRole("link", { name: "Ала-Тоо Трек" }).first()).toHaveAttribute(
      "href",
      "/en/organizers/ala-too-trek",
    );
    await expect(page.getByRole("heading", { name: "Similar tours" })).toBeVisible();
    await expect(page.locator("head link[rel=alternate][hreflang=ru]")).toHaveAttribute(
      "href",
      /\/tours\/burana-day$/,
    );

    // A tour without an English version: the original, with a note.
    await open(page, "/en/tours/chon-kemin-horse");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Конный тур в Чон-Кемин");
    await expect(page.getByText("Shown in the original language (Russian)")).toBeVisible();

    // The same tour in Russian: no notes.
    // Someone who reads Russian (docs/i18n.md, «Запомненный язык»).
    await forgetLanguage(page);
    await open(page, "/tours/burana-day");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Башня Бурана за один день");
    await expect(page.getByText("Automatically translated")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Оставить заявку" })).toBeVisible();

    // The language switch keeps the tour.
    await pickLanguage(page, "English");
    await expect(page).toHaveURL(/\/en\/tours\/burana-day$/);
  });

  test("a guest books from the English page through English sign-in", async ({ page }) => {
    await open(page, "/en/tours/chon-kemin-horse");
    await page.getByRole("button", { name: "Send a request" }).click();
    await expect(page.getByRole("dialog")).toContainText("Sign in or sign up to send a request");
    await page.getByRole("link", { name: "Sign in" }).last().click();
    await expect(page).toHaveURL(/\/en\/login\?redirect=/);
    await expect(page.getByRole("heading", { name: "Sign in to Tourricon" })).toBeVisible();

    await page.getByLabel("Email").fill("aigul@e2e.kg");
    await page.getByLabel("Password", { exact: true }).fill("password123");
    await page.locator("form button[type=submit]").click();
    await expect(page).toHaveURL(/\/en\/tours\/chon-kemin-horse$/);

    // A request needs a complete profile (the gate is tested in mvp.spec.ts).
    completeProfileSql("aigul@e2e.kg", "aigul_e2e");
    // aigul may already have a request for this tour from another spec.
    sql(`delete from public.bookings where tourist_id = (select id from auth.users where email = 'aigul@e2e.kg')
         and tour_id = 'e5000000-0000-0000-0000-000000000003' and status = 'new'`);
    await page.reload();
    await page.getByRole("button", { name: "Send a request" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("heading", { name: "Tour request" })).toBeVisible();
    await expect(sheet.getByLabel("Preferred date")).toBeVisible();
    // English validation messages.
    await sheet.getByRole("button", { name: "Send request" }).click();
    await expect(
      sheet
        .locator("[id$=-error], p.text-destructive, [role=alert]")
        .getByText("Choose a date")
        .first(),
    ).toBeVisible();
  });

  test("organizer page in English and Russian", async ({ page }) => {
    await open(page, "/en/organizers/ala-too-trek");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ала-Тоо Трек");
    await expect(page.getByText("Tour company")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tours", exact: true })).toBeVisible();
    await expect(page.locator("main a[href='/en/tours/burana-day']").first()).toBeVisible();
    await expect(page.getByText("Burana Tower in a day").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Reviews of their tours" })).toBeVisible();
    await expect(page.getByText("Review in Russian").first()).toBeVisible();

    await forgetLanguage(page);
    await open(page, "/organizers/ala-too-trek");
    await expect(page.locator("html")).toHaveAttribute("lang", "ru");
    await expect(page.getByText("Туристическая компания")).toBeVisible();
    await expect(page.locator("main a[href='/tours/burana-day']").first()).toBeVisible();
    await expect(page.getByText("Отзывы о турах")).toBeVisible();

    await open(page, "/en/organizers/no-such-operator");
    await expect(page.getByRole("heading", { name: "Tour operator not found" })).toBeVisible();
  });

  test("sign-in pages in English", async ({ page }) => {
    await open(page, "/en/register");
    await expect(page.getByRole("heading", { name: "Create an account" })).toBeVisible();
    await page.locator("form button[type=submit]").click();
    await expect(page.getByText("Enter your name")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in", exact: true }).last()).toHaveAttribute(
      "href",
      /^\/en\/login/,
    );

    await open(page, "/en/login");
    await page.getByLabel("Email").fill("aigul@e2e.kg");
    await page.getByLabel("Password", { exact: true }).fill("wrong-password");
    await page.locator("form button[type=submit]").click();
    await expect(page.getByText("Wrong email or password")).toBeVisible();
    await page.getByRole("link", { name: "Forgot your password?" }).click();
    await expect(page).toHaveURL(/\/en\/forgot-password$/);
    await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  });

  test("signed in, the English page books in English", async ({ page }) => {
    await signIn(page, "nurbek@e2e.kg");
    await open(page, "/en/tours/burana-day");
    await expect(page.getByRole("button", { name: "Send a request" })).toBeVisible();
  });
});
