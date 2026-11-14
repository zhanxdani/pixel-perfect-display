import { expect, test } from "@playwright/test";
import {
  APP_URL,
  GOOGLE_DIRECT,
  open,
  rpcFromPage,
  setGoogleAccount,
  signOut,
  sql,
  uniqueEmail,
  watchGoogleSignIn,
} from "./support/helpers";

const userByEmail = (email: string, column: string) =>
  sql(
    `select ${column} from public.profiles p join auth.users u on u.id = p.id where u.email = '${email}'`,
  );

test.describe("sign-in with Google", () => {
  let google: URL[] = [];
  test.beforeEach(({ page }) => {
    google = watchGoogleSignIn(page);
  });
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
    if (GOOGLE_DIRECT) {
      // Google itself was asked for an ID token, back to the site's own address: its
      // screen names the site, not the Supabase project (src/lib/oauth.ts).
      expect(google[0]?.pathname).toBe("/e2e/google/auth");
      expect(google[0]?.searchParams.get("client_id")).toBe("e2e-google-client");
      expect(google[0]?.searchParams.get("response_type")).toBe("id_token");
      expect(google[0]?.searchParams.get("redirect_uri")).toBe(
        `${new URL(APP_URL).origin}/auth/google`,
      );
      expect(google[0]?.searchParams.get("scope")).toBe("openid email profile");
      // The hash of the nonce goes to Google; the nonce itself stays in the browser.
      expect(google[0]?.searchParams.get("nonce")).toMatch(/^[0-9a-f]{64}$/);
      expect(google[0]?.searchParams.get("state")).toMatch(/^[0-9a-f]{48}$/);
    } else {
      // Supabase Auth was asked for Google, back to the site's home page.
      expect(google[0]?.pathname).toBe("/auth/v1/authorize");
      expect(google[0]?.searchParams.get("provider")).toBe("google");
      expect(google[0]?.searchParams.get("redirect_to")).toBe(new URL(APP_URL).origin);
    }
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
    await expect(page.getByText("Вход через Google отменён.")).toBeVisible();
    if (GOOGLE_DIRECT) {
      // The return page says so and offers the way back; the refusal is not left in the address.
      await expect(page).toHaveURL(`${APP_URL}/auth/google`);
      await page.getByRole("link", { name: "Попробовать ещё раз" }).click();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole("button", { name: "Войти через Google" })).toBeVisible();
    } else {
      await expect(page.getByRole("link", { name: "Войти" }).first()).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`^${APP_URL}/?(#.*)?$`));
    }
  });

  test("the return page speaks the language the sign-in started in", async ({ page }) => {
    test.skip(!GOOGLE_DIRECT, "the site's own return page: the direct way only");
    await setGoogleAccount({ cancel: true });
    await open(page, "/en/login");
    await page.getByRole("button", { name: "Sign in with Google" }).click();
    await expect(page.getByRole("alert")).toHaveText("Google sign-in was cancelled.");
    await page.getByRole("link", { name: "Try again" }).click();
    await expect(page).toHaveURL(/\/en\/login$/);

    await setGoogleAccount({ email: "aigul@e2e.kg", name: "Aigul Google" });
    await page.getByRole("button", { name: "Sign in with Google" }).click();
    await expect(page).toHaveURL(/\/en\/account$/);
    await signOut(page);
  });

  test("an answer that is not for this browser's sign-in opens no session", async ({ page }) => {
    test.skip(!GOOGLE_DIRECT, "the site's own return page: the direct way only");
    // Nothing was started here: no nonce and no state to check the token against.
    await setGoogleAccount({ email: "aigul@e2e.kg", name: "Aigul Google" });
    await page.goto(`${APP_URL}/auth/google#id_token=e30.e30.x&state=someone-elses`);
    await expect(page.getByRole("alert")).toHaveText(/Не удалось войти через Google/);
    await expect(page).toHaveURL(`${APP_URL}/auth/google`);

    // Started here, but the state in the answer is another one.
    await open(page, "/login");
    await page.route("**/e2e/google/auth**", async (route) => {
      const url = new URL(route.request().url());
      url.searchParams.set("state", "0".repeat(48));
      await route.continue({ url: url.toString() });
    });
    await page.getByRole("button", { name: "Войти через Google" }).click();
    await expect(page.getByRole("alert")).toHaveText(/Не удалось войти через Google/);
    await page.unroute("**/e2e/google/auth**");
    await open(page, "/account");
    await expect(page).toHaveURL(/\/login/);
  });

  test("an ordinary visit to the home page is not taken for a Google return", async ({ page }) => {
    await setGoogleAccount({ email: "aigul@e2e.kg", name: "Aigul Google" });
    await open(page, "/login");
    await page.getByRole("button", { name: "Войти через Google" }).click();
    await expect(page).toHaveURL(/\/account$/);
    await open(page, "/");
    await page.waitForTimeout(1500);
    await expect(page).toHaveURL(new RegExp(`^${APP_URL}/?$`));
    await signOut(page);
  });
});
