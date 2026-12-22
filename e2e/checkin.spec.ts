import { expect, test, type Page } from "@playwright/test";
import { PASSWORD, completeProfileSql, open, rpcAs, signIn, signOut, sql } from "./support/helpers";

// The page behind the QR code of a traveller's ticket (docs/departures.md,
// «Отметка по билету»): the organizer of the tour marks «Пришёл» on the day,
// takes the mark back, marks «Не пришёл». Before the day there is a hint; a
// request without an answer and a cancelled one say so. The traveller, another
// organizer and an address without a booking get one and the same answer. It
// does not depend on the flag participants_list.

const TOUR = "e5000000-0000-0000-0000-000000000006";
const ORGANIZER = "trek@e2e.kg";
const OTHER_ORGANIZER = "altyn@e2e.kg";
const A = { id: "e9e10000-0000-0000-0000-0000000000a1", email: "checkin-a@e2e.kg" };
const NOBODY = "e9e10000-0000-0000-0000-00000000dead";

/** yyyy-MM-dd, `n` days after today in Bishkek. */
const day = (n: number) => sql(`select ((now() at time zone 'Asia/Bishkek')::date + ${n})::text`);
const mark = () =>
  sql(`select coalesce(max(status), '') from public.booking_attendance
       where booking_id = '${BOOKING}'`);

// The guide holds a phone.
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
test.describe.configure({ mode: "serial" });

let BOOKING = "";

test.beforeAll(async () => {
  sql(`insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
       values ('${A.id}', '${A.email}', '${PASSWORD}', '{"name": "Айдана"}', now())`);
  completeProfileSql(A.email, "checkin_aidana");
  const booked = await rpcAs(A.email, "create_booking", {
    tour_id: TOUR,
    contact_name: "Айдана",
    contact_phone: "+996 555 201 411",
    contact_email: null,
    desired_date: day(6),
    participants_count: 3,
    comment: "Возьмём детей",
  });
  expect(booked.status).toBe(200);
  BOOKING = booked.body as string;
});

test.afterAll(() => {
  sql(`
    delete from public.booking_emails where booking_id = '${BOOKING}';
    delete from public.telegram_notifications where booking_id = '${BOOKING}';
    delete from public.bookings where id = '${BOOKING}';
    delete from auth.users where id = '${A.id}';
  `);
});

const notice = (page: Page) => page.getByTestId("checkin-notice");

test("a guest signs in first; the traveller gets nothing about the booking", async ({ page }) => {
  await open(page, `/checkin/${BOOKING}`);
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email").fill(A.email);
  await page.getByLabel("Пароль", { exact: true }).fill(PASSWORD);
  await page.locator("form button[type=submit]").click();
  await expect(page).toHaveURL(new RegExp(`/checkin/${BOOKING}$`));
  await expect(notice(page)).toContainText("Это билет не вашего тура");
  await expect(page.getByTestId("checkin")).not.toContainText("Айдана");
  await expect(page.getByTestId("checkin")).not.toContainText("201 411");
  await signOut(page);
});

test("another organizer and an address without a booking get the same answer", async ({ page }) => {
  await signIn(page, OTHER_ORGANIZER);
  await open(page, `/checkin/${BOOKING}`);
  const foreign = await notice(page).innerText();
  expect(foreign).toContain("Это билет не вашего тура");
  for (const id of [NOBODY, "not-a-booking"]) {
    await open(page, `/checkin/${id}`);
    await expect(notice(page)).toBeVisible();
    expect(await notice(page).innerText()).toBe(foreign);
  }
  await signOut(page);
});

test("the organizer: a request without an answer, then before the day", async ({ page }) => {
  await signIn(page, ORGANIZER);
  await open(page, `/checkin/${BOOKING}`);
  await expect(notice(page)).toContainText("Заявка ещё не подтверждена");
  await expect(page.getByRole("link", { name: "Открыть заявки" })).toBeVisible();

  const accepted = await rpcAs(ORGANIZER, "change_booking_status", {
    booking_id: BOOKING,
    new_status: "accepted",
  });
  expect(accepted.status).toBe(204);
  await open(page, `/checkin/${BOOKING}`);
  await expect(page.getByTestId("checkin-name")).toHaveText("Айдана");
  const card = page.getByTestId("checkin");
  await expect(card).toContainText("Каракол за один день");
  await expect(card).toContainText("3 чел.");
  await expect(card).toContainText("Возьмём детей");
  await expect(card.getByRole("link", { name: "+996 555 201 411" })).toHaveAttribute(
    "href",
    "tel:+996555201411",
  );
  await expect(card).toContainText("Отметить, кто пришёл, можно в день выезда.");
  await expect(page.getByRole("button", { name: "Пришёл", exact: true })).toHaveCount(0);
  // The list of the day is behind its own flag.
  await expect(page.getByRole("link", { name: "Все участники" })).toHaveCount(0);
  await signOut(page);
});

test("on the day: «Пришёл», the mark taken back, «Не пришёл»", async ({ page }) => {
  // As if the days had passed.
  sql(`update public.bookings set desired_date = '${day(0)}' where id = '${BOOKING}'`);
  await signIn(page, ORGANIZER);
  await open(page, `/checkin/${BOOKING}`);
  await page.getByRole("button", { name: "Пришёл", exact: true }).click();
  await expect(page.getByTestId("checkin-mark")).toHaveText(/^Пришёл · \d+ .+ \d{2}:\d{2}$/);
  expect(mark()).toBe("present");
  // The same ticket shown again says that it is marked.
  await page.reload();
  await expect(page.getByTestId("checkin-mark")).toContainText("Пришёл · ");
  await expect(page.getByRole("button", { name: "Пришёл", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Снять отметку" }).click();
  await expect(page.getByTestId("checkin-mark")).toHaveCount(0);
  expect(mark()).toBe("");
  await page.getByRole("button", { name: "Не пришёл" }).click();
  await expect(page.getByTestId("checkin-mark")).toContainText("Не пришёл · ");
  expect(mark()).toBe("no_show");
  await signOut(page);
});

test("a cancelled booking says so", async ({ page }) => {
  sql(`update public.bookings set status = 'cancelled' where id = '${BOOKING}'`);
  await signIn(page, ORGANIZER);
  await open(page, `/checkin/${BOOKING}`);
  await expect(notice(page)).toContainText("Заявка отменена");
  await expect(page.getByTestId("checkin")).not.toContainText("Айдана");
  await signOut(page);
});
