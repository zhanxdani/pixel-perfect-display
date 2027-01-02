import { expect, test } from "@playwright/test";
import { open, PASSWORD, signIn, sql } from "./support/helpers";

// The «System health» dashboard (docs/health.md): /admin/health shows an
// admin the queues, the workers, pg_cron, the error log, the alerts and the
// build; a failed booking email turns its card red on the next refresh (30 s)
// without a reload; a firing R3 rule turns its queue red; «Запустить сейчас»
// starts the worker; a moderator is sent away and never calls admin_health.

const id = (n: number) => `a1e10000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const MOD = { id: id(1), email: "health-moderator@e2e.kg" };
const BOOKING = id(2);
const FINGERPRINT = "e2e-health-fp";
const ERROR_TEXT = "resend 422: e2e-health bad address";
const RULE = "queue_stuck:contest_emails";

function cleanup() {
  sql(`
    delete from public.booking_emails where booking_id = '${BOOKING}';
    delete from public.bookings where id = '${BOOKING}';
    delete from public.app_errors where fingerprint = '${FINGERPRINT}';
    delete from public.ops_alert_state where rule = '${RULE}';
    delete from auth.users where id = '${MOD.id}';
  `);
}

test.describe("System health", () => {
  test.beforeAll(() => {
    cleanup();
    sql(`
      insert into auth.users (id, email, encrypted_password, raw_user_meta_data, email_confirmed_at)
        values ('${MOD.id}', '${MOD.email}', '${PASSWORD}', '{"name": "Модератор пульта"}', now());
      update public.profiles set is_moderator = true where id = '${MOD.id}';
      insert into public.bookings (id, tour_id, contact_name, contact_phone, desired_date, status)
        select '${BOOKING}', t.id, 'Гость пульта', '+996555400001', current_date + 30, 'new'
        from public.tours t where t.status = 'published' order by t.created_at limit 1;
      insert into public.app_errors (source, fingerprint, message, path)
        values ('client', '${FINGERPRINT}', 'TypeError: e2e health check', '/tours');
      -- A notice for a browser, and the site has no keys for browsers.
      insert into public.push_notifications (user_id, kind, dedupe_key, status, attempts, last_error, created_at)
        values ('${MOD.id}', 'test', 'e2e-health-keys', 'pending', 1, 'no VAPID keys', now() - interval '3 hours');
    `);
  });
  test.afterAll(cleanup);

  test("an admin sees the cards; a failed email turns its card red on the next refresh", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await signIn(page, "admin@e2e.kg");
    await open(page, "/admin/health");
    await expect(page.getByRole("heading", { level: 1, name: "Здоровье системы" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Здоровье системы" })).toBeVisible();

    // Eight queues, five workers, each card with its colour.
    await expect(page.getByTestId(/^health-queue-/)).toHaveCount(8);
    await expect(page.getByTestId(/^health-worker-/)).toHaveCount(5);
    for (const card of await page.getByTestId(/^health-(queue|worker)-/).all()) {
      await expect(card).toHaveAttribute("data-level", /^(ok|warn|alert|none)$/);
    }

    // The notices to phones and browsers: those that wait for a key are counted apart.
    const push = page.getByTestId("health-queue-push_notifications");
    await expect(push).toContainText("Уведомления на телефон и в браузер");
    await expect(push.getByTestId("waiting-keys")).toHaveText(/^Ждут ключей: \d+$/);
    await expect(push.getByRole("button", { name: "Запустить сейчас" })).toBeVisible();
    await expect(page.getByTestId("health-worker-push")).toContainText("push-notify");

    // The iPhone app's notifications: an optional channel, grey without the APNs key (docs/push.md).
    const apns = page.getByTestId("health-push-devices");
    await expect(apns).toHaveAttribute("data-level", "none");
    await expect(apns.getByTestId("reason")).toContainText(/Не настроено|ещё не запускалась/);
    // The Android app's: the same, without the Firebase key.
    const fcm = page.getByTestId("health-push-android");
    await expect(fcm).toHaveAttribute("data-level", "none");
    await expect(fcm.getByTestId("reason")).toContainText(/Не настроено|ещё не запускалась/);

    // The build: the tab and the server run the same one («dev» on the stand).
    const release = page.getByTestId("health-release");
    await expect(release).toHaveAttribute("data-level", "ok");
    await expect(release).toContainText("Эта вкладка: dev");
    await expect(release).toContainText("Сервер: dev");

    // The latest migration mark.
    await expect(page.getByTestId("health-migrations")).toContainText(/\d{14}_cc_/);

    // No pg_cron on the stand: «нет данных», the page stands.
    await expect(page.getByTestId("health-cron")).toContainText("Нет данных");
    await expect(page.getByTestId("health-cron")).toHaveAttribute("data-level", "none");
    // R3's table is there: its block is a table, not «нет данных».
    await expect(page.getByTestId("health-alerts")).not.toContainText("Нет данных");
    await expect(page.getByTestId("health-alerts-summary")).toHaveAttribute(
      "data-level",
      /^(ok|alert)$/,
    );

    // The error log: today's error, new.
    const errorRow = page.getByTestId("health-error-row").filter({ hasText: FINGERPRINT });
    await expect(errorRow).toContainText("TypeError: e2e health check");
    await expect(errorRow).toContainText("новая");
    await expect(errorRow).toContainText("/tours");

    // A booking email fails: on the next refresh (30 s, no reload) the card is red.
    const card = page.getByTestId("health-queue-booking_emails");
    const failedBefore = Number(await card.getByTestId("failed").innerText());
    sql(`
      insert into public.booking_emails (dedupe_key, kind, booking_id, to_email, status, attempts,
        last_error, failed_at)
      values ('e2e-health:failed', 'booking_new', '${BOOKING}', 'nobody@e2e.kg', 'failed', 5,
        '${ERROR_TEXT}', now());
    `);
    await expect(card).toHaveAttribute("data-level", "alert", { timeout: 45_000 });
    await expect(card).toContainText("Отказы за последний час");
    await expect(card.getByTestId("failed")).toHaveText(String(failedBefore + 1));
    await expect(card.getByTestId("last-error")).toHaveText(ERROR_TEXT);

    // «Запустить сейчас» starts booking-emails with the admin's session.
    const kicked = page.waitForRequest(
      (r) => r.url().includes("/functions/v1/booking-emails") && r.method() === "POST",
    );
    await card.getByRole("button", { name: "Запустить сейчас" }).click();
    await kicked;
    await expect(card.getByRole("button", { name: "Запуск запрошен" })).toBeDisabled();

    // Contest emails run on pg_cron only: no button.
    const contest = page.getByTestId("health-queue-contest_emails");
    await expect(contest.getByRole("button", { name: "Запустить сейчас" })).toHaveCount(0);
    await expect(contest).toContainText("Только по расписанию pg_cron");

    // R3's rule about the contest queue fires (ops_check wrote it): the card is
    // red with that reason, the alert is in the table, the summary counts it.
    sql(`
      insert into public.ops_alert_state (rule, active, announced, since, last_sent_at, last_value)
      values ('${RULE}', true, true, now(), now(),
        '{"kind": "queue_stuck", "queue": "contest_emails", "pending": 1, "minutes": 16}')
      on conflict (rule) do update set active = true, since = now(), last_sent_at = now(),
        last_value = excluded.last_value;
    `);
    await page.getByRole("button", { name: "Обновить", exact: true }).click();
    await expect(contest).toHaveAttribute("data-level", "alert");
    await expect(contest).toContainText("Сработало оповещение в Telegram");
    const alertRow = page.getByTestId("health-alert-row").filter({ hasText: RULE });
    await expect(alertRow).toContainText("Срабатывает");
    await expect(page.getByTestId("health-alerts-summary")).toHaveAttribute("data-level", "alert");
  });

  test("a moderator is sent away and never asks for the dashboard", async ({ page }) => {
    const calls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/rest/v1/rpc/admin_health")) calls.push(r.url());
    });
    await signIn(page, MOD.email);
    await open(page, "/admin/moderation");
    await expect(page.getByRole("link", { name: "Здоровье системы" })).toHaveCount(0);
    await open(page, "/admin/health");
    await expect(page).toHaveURL(/\/admin\/moderation/);
    await expect(page.getByText("Этот раздел доступен только администратору.")).toBeVisible();
    expect(calls).toEqual([]);
  });
});
