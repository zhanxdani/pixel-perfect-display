import { expect, test, type Page } from "@playwright/test";
import { mock } from "./support/esim";
import {
  PASSWORD,
  SUPABASE_URL,
  completeProfileSql,
  open,
  rpcAs,
  signIn,
  signOut,
  sql,
} from "./support/helpers";

// Departures and seats (docs/departures.md): the organizer adds dates (one and
// a weekly series), a traveller books a departure and its seats go, a full
// one has a waitlist; when a seat frees the waiting traveller gets the bell
// and Telegram, whose button opens the form with that departure; «Другая
// дата» off; the organizer cancels a departure with its bookings.

const TOUR = { id: "e5000000-0000-0000-0000-000000000004", slug: "issyk-kul-horse" };
const ORGANIZER = "trek@e2e.kg";
const A = { id: "e9d00000-0000-0000-0000-0000000000a1", email: "dep-a@e2e.kg" };
const B = { id: "e9d00000-0000-0000-0000-0000000000b1", email: "dep-b@e2e.kg", chat: 500_201 };

/** yyyy-MM-dd, `n` days after today in Bishkek. */
const day = (n: number) => sql(`select ((now() at time zone 'Asia/Bishkek')::date + ${n})::text`);

type Call = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};
const toB = async () =>
  ((await mock("/__mock/state")) as unknown as { telegram: Call[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === B.chat,
  );

async function runNotify() {
  const secret = sql("select cron_secret from public.telegram_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/telegram-notify`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
}

const departureId = (date: string) =>
  sql(`select id from public.tour_departures where tour_id = '${TOUR.id}'
       and starts_on = '${date}' and status <> 'cancelled'`);

async function openDepartures(page: Page) {
  await open(page, `/organizer/tours/${TOUR.id}/departures`);
  await expect(page.getByRole("heading", { name: "Выезды", level: 1 })).toBeVisible();
}

test.describe.configure({ mode: "serial" });

let D10 = "";
let D14 = "";

test.beforeAll(async () => {
  await mock("/__mock/reset", {});
  D10 = day(10);
  D14 = day(14);
  sql(`
    insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at) values
      ('${A.id}', '${A.email}', '${PASSWORD}', '{"name": "Айдана"}', now()),
      ('${B.id}', '${B.email}', '${PASSWORD}', '{"name": "Бакыт"}', now());
    insert into public.telegram_accounts (user_id, telegram_id, chat_id, bot_can_message)
    values ('${B.id}', ${B.chat}, ${B.chat}, true);
  `);
  completeProfileSql(A.email, "dep_aidana");
  completeProfileSql(B.email, "dep_bakyt");
});

test.afterAll(() => {
  sql(`
    delete from public.telegram_notifications where user_id in ('${A.id}', '${B.id}');
    delete from public.social_notifications where recipient_id in ('${A.id}', '${B.id}');
    delete from public.booking_emails where booking_id in
      (select id from public.bookings where tour_id = '${TOUR.id}' and tourist_id in ('${A.id}', '${B.id}'));
    delete from public.bookings where tour_id = '${TOUR.id}' and tourist_id in ('${A.id}', '${B.id}');
    delete from public.tour_departures where tour_id = '${TOUR.id}';
    update public.tours set allow_custom_date = true where id = '${TOUR.id}';
    delete from public.telegram_accounts where user_id = '${B.id}';
    delete from auth.users where id in ('${A.id}', '${B.id}');
  `);
});

test("the organizer adds a date and a weekly series from «Мои туры»", async ({ page }) => {
  await signIn(page, ORGANIZER);
  await open(page, "/organizer/tours");
  await page
    .locator("article")
    .filter({ hasText: "Конный тур у Иссык-Куля" })
    .getByTestId("tour-departures")
    .click();
  await expect(page).toHaveURL(new RegExp(`/organizer/tours/${TOUR.id}/departures$`));

  // One date with three seats.
  await page.getByTestId("departure-date").fill(D10);
  await page.getByTestId("departure-seats").fill("3");
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(page.getByText("Добавлено выездов: 1")).toBeVisible();
  await expect(page.getByTestId("organizer-departure")).toHaveCount(1);
  await expect(page.getByTestId("departure-taken")).toHaveText("занято 0 из 3");
  // The seats field starts at the tour's group size.
  expect(sql(`select max_participants from public.tours where id = '${TOUR.id}'`)).toBe("6");

  // Every Saturday for two weeks: two dates, six seats each.
  await page.getByRole("tab", { name: "Каждую неделю" }).click();
  await page.getByTestId("series-from").fill(D14);
  await page.getByTestId("series-to").fill(day(27));
  await expect(page.getByTestId("series-preview")).toContainText("Будет выездов: 2");
  await page.getByTestId("departure-seats").fill("6");
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(page.getByText("Добавлено выездов: 2")).toBeVisible();
  await expect(page.getByTestId("organizer-departure")).toHaveCount(3);
  await signOut(page);
});

test("a traveller books the departure: three seats, and none are left", async ({ page }) => {
  await signIn(page, A.email);
  await open(page, `/tours/${TOUR.slug}`);
  const first = page.getByTestId("departure").first();
  await expect(first).toHaveAttribute("data-status", "open");
  await expect(first).toContainText("осталось 3 места");
  await first.getByRole("button").click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("departure-picker")).toBeVisible();
  await expect(dialog.getByRole("radio").first()).toBeChecked();
  await expect(dialog.getByText("Свободно мест: 3")).toBeVisible();
  await dialog.getByRole("button", { name: "Больше" }).click();
  await dialog.getByRole("button", { name: "Больше" }).click();
  await expect(dialog.getByRole("button", { name: "Больше" })).toBeDisabled();
  await dialog.getByLabel("Имя").fill("Айдана");
  await dialog.getByLabel("Телефон").fill("+996 555 201 301");
  await dialog.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(dialog.getByRole("heading", { name: "Заявка отправлена" })).toBeVisible();

  expect(
    sql(`select participants_count || ' ' || desired_date || ' ' || (departure_id = '${departureId(D10)}')
         from public.bookings where tourist_id = '${A.id}' and tour_id = '${TOUR.id}'`),
  ).toBe(`3 ${D10} true`);
  await signOut(page);
});

test("a full departure: «Мест нет» and the waitlist; «Другая дата» is still offered", async ({
  page,
}) => {
  await signIn(page, B.email);
  await open(page, `/tours/${TOUR.slug}`);
  const first = page.getByTestId("departure").first();
  await expect(first).toHaveAttribute("data-status", "full");
  await expect(first).toContainText("Мест нет");
  await first.getByTestId("departure-wait").click();
  await expect(first.getByTestId("departure-wait")).toHaveText("Ждём место — отменить");
  expect(
    sql(`select count(*) from public.departure_waitlist where user_id = '${B.id}'
         and departure_id = '${departureId(D10)}'`),
  ).toBe("1");

  // The form: the full date cannot be picked, another one can.
  await page.getByRole("button", { name: "Оставить заявку" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio").first()).toBeDisabled();
  await expect(dialog.getByText("Другая дата")).toBeVisible();
  // …and its calendar does not offer the day of the departure: that day is the
  // departure, full (HA-0015; the database books it on the departure too).
  await dialog.getByText("Другая дата").click();
  await dialog.getByRole("button", { name: "Желаемая дата" }).click();
  const cell = page.locator(`[data-day="${D10}"]`);
  await expect(async () => {
    if ((await cell.count()) === 0) await page.getByRole("button", { name: /next/i }).click();
    await expect(cell).toHaveCount(1, { timeout: 1000 });
  }).toPass({ timeout: 10000 });
  await expect(cell).toHaveAttribute("data-disabled", "true");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await signOut(page);
});

test("the departures in English and Kyrgyz", async ({ browser }) => {
  // HA-0010: the block was checked in Russian only.
  for (const [path, title, full] of [
    [`/en/tours/${TOUR.slug}`, "Upcoming departures", "Fully booked"],
    [`/ky/tours/${TOUR.slug}`, "Жакынкы чыгуулар", "Орун жок"],
  ] as const) {
    const guest = await browser.newPage();
    await open(guest, path);
    await expect(guest.getByText(title)).toBeVisible();
    await expect(guest.getByTestId("departure").first()).toHaveAttribute("data-status", "full");
    await expect(guest.getByTestId("departure").first()).toContainText(full);
    await expect(guest.getByTestId("departure").nth(1)).toHaveAttribute("data-status", "open");
    await guest.close();
  }
});

test("a seat frees: the bell and Telegram; the button opens the form with that departure", async ({
  page,
}) => {
  const booking = sql(
    `select id from public.bookings where tourist_id = '${A.id}' and tour_id = '${TOUR.id}'`,
  );
  const r = await rpcAs(ORGANIZER, "change_booking_status", {
    booking_id: booking,
    new_status: "rejected",
    reason: "Группа собрана",
  });
  expect(r.status).toBeLessThan(300);

  expect(
    sql(`select count(*) from public.social_notifications where recipient_id = '${B.id}'
         and kind = 'seat_free'`),
  ).toBe("1");
  await runNotify();
  const message = (await toB()).find((c) => c.text?.includes("Освободилось место"));
  expect(message?.text).toContain("Конный тур у Иссык-Куля");
  expect(message?.text).toContain("Свободно мест: 3");
  const button = (message?.reply_markup?.inline_keyboard ?? [])
    .flat()
    .find((b) => b.text === "Записаться");
  const link = button?.web_app?.url ?? button?.url ?? "";
  expect(link).toContain(`/tours/${TOUR.slug}?departure=${departureId(D10)}`);

  // The bell says it too.
  await signIn(page, B.email);
  await open(page, "/account/notifications");
  await expect(page.getByTestId("notification").first()).toContainText(
    "Освободилось место: «Конный тур у Иссык-Куля»",
  );

  // The link: the form opens with the departure chosen.
  await open(page, new URL(link).pathname + new URL(link).search);
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio").first()).toBeChecked();
  await dialog.getByLabel("Имя").fill("Бакыт");
  await dialog.getByLabel("Телефон").fill("+996 555 201 302");
  await dialog.getByRole("button", { name: "Отправить заявку" }).click();
  await expect(dialog.getByRole("heading", { name: "Заявка отправлена" })).toBeVisible();
  expect(sql(`select count(*) from public.departure_waitlist where user_id = '${B.id}'`)).toBe("0");
  await signOut(page);
});

test("«Другая дата» off: only the departures, no trip on one's own date", async ({ page }) => {
  await signIn(page, ORGANIZER);
  await openDepartures(page);
  const toggle = page.getByTestId("allow-custom-date");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(sql(`select allow_custom_date from public.tours where id = '${TOUR.id}'`)).toBe("f");
  await signOut(page);

  await signIn(page, A.email);
  await open(page, `/tours/${TOUR.slug}`);
  await expect(page.getByTestId("go-with-friends")).toHaveCount(0);
  await page.getByRole("button", { name: "Оставить заявку" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("departure-picker")).toBeVisible();
  await expect(dialog.getByText("Другая дата")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await signOut(page);
});

test("the organizer cancels a departure: its booking is turned down with the reason", async ({
  page,
}) => {
  await signIn(page, ORGANIZER);
  await openDepartures(page);
  const row = page.locator(`[data-testid="organizer-departure"][data-date="${D10}"]`);
  await expect(row.getByTestId("departure-taken")).toHaveText("занято 1 из 3");
  await row.getByTestId("cancel-departure").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Отменить выезд и заявки на него")).toBeVisible();
  await dialog.getByRole("radio", { name: "Плохая погода" }).click();
  await dialog.getByRole("button", { name: "Подтвердить" }).click();
  await expect(page.getByText("Выезд отменён. Заявок отменено: 1")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(
    sql(`select status || ': ' || cancel_reason from public.bookings
         where tourist_id = '${B.id}' and tour_id = '${TOUR.id}'`),
  ).toBe("rejected: Плохая погода");

  // A date without bookings simply goes.
  // (the series' first Saturday).
  const empty = page.getByTestId("organizer-departure").first();
  await empty.getByTestId("cancel-departure").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Отменить выезд" }).click();
  await expect(page.getByText("Дата удалена")).toBeVisible();
  await expect(page.getByTestId("organizer-departure")).toHaveCount(1);
  await signOut(page);
});
