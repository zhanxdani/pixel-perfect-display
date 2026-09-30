import { expect, test } from "@playwright/test";
import { open, rpcFromPage, setGoogleAccount, signOut, sql, uniqueEmail } from "./support/helpers";

const userByEmail = (email: string, column: string) =>
  sql(
    `select ${column} from public.profiles p join auth.users u on u.id = p.id where u.email = '${email}'`,
  );

test.describe("sign-in with Google", () => {
  test("a new organizer signs up with Google and goes to the organizer setup", async ({ page }) => {
    const email = uniqueEmail("google-org");
    await setGoogleAccount({ email, name: "Нурлан Гугл" });

    await open(page, "/register?role=organizer");
    await expect(page.getByRole("radio", { name: /Хочу проводить туры/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByText(/Продолжая с Google, вы принимаете/)).toBeVisible();
    await page.getByRole("button", { name: "Продолжить с Google" }).click();

    await expect(page).toHaveURL(/\/organizer\/onboarding$/);
    // One account: the email is confirmed by Google, the name comes from it,
    // the account is a traveller until the organizer profile exists.
    expect(
      sql(`select email_confirmed_at is not null from auth.users where email = '${email}'`),
    ).toBe("t");
    expect(userByEmail(email, "p.name")).toBe("Нурлан Гугл");
    expect(userByEmail(email, "p.active_mode")).toBe("tourist");
    expect(userByEmail(email, "p.is_admin")).toBe("f");
  });

  test("a new traveller signs up with Google and can book right away", async ({ page }) => {
    const email = uniqueEmail("google-tourist");
    await setGoogleAccount({ email, name: "Жылдыз" });

    await open(page, "/register");
    await page.getByRole("button", { name: "Продолжить с Google" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByText("Режим путешественника").first()).toBeVisible();

    const booking = await rpcFromPage(page, "create_booking", {
      tour_id: "e5000000-0000-0000-0000-000000000001",
      contact_name: "Жылдыз",
      contact_phone: "+996 555 900 100",
      contact_email: null,
      desired_date: new Date(Date.now() + 9 * 86400e3).toISOString().slice(0, 10),
      participants_count: 1,
      comment: null,
    });
    expect(booking.status).toBe(200);
  });

  test("an existing account signs in with Google — no second account", async ({ page }) => {
    await setGoogleAccount({ email: "aigul@e2e.kg", name: "Aigul Google" });
    const before = sql(`select count(*) from auth.users`);

    await open(page, "/login");
    await page.getByRole("button", { name: "Войти через Google" }).click();
    await expect(page).toHaveURL(/\/account$/);
    expect(sql(`select count(*) from auth.users`)).toBe(before);
    // The name in the existing profile is kept.
    expect(userByEmail("aigul@e2e.kg", "p.name")).toBe("Айгуль");
  });

  test("the page the user came from is kept", async ({ page }) => {
    await setGoogleAccount({ email: "aigul@e2e.kg", name: "Aigul Google" });
    await open(page, "/login?redirect=%2Ftours%2Fala-archa-hike");
    await page.getByRole("button", { name: "Войти через Google" }).click();
    await expect(page).toHaveURL(/\/tours\/ala-archa-hike$/);
    await signOut(page);
  });

  test("cancelling at Google shows a message and keeps the user signed out", async ({ page }) => {
    await setGoogleAccount({ cancel: true });
    await open(page, "/login");
    await page.getByRole("button", { name: "Войти через Google" }).click();
    await expect(page.getByRole("alert")).toContainText("Вход через Google отменён.");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("link", { name: "Войти" }).first()).toBeVisible();
  });

  test("the button is hidden while Google sign-in is off in the project", async ({ page }) => {
    await page.route("**/auth/v1/settings", (route) =>
      route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ external: { email: true } }),
      }),
    );
    await open(page, "/login");
    await expect(page.getByRole("button", { name: "Войти", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Войти через Google" })).toHaveCount(0);
    await open(page, "/register");
    await expect(page.getByRole("button", { name: "Продолжить с Google" })).toHaveCount(0);
  });
});
