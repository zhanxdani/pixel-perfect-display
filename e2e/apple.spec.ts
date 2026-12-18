import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import {
  APP_URL,
  PASSWORD,
  SUPABASE_URL,
  appleEndpoints,
  appleSession,
  appleStore,
  completeProfileSql,
  open,
  rpcAs,
  rpcWith,
  runAppleRevoke,
  runMailer,
  sendBooking,
  signOut,
  sql,
  uniqueEmail,
  useSession,
} from "./support/helpers";

// «Вход через Apple» (docs/apple-sign-in.md). The button lives in the iOS app:
// it hands Apple's identity token to Supabase Auth and gets an ordinary
// session. Here the helpers do what the app does (appleSession, appleStore),
// and the site is checked with the account that comes out of it: no name from
// Apple, «Hide My Email», the token revoked at Apple when the account goes.

const TOUR = "ala-archa-hike";
const relay = () => `${Math.random().toString(36).slice(2, 12)}@privaterelay.appleid.com`;
const subject = () => `001${Math.random().toString().slice(2, 8)}.e2e.${Date.now()}`;
const profileOf = (email: string, column: string) =>
  sql(
    `select coalesce(${column}::text, '') from public.profiles p join auth.users u on u.id = p.id where u.email = '${email}'`,
  );

test.beforeEach(async () => {
  await mock("/__mock/reset", {});
  await appleEndpoints({ reset: true, fail: false });
  sql(`delete from public.booking_emails where id is not null;
    delete from public.apple_token_revocations where id is not null;
    update public.booking_email_settings set last_run_at = null where id`);
});

test("a hidden Apple address: no name until asked, not offered as a contact, the letters reach it", async ({
  page,
}) => {
  const email = relay();
  const { status, session } = await appleSession({ sub: subject(), email });
  expect(status).toBe(200);
  // An ordinary account: the email confirmed by Apple, a traveller, no name.
  expect(
    sql(`select email_confirmed_at is not null from auth.users where email = '${email}'`),
  ).toBe("t");
  expect(profileOf(email, "p.active_mode")).toBe("tourist");
  expect(profileOf(email, "p.name")).toBe("");

  // «Расскажите о себе» has nothing to start from: Apple's token carries no name.
  await useSession(page, session!, "/account/complete");
  await expect(page.getByRole("heading", { level: 1, name: "Расскажите о себе" })).toBeVisible();
  await expect(page.getByLabel("Имя", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Фамилия")).toHaveValue("");

  // The app writes the name Apple gave it on the first sign-in — once.
  expect(
    (
      await rpcWith(session!.access_token, "set_my_name_once", {
        p_first_name: "Айбек",
        p_last_name: "Жумабаев",
      })
    ).status,
  ).toBeLessThan(300);
  await rpcWith(session!.access_token, "set_my_name_once", {
    p_first_name: "Other",
    p_last_name: "Name",
  });
  expect(profileOf(email, "p.name")).toBe("Айбек Жумабаев");
  await page.reload();
  await expect(page.getByLabel("Имя", { exact: true })).toHaveValue("Айбек");
  await expect(page.getByLabel("Фамилия")).toHaveValue("Жумабаев");

  // «Личные данные»: the address is explained, not shown as a mistake.
  await open(page, "/account/profile");
  await expect(page.locator("#profile-email")).toHaveValue(email);
  await expect(page.getByText(/Это скрытый адрес Apple/)).toBeVisible();

  // The booking form does not offer the relay address as a contact: a letter
  // the organizer writes to it from their own mailbox would bounce.
  completeProfileSql(email, `apple_${Date.now().toString(36)}`);
  await open(page, `/tours/${TOUR}`);
  await page.getByRole("button", { name: "Оставить заявку" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Имя")).toHaveValue("Айбек Жумабаев");
  await expect(dialog.getByLabel(/Email/)).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await sendBooking(page, { name: "Айбек Жумабаев", phone: "+996 555 900 177" });
  expect(
    sql(`select coalesce(b.contact_email, '') from public.bookings b
      join auth.users u on u.id = b.tourist_id where u.email = '${email}'`),
  ).toBe("");

  // Tourricon's own letters still go to the account's address — the relay one:
  // Apple passes them on, the sender being registered with it.
  const organizer = sql(`select u.email from public.tours t
    join public.organizer_profiles o on o.id = t.organizer_id
    join auth.users u on u.id = o.user_id where t.slug = '${TOUR}'`);
  const bookingId = sql(`select b.id from public.bookings b
    join auth.users u on u.id = b.tourist_id where u.email = '${email}'`);
  const accepted = await rpcAs(organizer, "change_booking_status", {
    booking_id: bookingId,
    new_status: "accepted",
  });
  expect(accepted.status).toBeLessThan(300);
  await expect
    .poll(async () => {
      await runMailer();
      return (await mock("/__mock/state")).emails.find((e) => e.to === email)?.subject ?? "";
    })
    .toContain("Заявка подтверждена");
  // The organizer's letter about the request does not carry the relay address.
  const toOrganizer = (await mock("/__mock/state")).emails.find((e) => e.to === organizer);
  expect(toOrganizer?.text ?? "").not.toContain("privaterelay");

  sql(`delete from public.bookings where id = '${bookingId}'`);
  await signOut(page);
});

test("the Apple email of an existing account opens that account, and its name stays", async ({
  page,
}) => {
  const before = sql(`select count(*) from auth.users`);
  const sub = subject();
  const first = await appleSession({ sub, email: "aigul@e2e.kg" });
  expect(first.status).toBe(200);
  expect(sql(`select count(*) from auth.users`)).toBe(before);
  expect(first.session!.user.id).toBe(
    sql(`select id from auth.users where email = 'aigul@e2e.kg'`),
  );
  // The name Apple gave the app does not replace the one the profile has.
  await rpcWith(first.session!.access_token, "set_my_name_once", {
    p_first_name: "Aigul",
    p_last_name: "Apple",
  });
  expect(profileOf("aigul@e2e.kg", "p.name")).toBe("Айгуль");

  // The same Apple ID later: the same account. The password still works too.
  const again = await appleSession({ sub, email: "aigul@e2e.kg" });
  expect(again.session!.user.id).toBe(first.session!.user.id);
  await useSession(page, again.session!, "/account");
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText("Режим путешественника").first()).toBeVisible();
  await signOut(page);
  const password = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "aigul@e2e.kg", password: PASSWORD }),
  });
  expect(password.status).toBe(200);

  // A hidden address matches nobody: a new account, though the person is the same.
  const hidden = await appleSession({ sub: subject(), email: relay() });
  expect(hidden.session!.user.id).not.toBe(first.session!.user.id);
  expect(Number(sql(`select count(*) from auth.users`))).toBe(Number(before) + 1);
});

test("a token for another app, or without this sign-in's nonce, opens no session", async () => {
  const email = uniqueEmail("apple-bad");
  expect((await appleSession({ sub: subject(), email, aud: "com.someone.else" })).status).toBe(400);
  expect((await appleSession({ sub: subject(), email, tokenNonce: "0".repeat(64) })).status).toBe(
    400,
  );
  expect(sql(`select count(*) from auth.users where email = '${email}'`)).toBe("0");
});

test("deleting an account made with Apple revokes its token at Apple", async ({ page }) => {
  const email = relay();
  const sub = subject();
  const { session } = await appleSession({ sub, email });
  const token = session!.access_token;
  const stored = () =>
    sql(`select count(*) from public.apple_tokens where user_id = '${session!.user.id}'`);

  // The authorization code: only with a session, only the account's own Apple ID, once.
  expect((await appleStore(null, `e2e-code.${sub}`)).status).toBe(401);
  const foreign = await appleStore(token, `e2e-code.${subject()}`);
  expect(foreign.status).toBe(403);
  expect(foreign.body.error).toBe("not_this_account");
  expect(stored()).toBe("0");
  expect((await appleStore(token, `e2e-code.${sub}`)).status).toBe(200);
  expect(stored()).toBe("1");
  const again = await appleStore(token, `e2e-code.${sub}`);
  expect(again.status).toBe(400);
  expect(again.body.error).toBe("apple_refused");
  const refreshToken = sql(
    `select refresh_token from public.apple_tokens where user_id = '${session!.user.id}'`,
  );
  expect((await appleEndpoints()).issued).toContain(refreshToken);

  // Nothing waits while the account lives.
  expect(await runAppleRevoke()).toMatchObject({ revoked: 0, failed: 0 });

  // The person deletes the account on the site.
  await useSession(page, session!, "/account/profile");
  await page.getByRole("button", { name: "Удалить аккаунт" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("#delete-confirm").fill("удалить");
  await dialog.getByRole("button", { name: "Удалить навсегда" }).click();
  await expect(page).toHaveURL(new RegExp(`^${APP_URL}/?$`));
  expect(sql(`select count(*) from auth.users where email = '${email}'`)).toBe("0");
  expect(stored()).toBe("0");
  expect(sql(`select count(*) from public.apple_token_revocations`)).toBe("1");

  // Only the cron's secret starts the revocation.
  const guest = await fetch(`${SUPABASE_URL}/functions/v1/apple-auth/revoke`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  expect(guest.status).toBe(401);

  // Apple is down: the token waits for the next run.
  await appleEndpoints({ fail: true });
  expect(await runAppleRevoke()).toMatchObject({ revoked: 0, failed: 1 });
  expect(sql(`select attempts || ' ' || last_error from public.apple_token_revocations`)).toBe(
    "1 500 server_error",
  );
  expect(await runAppleRevoke()).toMatchObject({ revoked: 0, failed: 0 });

  // Apple is back and the wait is over: revoked, and nothing of the token is kept.
  await appleEndpoints({ fail: false });
  sql(`update public.apple_token_revocations set next_attempt_at = now() where id is not null`);
  expect(await runAppleRevoke()).toMatchObject({ revoked: 1, failed: 0 });
  expect((await appleEndpoints()).revoked).toEqual([refreshToken]);
  expect(sql(`select count(*) from public.apple_token_revocations`)).toBe("0");
});
