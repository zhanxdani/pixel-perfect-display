import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  IPHONE_APP,
  PASSWORD,
  completeProfileSql,
  inTelegram,
  open,
  rpcAs,
  signIn,
  signOut,
  sql,
  setFlag,
  telegramLaunch,
} from "./support/helpers";

// The participants of a departure (docs/departures.md, «Участники выезда»):
// behind the flag participants_list the organizer opens «Участники» of a
// departure: the header with the start point, the confirmed traveller with
// «Позвонить» and «WhatsApp», the new request apart, «едет N человек»; no
// marks before the day; on the day «Пришёл»; the print version and the CSV;
// without the network the saved list with its time. A date without a
// departure has its own list. Another organizer gets nothing.

const TOUR = { id: "e5000000-0000-0000-0000-000000000006", slug: "karakol-day" };
const ORGANIZER = "trek@e2e.kg";
const OTHER_ORGANIZER = "altyn@e2e.kg";
const A = { id: "e9e00000-0000-0000-0000-0000000000a1", email: "part-a@e2e.kg" };
const B = { id: "e9e00000-0000-0000-0000-0000000000b1", email: "part-b@e2e.kg" };
const C = { id: "e9e00000-0000-0000-0000-0000000000c1", email: "part-c@e2e.kg" };

/** yyyy-MM-dd, `n` days after today in Bishkek. */
const day = (n: number) => sql(`select ((now() at time zone 'Asia/Bishkek')::date + ${n})::text`);

test.describe.configure({ mode: "serial" });

let DEP = "";
let BOOKING_A = "";
let D_OTHER = "";

test.beforeAll(async () => {
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
      ('${A.id}', '${A.email}', '${PASSWORD}', '{"name": "Айдана"}', now()),
      ('${B.id}', '${B.email}', '${PASSWORD}', '{"name": "Bob"}', now()),
      ('${C.id}', '${C.email}', '${PASSWORD}', '{"name": "Чолпон"}', now());
    update public.tours set start_point = 'Бишкек, Западный автовокзал' where id = '${TOUR.id}';
    insert into public.tour_departures (tour_id, starts_on, seats)
    values ('${TOUR.id}', '${day(2)}', 12);
  `);
  completeProfileSql(A.email, "part_aidana");
  completeProfileSql(B.email, "part_bob");
  completeProfileSql(C.email, "part_cholpon");
  DEP = sql(`select id from public.tour_departures where tour_id = '${TOUR.id}'`);
  D_OTHER = day(5);

  const a = await rpcAs(A.email, "book_departure", {
    p_departure_id: DEP,
    contact_name: "Айдана",
    contact_phone: "+996 555 201 401",
    contact_email: "aidana@e2e.kg",
    participants_count: 3,
    comment: "Возьмём детей",
  });
  expect(a.status).toBe(200);
  BOOKING_A = a.body as string;
  const b = await rpcAs(B.email, "book_departure", {
    p_departure_id: DEP,
    contact_name: "Bob",
    contact_phone: "+996 555 201 402",
    contact_email: "",
    participants_count: 1,
    comment: "",
  });
  expect(b.status).toBe(200);
  sql(`update public.bookings set language = 'en' where id = '${b.body as string}'`);
  expect(
    (
      await rpcAs(ORGANIZER, "change_booking_status", {
        booking_id: BOOKING_A,
        new_status: "accepted",
      })
    ).status,
  ).toBe(204);
  // «Другая дата»: a booking for a day without a departure.
  const c = await rpcAs(C.email, "create_booking", {
    tour_id: TOUR.id,
    contact_name: "Чолпон",
    contact_phone: "+996 555 201 403",
    contact_email: null,
    desired_date: D_OTHER,
    participants_count: 2,
    comment: null,
  });
  expect(c.status).toBe(200);
});

test.afterAll(() => {
  setFlag("participants_list", "off");
  sql(`
    delete from public.booking_emails where booking_id in
      (select id from public.bookings where tour_id = '${TOUR.id}' and tourist_id in ('${A.id}', '${B.id}', '${C.id}'));
    delete from public.telegram_notifications where booking_id in
      (select id from public.bookings where tour_id = '${TOUR.id}' and tourist_id in ('${A.id}', '${B.id}', '${C.id}'));
    delete from public.bookings where tour_id = '${TOUR.id}' and tourist_id in ('${A.id}', '${B.id}', '${C.id}');
    delete from public.tour_departures where tour_id = '${TOUR.id}';
    update public.tours set start_point = null where id = '${TOUR.id}';
    delete from auth.users where id in ('${A.id}', '${B.id}', '${C.id}');
  `);
});

test("flag off: no «Участники» on the departures, the page says it is not available", async ({
  page,
}) => {
  setFlag("participants_list", "off");
  await signIn(page, ORGANIZER);
  await open(page, `/organizer/tours/${TOUR.id}/departures`);
  await expect(page.getByTestId("organizer-departure")).toHaveCount(1);
  await expect(page.getByTestId("departure-participants")).toHaveCount(0);
  await expect(page.getByTestId("other-date-participants")).toHaveCount(0);
  await open(page, `/organizer/tours/${TOUR.id}/departures/${DEP}`);
  await expect(page.getByTestId("participants-unavailable")).toContainText(
    "Список участников пока недоступен",
  );
  await signOut(page);
});

test("the organizer sees the confirmed traveller; no marks before the day", async ({ page }) => {
  setFlag("participants_list", "all");
  await signIn(page, ORGANIZER);
  await open(page, `/organizer/tours/${TOUR.id}/departures`);
  await page.getByTestId("organizer-departure").getByTestId("departure-participants").click();
  await expect(page).toHaveURL(new RegExp(`/organizer/tours/${TOUR.id}/departures/${DEP}$`));

  await expect(page.getByRole("heading", { name: "Участники выезда", level: 1 })).toBeVisible();
  await expect(page.getByTestId("participants-page")).toContainText("Каракол за один день");
  await expect(page.getByTestId("participants-page")).toContainText(
    "Точка сбора: Бишкек, Западный автовокзал",
  );
  await expect(page.getByTestId("participants-taken")).toHaveText("Занято мест: 4 из 12");
  await expect(page.getByTestId("participants-going")).toHaveText("Едут 3 человека");

  const accepted = page.getByTestId("participants-accepted").getByTestId("participant");
  await expect(accepted).toHaveCount(1);
  await expect(accepted).toContainText("Айдана");
  await expect(accepted).toContainText("3 чел.");
  await expect(accepted).toContainText("+996 555 201 401");
  await expect(accepted).toContainText("aidana@e2e.kg");
  await expect(accepted).toContainText("Возьмём детей");
  await expect(accepted.getByTestId("participant-call")).toHaveAttribute(
    "href",
    "tel:+996555201401",
  );
  await expect(accepted.getByTestId("participant-whatsapp")).toHaveAttribute(
    "href",
    /^https:\/\/wa\.me\/996555201401\?text=/,
  );
  // Before the day: no marks, a hint instead.
  await expect(accepted.getByTestId("mark-present")).toHaveCount(0);
  await expect(page.getByText("Отметить, кто пришёл, можно в день выезда.")).toBeVisible();

  const fresh = page.getByTestId("participants-new").getByTestId("participant");
  await expect(fresh).toHaveCount(1);
  await expect(fresh).toContainText("Bob");
  await expect(fresh).toContainText("Язык: английский");
  // The traveller's own language in WhatsApp.
  await expect(fresh.getByTestId("participant-whatsapp")).toHaveAttribute("href", /text=Hello/);
  await signOut(page);
});

test("on the day the organizer marks «Пришёл»; print and CSV", async ({ page }) => {
  setFlag("participants_list", "all");
  // The departure is today, as if the days had passed.
  sql(`
    update public.tour_departures set starts_on = '${day(0)}' where id = '${DEP}';
    update public.bookings set desired_date = '${day(0)}' where departure_id = '${DEP}';
  `);
  await signIn(page, ORGANIZER);
  await open(page, `/organizer/tours/${TOUR.id}/departures/${DEP}`);
  const accepted = page.getByTestId("participants-accepted").getByTestId("participant");
  await accepted.getByTestId("mark-present").click();
  await expect(page.getByText("Отмечено")).toBeVisible();
  await expect(accepted).toHaveAttribute("data-attendance", "present");
  await expect(accepted.getByTestId("mark-present")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("пришли: 3")).toBeVisible();
  expect(
    sql(`select status || ' ' || (marked_by = (select user_id from public.organizer_profiles
         where id = 'e4000000-0000-0000-0000-000000000002'))
         from public.booking_attendance where booking_id = '${BOOKING_A}'`),
  ).toBe("present true");
  // The new request has no marks.
  await expect(page.getByTestId("participants-new").getByTestId("mark-present")).toHaveCount(0);

  // Print: only the table, with the mark.
  const sheet = page.getByTestId("participants-print-sheet");
  await expect(sheet).toBeHidden();
  await page.emulateMedia({ media: "print" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator("tbody tr")).toHaveCount(2);
  await expect(sheet.locator("tbody tr").first()).toContainText("Айдана");
  await expect(sheet.locator("tbody tr").first()).toContainText("Пришёл");
  await expect(page.getByTestId("participants-page")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await expect(page.getByTestId("participants-page")).toBeVisible();

  // CSV.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("participants-csv").click(),
  ]);
  expect(download.suggestedFilename()).toBe(`uchastniki-${TOUR.slug}-${day(0)}.csv`);
  const csv = readFileSync((await download.path())!, "utf8");
  expect(csv.startsWith("﻿№;Статус;Имя;Человек;Телефон")).toBe(true);
  // A phone starts with «+»: the apostrophe keeps Excel from reading it as a formula.
  expect(csv).toContain(
    "1;Подтверждена;Айдана;3;'+996 555 201 401;aidana@e2e.kg;ru;;Возьмём детей;Пришёл",
  );
  expect(csv).toContain("2;Новая заявка;Bob;1;'+996 555 201 402");
  await signOut(page);
});

test("inside the apps: the list and the marks, no print or CSV that do nothing there", async ({
  browser,
}) => {
  setFlag("participants_list", "all");
  // A web view has no print, and opens no file made on the page.
  const app = await browser.newContext(IPHONE_APP);
  const page = await app.newPage();
  await signIn(page, ORGANIZER);
  await open(page, `/organizer/tours/${TOUR.id}/departures/${DEP}`);
  await expect(page.getByTestId("participants-going")).toHaveText("Едут 3 человека");
  await expect(page.getByTestId("mark-present").first()).toBeVisible();
  await expect(page.getByTestId("participants-print")).toHaveCount(0);
  await expect(page.getByTestId("participants-csv")).toHaveCount(0);
  await app.close();
});

test("in Telegram on a phone: no print or CSV either", async ({ page }) => {
  setFlag("participants_list", "all");
  await inTelegram(page);
  await signIn(page, ORGANIZER);
  await open(page, telegramLaunch(`/organizer/tours/${TOUR.id}/departures/${DEP}`));
  await expect(page.getByTestId("participants-going")).toHaveText("Едут 3 человека");
  await expect(page.getByTestId("participants-print")).toHaveCount(0);
  await expect(page.getByTestId("participants-csv")).toHaveCount(0);
  await signOut(page);
});

test("without the network the saved list is shown with its time", async ({ page }) => {
  setFlag("participants_list", "all");
  await signIn(page, ORGANIZER);
  // The departure is today now: it is among «Прошедшие», with its list.
  const today = page.getByTestId("past-departure").getByTestId("departure-participants");
  await open(page, `/organizer/tours/${TOUR.id}/departures`);
  await today.click();
  await expect(page.getByTestId("participants-going")).toHaveText("Едут 3 человека");
  await expect(page.getByTestId("participants-offline")).toHaveCount(0);

  // Back to the departures, the network goes, the list opens again.
  await page.getByRole("link", { name: "Выезды" }).first().click();
  await expect(page.getByRole("heading", { name: "Выезды", level: 1 })).toBeVisible();
  await page.context().setOffline(true);
  await today.click();
  await expect(page.getByTestId("participants-offline")).toContainText(
    "Нет сети — показан список, сохранённый",
  );
  await expect(page.getByTestId("participants-accepted")).toContainText("Айдана");
  // Marks need the network: not offered on the saved copy.
  await expect(page.getByTestId("mark-present")).toHaveCount(0);
  await page.context().setOffline(false);
  await signOut(page);
});

test("a date without a departure has its own list", async ({ page }) => {
  setFlag("participants_list", "all");
  await signIn(page, ORGANIZER);
  await open(page, `/organizer/tours/${TOUR.id}/departures`);
  const form = page.getByTestId("other-date-participants");
  await form.getByTestId("other-date").fill(D_OTHER);
  await form.getByRole("button", { name: "Открыть список" }).click();
  await expect(page).toHaveURL(new RegExp(`/organizer/tours/${TOUR.id}/departures/${D_OTHER}$`));
  await expect(page.getByRole("heading", { name: "Участники на дату", level: 1 })).toBeVisible();
  await expect(page.getByTestId("participants-taken")).toHaveCount(0);
  await expect(page.getByTestId("participants-new")).toContainText("Чолпон");
  await expect(page.getByTestId("participants-going")).toHaveText("Едут 0 человек");
  await signOut(page);
});

test("another organizer and a traveller get nothing", async ({ page }) => {
  setFlag("participants_list", "all");
  const other = await rpcAs(OTHER_ORGANIZER, "organizer_departure_participants", {
    p_departure_id: DEP,
  });
  expect(other.status).toBe(404);
  expect(JSON.stringify(other.body)).toContain("departure_not_found");
  const traveller = await rpcAs(A.email, "organizer_mark_attendance", {
    p_booking_id: BOOKING_A,
    p_status: "no_show",
  });
  expect(traveller.status).toBe(404);
  expect(
    sql(`select status from public.booking_attendance where booking_id = '${BOOKING_A}'`),
  ).toBe("present");

  await signIn(page, OTHER_ORGANIZER);
  await open(page, `/organizer/tours/${TOUR.id}/departures/${DEP}`);
  await expect(page.getByTestId("participants-unavailable")).toContainText("Выезд не найден");
  await signOut(page);
});
