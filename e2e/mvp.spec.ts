import { expect, test } from "@playwright/test";
import { completeProfile, open, signInByForm, signOut, sql } from "./support/helpers";

// The main MVP path: a guest finds a tour, a traveller books it, the organizer
// accepts, the traveller gets the organizer's contacts, and the admin publishes
// a tour from the moderation queue.
test("catalog → booking → organizer accepts → contacts → moderation", async ({ page }) => {
  const tourUrl = "/tours/ala-archa-hike";
  // Aigul as in the seed, whatever ran before (i18n-en-pages completes her profile):
  // the booking first asks her to tell about herself.
  sql(`update public.profiles set profile_completed_at = null, last_name = null, username = null,
         avatar_url = null
       where id = (select id from auth.users where email = 'aigul@e2e.kg')`);

  await test.step("a guest finds the tour and is asked to sign in to book", async () => {
    await open(page, "/tours");
    await page
      .getByRole("link", { name: /Поход в ущелье Ала-Арча/ })
      .first()
      .click();
    await expect(page).toHaveURL(new RegExp(`${tourUrl}$`));
    await expect(page.getByRole("heading", { name: "Поход в ущелье Ала-Арча" })).toBeVisible();
    await page.getByRole("button", { name: "Оставить заявку" }).first().click();
    await expect(page.getByRole("dialog").getByRole("link", { name: "Войти" })).toBeVisible();
  });

  await test.step("the traveller signs in and sends a booking", async () => {
    await signInByForm(page, "aigul@e2e.kg");
    await open(page, tourUrl);
    await page.getByRole("button", { name: "Оставить заявку" }).first().click();
    const dialog = page.getByRole("dialog");
    // An incomplete profile: «Расскажите о себе» first, then back to the tour.
    await expect(dialog.getByText("Сначала расскажите о себе")).toBeVisible();
    await dialog.getByRole("link", { name: "Заполнить профиль" }).click();
    await completeProfile(page, { lastName: "Асанова", username: "aigul_e2e" });
    await expect(page).toHaveURL(new RegExp(`${tourUrl}$`));
    await page.getByRole("button", { name: "Оставить заявку" }).first().click();
    await dialog.getByLabel("Имя").fill("Айгуль");
    await dialog.getByLabel("Телефон").fill("+996 555 700 800");
    await dialog.locator("#bk-date").click();
    await page
      .locator("[data-radix-popper-content-wrapper] button:not([disabled])")
      .filter({ hasText: /^\d{1,2}$/ })
      .first()
      .click();
    await dialog.getByRole("button", { name: "Отправить заявку" }).click();
    await expect(dialog.getByRole("heading", { name: "Заявка отправлена" })).toBeVisible();

    await open(page, "/account/bookings");
    await expect(page.getByText("Поход в ущелье Ала-Арча").first()).toBeVisible();
    await expect(page.getByText("Ожидает подтверждения").first()).toBeVisible();
    await expect(page.getByText("+996 555 100 200")).toHaveCount(0); // no contacts yet
    await signOut(page);
  });

  await test.step("the organizer sees the new booking and accepts it", async () => {
    await signInByForm(page, "altyn@e2e.kg");
    await expect(page).toHaveURL(/\/organizer$/);
    await page
      .getByRole("link", { name: /^Заявки/ })
      .first()
      .click();
    // Bookings are cards; the actions are in the booking panel.
    await page
      .getByRole("button")
      .filter({ hasText: "Айгуль" })
      .filter({ hasText: "Ала-Арча" })
      .first()
      .click();
    const panel = page.getByRole("dialog");
    await panel.getByRole("button", { name: "Принять" }).click();
    await expect(panel.getByText("Подтверждена").first()).toBeVisible();
    expect(
      sql(`select status from public.bookings where tour_id = 'e5000000-0000-0000-0000-000000000001'
           and tourist_id = 'e0000000-0000-0000-0000-000000000003'`),
    ).toBe("accepted");
    await signOut(page);
  });

  await test.step("the traveller sees the accepted booking with the organizer's contacts", async () => {
    await signInByForm(page, "aigul@e2e.kg");
    await open(page, "/account/bookings");
    await expect(page.getByText("Подтверждена").first()).toBeVisible();
    await expect(page.getByText("+996 555 100 200").first()).toBeVisible();
    await signOut(page);
  });

  await test.step("the admin publishes a tour from the moderation queue", async () => {
    await signInByForm(page, "admin@e2e.kg");
    await open(page, "/admin/moderation");
    await page.getByText("Скитур в Караколе").first().click();
    await expect(page).toHaveURL(/\/admin\/moderation\/e5000000-0000-0000-0000-000000000002/);
    await page.getByRole("button", { name: "Опубликовать" }).first().click();
    const confirm = page.getByRole("alertdialog");
    if (await confirm.isVisible().catch(() => false)) {
      await confirm.getByRole("button", { name: /Опубликовать/ }).click();
    }
    await expect
      .poll(() => sql(`select status from public.tours where slug = 'karakol-skitour'`))
      .toBe("published");
    await signOut(page);

    await open(page, "/tours");
    await expect(page.getByText("Скитур в Караколе").first()).toBeVisible();
  });
});
