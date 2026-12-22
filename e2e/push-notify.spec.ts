import { expect, test } from "@playwright/test";
import {
  mockPushBrowser,
  pushReceived,
  PUSH_URL,
  rpcAs,
  runPush,
  setPushAnswer,
  sql,
  SUPABASE_URL,
  type MockPushBrowser,
} from "./support/helpers";

/*
 * push-notify (docs/push.md): the outbox to the browsers through the push
 * service stand-in (support/push-service-mock.mjs) — the request is encrypted
 * (aes128gcm) and signed (VAPID), the payload carries the text and the page
 * only; the push service's 410 removes the subscription, a failure is counted.
 * The apps' phones (APNs, Firebase): the stand has neither key, so they are
 * passed by quietly and the run says «not configured»; the requests to Apple
 * and Google are tested in support/apns.test.mjs and support/fcm.test.mjs.
 */

const stamp = Date.now();
const email = `push-${stamp}@e2e.kg`;
const uid = `e7${String(stamp).slice(-6)}-0000-4000-8000-000000000001`;

/** A subscription as save_push_subscription keeps it, straight into the table (the stand-in is not a push service on the list). */
function subscribe(browser: MockPushBrowser, lang = "ru") {
  sql(`insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, lang)
       values ('${uid}', '${browser.endpoint}', '${browser.p256dh}', '${browser.auth}', '${lang}')`);
}
const subscriptions = (browser: MockPushBrowser) =>
  sql(`select failures::text || '|' || (last_ok_at is not null)::text from public.push_subscriptions
       where endpoint = '${browser.endpoint}'`);
function queue(kind: string, data: Record<string, unknown>) {
  return sql(`insert into public.push_notifications (user_id, kind, dedupe_key, data)
       values ('${uid}', '${kind}', 'e2e:${kind}:' || gen_random_uuid(), '${JSON.stringify(data)}'::jsonb)
       returning id`);
}
const status = (id: string) =>
  sql(
    `select status || '|' || coalesce(last_error, '') from public.push_notifications where id = '${id}'`,
  );

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  sql(`update public.site_flags set audience = 'all' where key = 'web_push'`);
  sql(`insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
       values ('${uid}', '${email}', 'password123', '{"name": "Пуш"}', now())`);
  // Whatever an earlier spec left in the outbox is not this spec's.
  sql(
    `update public.push_notifications set status = 'failed' where status in ('pending', 'sending')`,
  );
});

test.afterAll(() => {
  sql(`update public.site_flags set audience = 'off', percent = null where key = 'web_push'`);
  sql(`delete from auth.users where id = '${uid}'`);
});

test("1) «Проверить»: an encrypted, signed request; the text in the browser's language, the page only", async () => {
  const browser = await mockPushBrowser();
  subscribe(browser, "en");

  const queued = await rpcAs(email, "send_test_push", {});
  expect(queued).toEqual({ status: 200, body: true });

  const report = await runPush();
  expect(report).toMatchObject({ sent: 1, failed: 0, browsers: 1, removed: 0 });

  const [got, ...more] = await pushReceived(browser);
  expect(more).toHaveLength(0);
  expect(got!.error).toBeNull();
  expect(got!.encoding).toBe("aes128gcm");
  expect(got!.ttl).toBe("600");
  // A constant length: the size of the text is not seen from outside.
  expect(got!.length).toBe(4096);
  expect(got!.vapid.valid).toBe(true);
  expect(got!.vapid.claims).toMatchObject({
    aud: new URL(PUSH_URL).origin,
    sub: "mailto:support@tourricon.com",
  });
  expect(got!.payload).toEqual({
    title: "Notifications are on",
    body: "This is how Tourricon notifications look on this device.",
    path: "/en/account/settings",
    tag: expect.stringMatching(/^test:/),
  });

  expect(
    sql(`select status from public.push_notifications where user_id = '${uid}' and kind = 'test'`),
  ).toBe("sent");
  expect(subscriptions(browser)).toBe("0|true");
});

test("2) a booking accepted by the organizer reaches every browser of the traveller", async () => {
  const ru = await mockPushBrowser();
  subscribe(ru, "ru");
  const tour =
    sql(`select t.id from public.tours t join public.organizer_profiles o on o.id = t.organizer_id
    where o.user_id = 'e0000000-0000-0000-0000-000000000002' and t.status = 'published'
    order by t.created_at limit 1`);
  const booking =
    sql(`insert into public.bookings (tour_id, tourist_id, contact_name, contact_phone, desired_date, status)
    values ('${tour}', '${uid}', 'Пуш', '+996555000777', '2027-03-08', 'new') returning id`);

  const accepted = await rpcAs("altyn@e2e.kg", "change_booking_status", {
    booking_id: booking,
    new_status: "accepted",
  });
  expect([200, 204]).toContain(accepted.status);

  const report = await runPush();
  expect(report).toMatchObject({ sent: 1, browsers: 2 });
  const [got] = await pushReceived(ru);
  expect(got!.urgency).toBe("high");
  expect(got!.payload).toMatchObject({
    title: "Заявка подтверждена",
    body: expect.stringMatching(/подтвердил вашу заявку на «.+», 8 марта\.$/),
    path: "/account/bookings",
  });
  sql(`delete from public.bookings where id = '${booking}'`);
});

test("3) 410 from the push service removes the subscription", async () => {
  sql(`delete from public.push_subscriptions where user_id = '${uid}'`);
  const browser = await mockPushBrowser();
  subscribe(browser);
  await setPushAnswer(browser, 410);
  const id = queue("trip_reminder", {
    tour: { ru: "Озеро Сон-Куль" },
    date: "2027-03-09",
    path: "/account/bookings",
    localized: true,
  });

  const report = await runPush();
  expect(report).toMatchObject({ sent: 0, failed: 1, browsers: 1, removed: 1 });
  expect(await pushReceived(browser)).toHaveLength(1);
  expect(subscriptions(browser)).toBe("");
  // No browser left: the notification is not tried again.
  expect(status(id)).toBe("failed|no browsers left");
});

test("4) any other failure is counted; the notification is tried again", async () => {
  const browser = await mockPushBrowser();
  subscribe(browser);
  await setPushAnswer(browser, 503);
  const id = queue("seat_free", {
    tour: { ru: "Ала-Куль" },
    path: "/tours/ala-kul?departure=x",
    localized: true,
  });

  const report = await runPush();
  expect(report).toMatchObject({ sent: 0, failed: 1, removed: 0 });
  expect(subscriptions(browser)).toBe("1|false");
  expect(status(id)).toMatch(/^pending\|503/);

  // The push service is back; the next attempt is due (it waits a minute: moved back).
  await setPushAnswer(browser, 201);
  sql(
    `update public.push_notifications set locked_at = now() - interval '2 minutes' where id = '${id}'`,
  );
  expect(await runPush()).toMatchObject({ sent: 1 });
  expect(status(id)).toBe("sent|");
  expect(subscriptions(browser)).toBe("0|true");
});

test("5) only a signed-in page or the scheduler starts it", async () => {
  const guest = await fetch(`${SUPABASE_URL}/functions/v1/push-notify`, {
    method: "POST",
    body: "{}",
  });
  expect(guest.status).toBe(401);
  const wrong = await fetch(`${SUPABASE_URL}/functions/v1/push-notify`, {
    method: "POST",
    headers: { "x-cron-secret": "00000000-0000-0000-0000-000000000000" },
    body: "{}",
  });
  expect(wrong.status).toBe(401);
});

test("6) the iOS app without the APNs key: the device is passed by, the browser still gets its own", async () => {
  sql(`delete from public.push_subscriptions where user_id = '${uid}'`);
  const token = stamp.toString(16).padStart(64, "a");
  sql(`insert into public.push_devices (user_id, token, environment, lang)
       values ('${uid}', '${token}', 'sandbox', 'en')`);
  const forPhone =
    sql(`insert into public.push_notifications (user_id, kind, dedupe_key, data, targets)
       values ('${uid}', 'booking_accepted', 'e2e:ios:' || gen_random_uuid(),
         '{"tour": {"ru": "Ала-Куль"}, "booking_id": "b1", "path": "/account/bookings"}'::jsonb, '{ios}')
       returning id`);

  const report = await runPush();
  expect(report).toMatchObject({ sent: 0, failed: 1, browsers: 0, devices: 0, removed: 0 });
  expect(report).toMatchObject({ apns: "not configured" });
  // Not tried again, and the phone is not blamed.
  expect(status(forPhone)).toBe("failed|apns not configured");
  expect(sql(`select failures::text from public.push_devices where token = '${token}'`)).toBe("0");
  expect(sql(`select apns_configured::text from public.push_settings where id`)).toBe("false");

  // A row for both channels reaches the browser.
  const browser = await mockPushBrowser();
  subscribe(browser);
  const forBoth =
    sql(`insert into public.push_notifications (user_id, kind, dedupe_key, data, targets)
       values ('${uid}', 'booking_new', 'e2e:both:' || gen_random_uuid(),
         '{"tour": {"ru": "Ала-Куль"}, "sender": "Айжан", "booking_id": "b1", "path": "/organizer/bookings", "localized": false}'::jsonb,
         '{web,ios}')
       returning id`);
  expect(await runPush()).toMatchObject({ sent: 1, failed: 0, browsers: 1, devices: 0 });
  expect(status(forBoth)).toBe("sent|");
  const [got] = await pushReceived(browser);
  expect(got!.payload).toMatchObject({ title: "Новая заявка", path: "/organizer/bookings" });
  sql(`delete from public.push_devices where token = '${token}'`);
});

test("7) the Android app without the Firebase key: registered by the app, passed by as an iPhone is", async () => {
  const fid = `e2e-${stamp}`.padEnd(22, "Z");
  const registered = await rpcAs(email, "register_push_device", {
    p_token: fid,
    p_platform: "android",
    p_lang: "ky",
  });
  expect(registered).toMatchObject({ status: 200, body: { this_device: true } });

  sql(`delete from public.push_subscriptions where user_id = '${uid}'`);
  // «Проверить» works once a minute: test 1 has pressed it.
  sql(`delete from public.push_notifications where user_id = '${uid}' and kind = 'test'`);
  expect(await rpcAs(email, "send_test_push", {})).toMatchObject({ status: 200 });
  const row = () =>
    sql(`select array_to_string(targets, '+') || '|' || status || '|' || coalesce(last_error, '')
         from public.push_notifications where user_id = '${uid}' and kind = 'test'
         order by created_at desc limit 1`);
  expect(row()).toBe("android|pending|");

  const report = await runPush();
  expect(report).toMatchObject({ sent: 0, failed: 1, devices: 0, removed: 0 });
  expect(report).toMatchObject({ apns: "not configured", fcm: "not configured" });
  expect(row()).toBe("android|failed|fcm not configured");
  expect(sql(`select fcm_configured::text from public.push_settings where id`)).toBe("false");
  sql(`delete from public.push_devices where token = '${fid}'`);
});
