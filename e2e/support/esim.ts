import { expect } from "@playwright/test";
import { SUPABASE_URL, sql } from "./helpers";

/*
 * eSIM Travel in the e2e tests (docs/extra.md): the TransitPay and Resend
 * stand-in (transitpay-mock.mjs), one run of the worker as pg_cron makes it,
 * and a clean start.
 */

export const MOCK = process.env["E2E_TRANSITPAY_URL"] ?? "http://127.0.0.1:24335";
export const GE_7D = "3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17";
export const GE_DAILY = "a7d94e02-6b1c-4f38-8e5a-0c2b9d7f1e63";

export type MockState = {
  orders: { id: string; clientRequestId: string; status: string; packageId: string }[];
  balance: string;
  reserved: string;
  operations: { kind: string; orderId: string | null }[];
  requests: { method: string; path: string; keyOk: boolean }[];
  emails: {
    to: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string | null;
  }[];
};

/** GET (no body) or POST to the stand-in. */
export const mock = async (path: string, body?: unknown) => {
  const res = await fetch(`${MOCK}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return (await res.json()) as MockState;
};

/** One run of the worker, as pg_cron calls it. */
export async function runWorker() {
  const secret = sql("select cron_secret from public.esim_settings");
  const res = await fetch(`${SUPABASE_URL}/functions/v1/esim-orders`, {
    method: "POST",
    headers: { "x-cron-secret": secret, "content-type": "application/json" },
    body: "{}",
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { orders: number; paused: string | null; catalog: number | null };
}

/** The pauses between reads are real (5 s and more): make the orders due now. */
export const due = () =>
  sql("update public.esim_orders set next_attempt_at = now() where status in ('paid', 'sent')");

/** No orders, packages or emails; the mock as new. `settings`: a SQL SET list for esim_settings. */
export async function resetEsim(settings: string) {
  await mock("/__mock/reset", {});
  sql(`delete from public.esim_emails where id is not null;
    delete from public.esim_installations where order_id is not null;
    delete from public.esim_orders where id is not null;
    delete from public.esim_packages where id is not null;
    update public.esim_settings set ${settings}, alert_emails = '{}', paused_reason = null,
      paused_at = null, catalog_sync_requested = true, balance_check_requested = true,
      low_balance_alerted = false where id`);
}
