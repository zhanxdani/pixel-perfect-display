import { expect, test } from "@playwright/test";
import {
  PASSWORD,
  completeProfile,
  confirmEmail,
  open,
  rpcAs,
  rpcFromPage,
  sendBooking,
  sql,
  uniqueEmail,
} from "./support/helpers";

// One account, two modes: a traveller becomes an organizer, creates a tour,
// books someone else's tour as a traveller, cannot book their own, and sees a
// new booking on their tour after switching back.
test("traveller → organizer → traveller → organizer", async ({ page }) => {
  const email = uniqueEmail("dual");
  const name = "Бакыт";

  await test.step("sign up as a traveller and confirm the email", async () => {
    await open(page, "/register");
    // No role cards before the form: a new account is a traveller, the
    // organizer sign-up is one line under the form.
    await expect(page.getByRole("heading", { name: "Создайте аккаунт" })).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(0);
    await expect(page.getByTestId("register-role-switch")).toContainText("Проводите туры?");
    await page.getByLabel("Имя").fill(name);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
    await page.getByRole("checkbox").click();
    await page.getByRole("button", { name: "Зарегистрироваться" }).click();
    await expect(page.getByText(email)).toBeVisible(); // «check your email» screen
    expect(
      sql(`select raw_user_meta_data ->> 'initial_mode' from auth.users where email = '${email}'`),
    ).toBe("tourist");

    await confirmEmail(page, email);
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/);
    expect(
      sql(
        `select active_mode from public.profiles p join auth.users u on u.id = p.id where u.email = '${email}'`,
      ),
    ).toBe("tourist");
  });

  await test.step("«Стать организатором» → setup", async () => {
    await open(page, "/account");
    await page.getByRole("link", { name: "Стать организатором" }).first().click();
    await expect(page).toHaveURL(/\/organizer\/onboarding$/);
    await expect(page.getByText(/Ваш аккаунт путешественника сохранится/)).toBeVisible();

    await page.locator("#org-name").fill("Бакыт Тур");
    await page.locator("#org-region").selectOption({ label: "Чуйская область" });
    await page.locator("#org-phone").fill("+996 555 300 400");
    await page.locator("form button[type=submit]").click();

    await expect(page).toHaveURL(/\/organizer$/);
    await expect(page.getByText("Добро пожаловать в режим организатора!")).toBeVisible();
    await expect(page.getByText("Режим организатора").first()).toBeVisible();
  });

  let tourId = "";
  await test.step("create a tour", async () => {
    await open(page, "/organizer/tours/new");
    // A new tour needs a complete profile: «Расскажите о себе», then back to the new tour.
    await completeProfile(page, {
      lastName: "Осмонов",
      username: `dual_${Date.now().toString(36)}`,
    });
    await expect(page).toHaveURL(/\/organizer\/tours\/new$/);
    await page.locator("#tr-title").fill("Конная прогулка по Суусамыру");
    await page.locator("#tr-price").fill("4500");
    await page.getByRole("button", { name: "Черновик" }).click();
    await expect(page).toHaveURL(/\/organizer\/tours\/[0-9a-f-]{36}\/edit$/);
    tourId = page.url().match(/tours\/([0-9a-f-]{36})\/edit/)![1]!;
    // Moderation is the admin's part (covered by the MVP scenario): publish it here.
    sql(`update public.tours set status = 'published', published_at = now(), max_participants = 10,
         slug = 'suusamyr-${tourId.slice(0, 8)}' where id = '${tourId}'`);
  });
  const ownSlug = `suusamyr-${tourId.slice(0, 8)}`;

  await test.step("switch to the traveller mode", async () => {
    await page.getByRole("button", { name: "Режим путешественника" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByText("Вы в режиме путешественника")).toBeVisible();
    await expect
      .poll(() =>
        sql(
          `select active_mode from public.profiles p join auth.users u on u.id = p.id where u.email = '${email}'`,
        ),
      )
      .toBe("tourist");
  });

  await test.step("a booking on someone else's tour goes through", async () => {
    await open(page, "/tours/ala-archa-hike");
    await sendBooking(page, { name, phone: "+996 555 300 400" });
    expect(
      sql(`select count(*) from public.bookings b join auth.users u on u.id = b.tourist_id
           where u.email = '${email}' and b.tour_id = 'e5000000-0000-0000-0000-000000000001'`),
    ).toBe("1");
  });

  await test.step("a booking on one's own tour is impossible", async () => {
    await open(page, `/tours/${ownSlug}`);
    await expect(page.getByText("Это ваш тур")).toBeVisible();
    await expect(page.getByRole("button", { name: "Оставить заявку" })).toHaveCount(0);

    const direct = await rpcFromPage(page, "create_booking", {
      tour_id: tourId,
      contact_name: name,
      contact_phone: "+996 555 300 400",
      contact_email: null,
      desired_date: new Date(Date.now() + 5 * 86400e3).toISOString().slice(0, 10),
      participants_count: 1,
      comment: null,
    });
    expect(direct.status).toBeGreaterThanOrEqual(400);
    // Stable code first, then the Russian text (docs/i18n.md).
    expect(direct.body?.["message"]).toBe(
      "own_tour_booking: Нельзя оставить заявку на собственный тур",
    );
    expect(direct.body?.["hint"]).toBe("own_tour");
    expect(sql(`select count(*) from public.bookings where tour_id = '${tourId}'`)).toBe("0");
  });

  await test.step("another traveller books the new tour", async () => {
    const res = await rpcAs("aigul@e2e.kg", "create_booking", {
      tour_id: tourId,
      contact_name: "Айгуль",
      contact_phone: "+996 555 700 800",
      contact_email: null,
      desired_date: new Date(Date.now() + 7 * 86400e3).toISOString().slice(0, 10),
      participants_count: 2,
      comment: "Будем вдвоём",
    });
    expect(res.status).toBe(200);
  });

  await test.step("back in the organizer mode the new booking is shown with a counter", async () => {
    await open(page, "/account");
    await page.getByRole("button", { name: "Режим организатора" }).click();
    await expect(page).toHaveURL(/\/organizer$/);
    await expect(page.getByText("Вы в режиме организатора")).toBeVisible();

    const bookingsLink = page.getByRole("link", { name: /^Заявки/ }).first();
    await expect(bookingsLink).toContainText("1");
    await bookingsLink.click();
    await expect(page).toHaveURL(/\/organizer\/bookings/);
    await expect(page.getByText("Айгуль")).toBeVisible();
    await expect(page.getByText("Конная прогулка по Суусамыру").first()).toBeVisible();
    // The organizer's own trip (the booking on Ala-Archa) is not among the tour's bookings.
    await expect(page.getByText("Поход в ущелье Ала-Арча")).toHaveCount(0);
  });
});

// The role is one line under the form, not two cards before it: «Регистрация
// организатора» signs up into the organizer setup, «Обычная регистрация» goes back.
test("the organizer sign-up is one line under the form", async ({ page }) => {
  await open(page, "/register?redirect=%2Ftours");
  const line = page.getByTestId("register-role-switch");
  await page.getByLabel("Имя").fill("Нурбек");
  await line.getByRole("link", { name: "Регистрация организатора" }).click();
  await expect(page.getByRole("heading", { name: "Регистрация организатора" })).toBeVisible();
  await expect(page).toHaveURL(/\/register\?(?=.*role=organizer)(?=.*redirect=%2Ftours)/);
  // What was typed stays.
  await expect(page.getByLabel("Имя")).toHaveValue("Нурбек");

  await line.getByRole("link", { name: "Обычная регистрация" }).click();
  await expect(page.getByRole("heading", { name: "Создайте аккаунт" })).toBeVisible();
  await expect(page).not.toHaveURL(/role=/);
  await line.getByRole("link", { name: "Регистрация организатора" }).click();

  const email = uniqueEmail("org-line");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.getByRole("checkbox").click();
  await page.getByRole("button", { name: "Зарегистрироваться" }).click();
  await expect(page.getByText(email)).toBeVisible();
  expect(
    sql(`select raw_user_meta_data ->> 'initial_mode' from auth.users where email = '${email}'`),
  ).toBe("organizer");
});
