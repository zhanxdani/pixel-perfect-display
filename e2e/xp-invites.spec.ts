import { expect, test } from "@playwright/test";
import {
  PASSWORD,
  confirmEmail,
  newTraveller,
  open,
  signIn,
  sql,
  uniqueEmail,
} from "./support/helpers";

// Invitations (docs/xp.md, «Приглашения»): «Друзья» gives the link
// /u/<ник>?ref=1 with its QR; a guest who opens it and signs up gets
// profiles.invited_by — once, through set_invited_by() — and the inviter gets
// +100 «friend_trip» when the friend's first tour is completed.

test.describe.configure({ mode: "serial" });

const INVITER = { email: "xp-inviter@e2e.kg", username: "xp_inviter" };
const userId = (email: string) => sql(`select id from auth.users where email = '${email}'`);
let battleBefore = "off";

test.beforeAll(() => {
  if (!sql(`select 1 from auth.users where email = '${INVITER.email}'`)) {
    newTraveller(INVITER.email, INVITER.username, "Айбек");
  }
  battleBefore = sql(`select audience from public.site_flags where key = 'battle'`);
  sql(`update public.site_flags set audience = 'all' where key = 'battle'`);
});

test.afterAll(() => {
  sql(`update public.site_flags set audience = '${battleBefore}' where key = 'battle'`);
});

test("«Друзья»: the invitation link has ?ref=1 and says what it gives", async ({ page }) => {
  await signIn(page, INVITER.email);
  await open(page, "/account/friends");
  await expect(page.getByText(`/u/${INVITER.username}?ref=1`)).toBeVisible();
  await expect(page.getByTestId("invite-xp")).toBeVisible();
});

test("the link survives the sign-up: invited_by is written once", async ({ page }) => {
  const email = uniqueEmail("xp-invited");

  await test.step("a guest opens the invitation", async () => {
    await open(page, `/u/${INVITER.username}?ref=1`);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("tourricon:invite")))
      .toContain(`"nick":"${INVITER.username}"`);
  });

  await test.step("signs up and confirms the email", async () => {
    await open(page, "/register");
    await page.getByLabel("Имя").fill("Нурлан");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
    await page.getByRole("checkbox").click();
    await page.getByRole("button", { name: "Зарегистрироваться" }).click();
    await expect(page.getByText(email)).toBeVisible();
    await confirmEmail(page, email);
  });

  await test.step("the first signed-in page sends the invitation", async () => {
    const inviter = userId(INVITER.email);
    await expect
      .poll(() =>
        sql(`select coalesce(invited_by::text, '') from public.profiles
             where id = (select id from auth.users where email = '${email}')`),
      )
      .toBe(inviter);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("tourricon:invite")))
      .toBeNull();
  });

  await test.step("the friend's first tour: +100 to the inviter, once", async () => {
    const friend = userId(email);
    const inviter = userId(INVITER.email);
    const ledger = () =>
      sql(`select count(*) || ':' || coalesce(sum(amount), 0) from public.xp_ledger
           where user_id = '${inviter}' and rule_code = 'friend_trip' and source_ref = '${friend}'
             and reversed_by is null and reverses_id is null`);
    expect(ledger()).toBe("0:0");
    sql(`select public.xp_award('${friend}', 100, 'booking', 'e2e-invite-1', 'tour_completed')`);
    expect(ledger()).toBe("1:100");
    sql(`select public.xp_award('${friend}', 100, 'booking', 'e2e-invite-2', 'tour_completed')`);
    expect(ledger()).toBe("1:100");
  });
});
