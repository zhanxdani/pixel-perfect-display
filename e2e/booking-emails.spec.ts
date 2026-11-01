import { expect, test } from "@playwright/test";
import { mock } from "./support/esim";
import { SUPABASE_URL, rpcAs, sql } from "./support/helpers";

// Booking emails (docs/booking-emails.md): the outbox filled by the trigger on
// bookings and sent by the function booking-emails through the Resend stand-in
// (support/transitpay-mock.mjs). Who gets what, in which language, and that a
// second run sends nothing twice.

const TOURIST = "aigul@e2e.kg";
const ORGANIZER = "altyn@e2e.kg";

/** One run of the mailer, as an outside scheduler calls it. */
async function runMailer() {
  const secret = sql("select cron_secret from public.booking_email_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/booking-emails`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { sent: number; failed: number };
}

const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};

test.beforeEach(async () => {
  await mock("/__mock/reset", {});
  sql(`delete from public.booking_emails where id is not null;
    delete from public.bookings where tourist_id = (select id from auth.users where email = '${TOURIST}');
    update public.booking_email_settings set last_run_at = null where id`);
});

test("a new booking writes to the organizer; accepting it writes to the tourist with the contacts", async () => {
  const tourId =
    sql(`select t.id from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
    join auth.users u on u.id = o.user_id where u.email = '${ORGANIZER}' and t.status = 'published'
    and t.deleted_at is null order by t.created_at limit 1`);
  const created = await rpcAs(TOURIST, "create_booking", {
    tour_id: tourId,
    contact_name: "Айгуль",
    contact_phone: "+996 700 123 456",
    contact_email: "",
    desired_date: inDays(10),
    participants_count: 2,
    comment: "Будем вдвоём",
  });
  expect(created.status).toBe(200);
  const bookingId = created.body as string;

  expect(await runMailer()).toMatchObject({ sent: 1, failed: 0 });
  let s = await mock("/__mock/state");
  expect(s.emails).toHaveLength(1);
  expect(s.emails[0]!.to).toBe(ORGANIZER);
  expect(s.emails[0]!.subject).toContain("Новая заявка");
  expect(s.emails[0]!.text).toContain("Будем вдвоём");
  expect(s.emails[0]!.text).toContain("/organizer/bookings");
  expect(s.emails[0]!.idempotencyKey).toBe(`booking_new:${bookingId}`);

  // Nothing twice.
  expect(await runMailer()).toMatchObject({ sent: 0, failed: 0 });
  expect((await mock("/__mock/state")).emails).toHaveLength(1);

  const accepted = await rpcAs(ORGANIZER, "change_booking_status", {
    booking_id: bookingId,
    new_status: "accepted",
  });
  expect(accepted.status).toBeLessThan(300);
  expect(await runMailer()).toMatchObject({ sent: 1, failed: 0 });
  s = await mock("/__mock/state");
  const toTourist = s.emails.find((e) => e.to === TOURIST);
  expect(toTourist?.subject).toContain("Заявка подтверждена");
  expect(toTourist?.text).toContain("/account/bookings");
  const phone = sql(`select coalesce(phone, '') from public.organizer_profiles o
    join auth.users u on u.id = o.user_id where u.email = '${ORGANIZER}'`);
  if (phone) expect(toTourist?.text).toContain(phone);
});

test("the site starts the mailer: a signed-in visitor once in 10 s, a guest never", async () => {
  const visitor = await rpcAs(TOURIST, "booking_emails_ping", {});
  expect(visitor.status).toBe(200);
  expect(visitor.body).toBe(true);
  const again = await rpcAs(TOURIST, "booking_emails_ping", {});
  expect(again.body).toBe(false);
  const guest = await fetch(`${SUPABASE_URL}/functions/v1/booking-emails`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  expect(guest.status).toBe(401);
});
