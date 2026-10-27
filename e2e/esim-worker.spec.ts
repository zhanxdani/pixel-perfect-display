import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { GE_7D, GE_DAILY, due, mock, resetEsim, runWorker, type MockState } from "./support/esim";
import { PASSWORD, SUPABASE_URL, rpcAs, sql } from "./support/helpers";

// eSIM Travel (docs/extra.md): the worker esim-orders against a TransitPay
// stand-in built from the examples of its documentation
// (support/transitpay-mock.mjs) — TransitPay has no test environment, and no
// real order is ever sent. Each case of TransitPay's guide: the order path,
// a lost answer and a 500 (the same clientRequestId again), insufficient
// balance, a package no longer sold, Failed, NeedsReview, a revoked key.

const BUYER = "aigul@e2e.kg";
const ADMIN = "admin@e2e.kg";

const order = (id: string) =>
  JSON.parse(
    sql(`select row_to_json(o) from (select status, hold_reason, failure_reason, uncertain, tp_order_id,
      tp_status, client_request_id, send_attempts from public.esim_orders where id = '${id}') o`),
  ) as {
    status: string;
    hold_reason: string | null;
    failure_reason: string | null;
    uncertain: boolean;
    tp_order_id: string | null;
    tp_status: string | null;
    client_request_id: string;
    send_attempts: number;
  };

/** The buyer orders, the admin confirms the payment. */
async function paidOrder(packageId = GE_7D) {
  const created = await rpcAs(BUYER, "esim_create_order", { p_package_id: packageId });
  expect(created.status).toBe(200);
  const id = created.body as string;
  expect((await rpcAs(ADMIN, "admin_esim_mark_paid", { p_id: id })).status).toBeLessThan(300);
  return id;
}

async function token(email: string) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  return ((await res.json()) as { access_token: string }).access_token;
}

const posts = (s: MockState) =>
  s.requests.filter((r) => r.method === "POST" && r.path === "/esim/orders");

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  await resetEsim(`sales_enabled = true, markup_percent = 20, low_balance_usd = 50,
    payment_instructions_ru = 'Переведите сумму на МБанк +996 555 000 000'`);
});

// Sales closed again for the specs after this one (/esim «в разработке»).
test.afterAll(async () => {
  await resetEsim("sales_enabled = false, markup_percent = 0, payment_instructions_ru = null");
});

test("the catalogue and the balance come with the key; prices are decimals", async () => {
  const report = await runWorker();
  expect(report.catalog).toBe(3);
  expect(sql("select count(*) from public.esim_packages where in_catalog and is_available")).toBe(
    "3",
  );
  expect(sql(`select cost_usd from public.esim_packages where id = '${GE_7D}'`)).toBe("1.9500");
  expect(sql("select available_usd from public.esim_settings")).toBe("248.0500");
  const s = await mock("/__mock/state");
  expect(s.requests.length).toBeGreaterThan(0);
  expect(s.requests.every((r) => r.keyOk)).toBe(true);
});

test("a paid order: package check → 202 → Processing → Issued; the eSIM only for its buyer", async () => {
  const id = await paidOrder();
  await runWorker();
  let s = await mock("/__mock/state");
  expect(s.orders).toHaveLength(1);
  expect(s.orders[0]!.clientRequestId).toBe(`tr-${id}`);
  expect(s.requests.some((r) => r.method === "GET" && r.path === "/esim/packages/{id}")).toBe(true);
  expect(order(id)).toMatchObject({ status: "sent", tp_status: "Accepted", uncertain: false });

  due();
  await runWorker();
  expect(order(id).tp_status).toBe("Processing");
  due();
  await runWorker();
  expect(order(id).status).toBe("issued");

  // Stored encrypted; never in the logs.
  const stored = sql(
    `select ciphertext || ' ' || iv from public.esim_installations where order_id = '${id}'`,
  );
  expect(stored).not.toContain("LPA");
  expect(stored).not.toContain("E2E-MATCHING-ID");
  const logs = process.env["E2E_LOGS"];
  if (logs) {
    const log = readFileSync(join(logs, "supabase.log"), "utf8");
    expect(log).not.toContain("E2E-MATCHING-ID");
    expect(log).not.toContain("LPA:1");
  }

  // The buyer's email links to «Мои eSIM» and has no codes; the team heard of the order.
  s = await mock("/__mock/state");
  const ready = s.emails.find((e) => e.to === BUYER && e.subject.includes("eSIM готова"));
  expect(ready?.html).toContain("/account/esim");
  expect(ready?.html).not.toContain("LPA");
  expect(ready?.text).not.toContain("E2E-MATCHING-ID");
  expect(ready?.idempotencyKey).toBe(`order_ready:${id}`);
  expect(s.emails.some((e) => e.to === ADMIN && e.subject.includes("проверьте оплату"))).toBe(true);

  // The installation data: the buyer gets it, nobody else.
  const ask = async (bearer: string | null) =>
    fetch(`${SUPABASE_URL}/functions/v1/esim-installation`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({ orderId: id }),
    });
  const mine = await ask(await token(BUYER));
  expect(mine.status).toBe(200);
  expect(mine.headers.get("cache-control")).toBe("no-store");
  expect(await mine.json()).toEqual({
    activationCode: "LPA:1$smdp.example.com$E2E-MATCHING-ID-0001",
    smdpAddress: "smdp.example.com",
    matchingId: "E2E-MATCHING-ID-0001",
    apn: "internet",
  });
  expect((await ask(await token(ADMIN))).status).toBe(404);
  expect((await ask(null)).status).toBe(401);

  // The mock charged the reserve.
  s = await mock("/__mock/state");
  expect(
    s.operations.filter((o) => o.orderId === order(id).tp_order_id).map((o) => o.kind),
  ).toEqual(["Capture", "Reserve"]);
});

test("a lost answer and a 500: the same clientRequestId again — one eSIM, no second purchase", async () => {
  await mock("/__mock/scenario", { nextOrders: ["timeout"] });
  const lost = await paidOrder();
  await runWorker();
  expect(order(lost)).toMatchObject({ status: "paid", uncertain: true });
  let s = await mock("/__mock/state");
  expect(s.orders.filter((o) => o.clientRequestId === `tr-${lost}`)).toHaveLength(1);

  due();
  await runWorker();
  s = await mock("/__mock/state");
  expect(order(lost)).toMatchObject({ status: "sent", uncertain: false });
  expect(s.orders.filter((o) => o.clientRequestId === `tr-${lost}`)).toHaveLength(1);
  expect(posts(s).length).toBe(3); // the first order, the lost answer, its repeat

  await mock("/__mock/scenario", { nextOrders: ["error500"] });
  const failedOnce = await paidOrder();
  await runWorker();
  expect(order(failedOnce)).toMatchObject({ status: "paid", uncertain: true });
  due();
  await runWorker();
  expect(order(failedOnce).status).toBe("sent");
  s = await mock("/__mock/state");
  expect(s.orders.filter((o) => o.clientRequestId === `tr-${failedOnce}`)).toHaveLength(1);
});

test("insufficient_balance: on hold, the team is told, nothing is repeated until «Отправить снова»", async () => {
  await mock("/__mock/scenario", { nextOrders: ["insufficient_balance"] });
  const id = await paidOrder();
  await runWorker();
  expect(order(id)).toMatchObject({ status: "on_hold", hold_reason: "insufficient_balance" });
  const before = posts(await mock("/__mock/state")).length;
  due();
  await runWorker();
  expect(posts(await mock("/__mock/state")).length).toBe(before);
  const s = await mock("/__mock/state");
  expect(s.emails.some((e) => e.to === ADMIN && e.subject.includes("ждёт решения"))).toBe(true);

  expect((await rpcAs(ADMIN, "admin_esim_resend", { p_id: id })).status).toBeLessThan(300);
  await runWorker();
  expect(order(id)).toMatchObject({ status: "sent", client_request_id: `tr-${id}` });
});

test("a package no longer sold: no order, the money goes back, the catalogue is read again", async () => {
  const id = await paidOrder(GE_DAILY);
  await mock("/__mock/scenario", { packages: { [GE_DAILY]: { isAvailable: false } } });
  await runWorker();
  expect(order(id)).toMatchObject({ status: "failed", failure_reason: "package_unavailable" });
  const s = await mock("/__mock/state");
  expect(s.orders.some((o) => o.clientRequestId === `tr-${id}`)).toBe(false);
  expect(
    s.emails.some((e) => e.to === BUYER && e.subject.includes("Не удалось выпустить eSIM")),
  ).toBe(true);
  expect(s.emails.some((e) => e.to === ADMIN && e.subject.includes("Верните деньги"))).toBe(true);
  expect(sql(`select is_available from public.esim_packages where id = '${GE_DAILY}'`)).toBe("f");
  expect((await rpcAs(BUYER, "esim_create_order", { p_package_id: GE_DAILY })).status).toBe(400);
  await mock("/__mock/scenario", { packages: { [GE_DAILY]: { isAvailable: true } } });
});

test("Failed and NeedsReview: Failed returns the money; NeedsReview waits, then Issued", async () => {
  await mock("/__mock/scenario", {
    scripts: [
      ["Accepted", "Failed"],
      ["Accepted", "NeedsReview", "Issued"],
    ],
  });
  const failed = await paidOrder();
  await runWorker();
  const review = await paidOrder();
  await runWorker();
  due();
  await runWorker();
  expect(order(failed)).toMatchObject({ status: "failed", failure_reason: "transitpay_failed" });
  expect(order(review)).toMatchObject({ status: "sent", tp_status: "NeedsReview" });
  expect(
    sql(
      `select next_attempt_at > now() + interval '14 minutes' from public.esim_orders where id = '${review}'`,
    ),
  ).toBe("t");
  const s = await mock("/__mock/state");
  const tpFailed = s.orders.find((o) => o.clientRequestId === `tr-${failed}`)!;
  expect(s.operations.filter((o) => o.orderId === tpFailed.id).map((o) => o.kind)).toEqual([
    "Release",
    "Reserve",
  ]);
  due();
  await runWorker();
  expect(order(review).status).toBe("issued");
});

test("the site starts the worker: a signed-in visitor, once every 10 seconds; not a guest", async () => {
  sql("update public.esim_settings set last_run_at = null where id");
  const ping = async (bearer: string | null) =>
    fetch(`${SUPABASE_URL}/functions/v1/esim-orders`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      },
      body: "{}",
    });
  const buyer = await token(BUYER);
  const first = await ping(buyer);
  expect(first.status).toBe(200);
  expect(await first.json()).toHaveProperty("orders");
  const second = await ping(buyer);
  expect(await second.json()).toEqual({ skipped: true });
  expect((await ping(null)).status).toBe(401);
  expect((await ping("not-a-token")).status).toBe(401);
  // The pages call it from the browser.
  const preflight = await fetch(`${SUPABASE_URL}/functions/v1/esim-orders`, {
    method: "OPTIONS",
  });
  expect(preflight.status).toBe(204);
});

test("a revoked key (401): every request stops, the team is told, «Возобновить» starts again", async () => {
  await mock("/__mock/scenario", { unauthorized: true });
  const id = await paidOrder();
  const report = await runWorker();
  expect(report.paused).toBe("unauthorized");
  expect(order(id).status).toBe("paid");
  const before = (await mock("/__mock/state")).requests.length;
  due();
  await runWorker();
  await runWorker();
  expect((await mock("/__mock/state")).requests.length).toBe(before);
  const s = await mock("/__mock/state");
  expect(s.emails.some((e) => e.to === ADMIN && e.subject.includes("остановлены"))).toBe(true);

  await mock("/__mock/scenario", { unauthorized: false });
  expect((await rpcAs(ADMIN, "admin_esim_resume", {})).status).toBeLessThan(300);
  const after = await runWorker();
  expect(after.paused).toBeNull();
  expect(order(id).status).toBe("sent");
});
