// Edge Function esim-orders: the eSIM worker (docs/extra.md, «eSIM Travel»).
// Started by the site: pages of signed-in visitors ask for a run (a new
// order, an order being prepared, /admin/esim every 30 s and after each
// action) — esim_worker_ping() lets one start every 10 s. An outside
// scheduler may call it too, with the header x-cron-secret. pg_cron is not
// used (the first hosting refused HTTP jobs in migrations and every-minute
// jobs; the site still starts the runs). One run:
//   1. the catalogue, when due (4 times a day) — GET /esim/packages;
//   2. the balance, when due (every 15 minutes) — GET /account, operations;
//   3. orders, for up to 50 s: paid ones — the package check, then POST
//      /esim/orders with the order's own client_request_id; sent ones — GET
//      /esim/orders/{id} until Issued or Failed, with growing pauses;
//   4. the emails of the outbox, through Resend.
// What an answer means for an order is decided in the database
// (esim_order_event); this function only talks to TransitPay and Resend.
//
// Installation data is encrypted here (ESIM_DATA_KEY) before it reaches the
// database and is never logged. 401/403 stop every request (esim_pause).
//
// Secrets: TRANSITPAY_API_KEY, ESIM_DATA_KEY (a random string, 32+ characters), RESEND_API_KEY,
// EMAIL_FROM. Optional: TRANSITPAY_BASE_URL (tests: a mock server),
// TRANSITPAY_TIMEOUT_MS, ESIM_TIME_BUDGET_MS, RESEND_API_URL, RESEND_RPS.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by
// Supabase.

import { dataKeyOk, sealInstallation } from "../_shared/esim-crypto.ts";
import {
  TransitPayError,
  transitPay,
  type TpInstallation,
  type TpOrder,
} from "../_shared/transitpay.ts";
import { renderEmail, type EsimEmailJob } from "./templates.ts";

// The Deno global, typed here so the file needs no Deno type definitions.
const deno = (
  globalThis as unknown as {
    Deno: {
      env: { get(name: string): string | undefined };
      serve(handler: (req: Request) => Response | Promise<Response>): void;
    };
  }
).Deno;

const env = (name: string) => deno.env.get(name) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const ANON_KEY = env("SUPABASE_ANON_KEY");
const TP_KEY = env("TRANSITPAY_API_KEY");
const DATA_KEY = env("ESIM_DATA_KEY");
const RESEND_API_KEY = env("RESEND_API_KEY");
const RESEND_API_URL = env("RESEND_API_URL") || "https://api.resend.com/emails";
const EMAIL_FROM = env("EMAIL_FROM") || "Tourricon <onboarding@resend.dev>";
const RPS = Math.max(1, Number(env("RESEND_RPS") || "2") || 2);
const TIME_BUDGET_MS = Number(env("ESIM_TIME_BUDGET_MS") || "50000") || 50_000;

const tp = transitPay({
  apiKey: TP_KEY,
  baseUrl: env("TRANSITPAY_BASE_URL") || undefined,
  timeoutMs: Number(env("TRANSITPAY_TIMEOUT_MS") || "20000") || 20_000,
});

// Pages of the site call it from the browser.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json; charset=utf-8" },
  });

async function db(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY,
      authorization: `Bearer ${SERVICE_KEY}`,
      "content-type": "application/json",
      ...(init.headers ?? {}),
    },
  });
  // Database errors carry codes and Russian texts only, never TransitPay's data.
  if (!res.ok) throw new Error(`${path.split("?")[0]}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const rpc = <T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> =>
  db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) }) as Promise<T>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Job = {
  id: string;
  status: "paid" | "sent";
  client_request_id: string;
  package_id: string;
  tp_order_id: string | null;
  uncertain: boolean;
  price_override: boolean;
};

/** Thrown when TransitPay refused the key: the run stops calling it. */
class Stop extends Error {}

const event = (id: string, name: string, data: unknown = {}, install: unknown = null) =>
  rpc<string>("esim_order_event", { p_id: id, p_event: name, p_data: data, p_install: install });

/** An error of a whole-account request: 401/403 and the account's 404 pause everything. */
async function accountError(e: unknown, what: string) {
  if (e instanceof TransitPayError && (e.stopsAll || (e.kind === "http" && e.status === 404))) {
    await rpc("esim_pause", {
      p_reason: e.status === 401 ? "unauthorized" : e.status === 403 ? "forbidden" : "not_set_up",
    });
    throw new Stop(what);
  }
  console.warn(`[esim] ${what}: ${e instanceof Error ? e.message : String(e)}`);
}

/** The order object without the installation data (that goes encrypted, separately). */
function withoutInstallation(order: TpOrder): Omit<TpOrder, "installation"> {
  const { installation: _secret, ...rest } = order;
  return rest;
}

async function sendOrder(job: Job) {
  // The check before ordering — only for an order TransitPay surely does not
  // have yet: after a lost answer the same request goes again as it is.
  if (!job.uncertain && !job.price_override) {
    try {
      const pkg = await tp.getPackage(job.package_id);
      const verdict = await event(job.id, "package", pkg);
      if (verdict !== "ok") return;
    } catch (e) {
      if (e instanceof TransitPayError && e.stopsAll) throw e;
      if (e instanceof TransitPayError && e.kind === "http" && e.status === 404) {
        await event(job.id, "refused", { code: "package_not_found" });
        return;
      }
      if (e instanceof TransitPayError) {
        await event(job.id, "error", { code: errorCode(e), during_send: false });
        return;
      }
      throw e;
    }
  }

  try {
    const { order } = await tp.createOrder(job.package_id, job.client_request_id);
    await event(job.id, "order", withoutInstallation(order));
  } catch (e) {
    if (!(e instanceof TransitPayError)) throw e;
    if (e.stopsAll) throw e;
    if (e.kind === "http" && e.status === 400) {
      // A definite answer: TransitPay has no order (rules 7, 8, 10).
      await event(job.id, "refused", { code: e.codes[0] ?? "invalid_request" });
    } else if (e.kind === "http" && e.status === 404) {
      await event(job.id, "refused", { code: "not_found" });
    } else {
      // Timeout, dropped connection, 5xx: TransitPay may have it — the same
      // request with the same client_request_id later (rule 3).
      await event(job.id, "error", { code: errorCode(e), during_send: true });
    }
  }
}

async function readOrder(job: Job) {
  let order: TpOrder;
  try {
    order = await tp.getOrder(job.tp_order_id!);
  } catch (e) {
    if (!(e instanceof TransitPayError)) throw e;
    if (e.stopsAll) throw e;
    await event(job.id, "error", { code: e.status === 404 ? "order_not_found" : errorCode(e) });
    return;
  }
  if (order.status !== "Issued") {
    await event(job.id, "order", withoutInstallation(order));
    return;
  }
  const inst = order.installation;
  if (
    !inst ||
    typeof inst.activationCode !== "string" ||
    typeof inst.smdpAddress !== "string" ||
    typeof inst.matchingId !== "string"
  ) {
    await event(job.id, "error", { code: "issued_without_installation" });
    return;
  }
  const data: TpInstallation = {
    activationCode: inst.activationCode,
    smdpAddress: inst.smdpAddress,
    matchingId: inst.matchingId,
    apn: typeof inst.apn === "string" ? inst.apn : null,
  };
  const sealed = await sealInstallation(DATA_KEY, job.id, data);
  await event(job.id, "order", withoutInstallation(order), sealed);
}

function errorCode(e: TransitPayError) {
  if (e.kind === "network") return e.message.endsWith("timeout") ? "timeout" : "network";
  if (e.kind === "invalid") return "invalid_answer";
  return `http_${e.status}`;
}

async function processOrders(deadline: number) {
  let done = 0;
  while (Date.now() < deadline) {
    const { jobs, next_in_ms } = await rpc<{ jobs: Job[]; next_in_ms: number | null }>(
      "esim_claim_orders",
      { p_limit: 5 },
    );
    if (jobs.length === 0) {
      if (next_in_ms === null || Date.now() + next_in_ms >= deadline) break;
      await sleep(Math.max(next_in_ms, 250));
      continue;
    }
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i]!;
      try {
        if (job.status === "paid") await sendOrder(job);
        else await readOrder(job);
        done++;
      } catch (e) {
        if (e instanceof TransitPayError && e.stopsAll) {
          await rpc("esim_pause", { p_reason: e.status === 401 ? "unauthorized" : "forbidden" });
          for (const rest of jobs.slice(i)) await event(rest.id, "release");
          throw new Stop("orders");
        }
        // Our own failure (the database, the key): the order is retried
        // later. A paid one may already be at TransitPay (the failure came
        // after its answer), so it goes again only as the same request.
        // Only the order id goes to the log.
        console.error(
          `[esim] order ${job.id}: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`,
        );
        await event(job.id, "error", {
          code: "worker_error",
          during_send: job.status === "paid",
        }).catch(() => {});
      }
    }
  }
  return done;
}

async function sendEmail(
  job: EsimEmailJob,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const email = renderEmail(job);
  const res = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${RESEND_API_KEY}`,
      "content-type": "application/json",
      // Resend keeps the key for 24 hours: a retry after a crash does not send twice.
      "idempotency-key": job.dedupe_key,
    },
    body: JSON.stringify({
      from: EMAIL_FROM,
      to: [job.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      tags: [{ name: "kind", value: job.kind }],
    }),
  });
  const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (res.ok && body?.id) return { ok: true, id: body.id };
  return { ok: false, error: `${res.status} ${body?.message ?? ""}`.trim() };
}

async function processEmails(deadline: number) {
  if (!RESEND_API_KEY) return { sent: 0, failed: 0 };
  let sent = 0;
  let failed = 0;
  while (Date.now() < deadline) {
    const jobs = await rpc<EsimEmailJob[]>("esim_emails_claim", { p_limit: 20 });
    if (!jobs.length) break;
    for (const job of jobs) {
      const t0 = Date.now();
      let result: Awaited<ReturnType<typeof sendEmail>>;
      try {
        result = await sendEmail(job);
      } catch (e) {
        result = { ok: false, error: String(e).slice(0, 300) };
      }
      await rpc("esim_emails_mark", {
        p_id: job.id,
        p_ok: result.ok,
        p_error: result.ok ? null : result.error,
        p_provider_id: result.ok ? result.id : null,
      });
      if (result.ok) sent++;
      else failed++;
      const wait = 1000 / RPS - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
    }
  }
  return { sent, failed };
}

async function run() {
  const started = Date.now();
  const deadline = started + TIME_BUDGET_MS;
  const report = {
    catalog: null as number | null,
    balance: false,
    orders: 0,
    paused: null as string | null,
    emails: { sent: 0, failed: 0 },
  };
  const state = await rpc<{
    paused_reason: string | null;
    catalog_due: boolean;
    balance_due: boolean;
  }>("esim_worker_state");

  if (!state.paused_reason && (!TP_KEY || !(await dataKeyOk(DATA_KEY)))) {
    await rpc("esim_pause", { p_reason: "not_configured" });
    state.paused_reason = "not_configured";
  }

  if (!state.paused_reason) {
    try {
      if (state.catalog_due) {
        try {
          const items = await tp.listPackages();
          report.catalog = await rpc<number>("esim_save_packages", {
            p_items: items,
            p_full: true,
          });
        } catch (e) {
          await accountError(e, "catalogue");
        }
      }
      if (state.balance_due) {
        try {
          const account = await tp.getAccount();
          const operations = await tp.listOperations(20).catch(() => null);
          await rpc("esim_save_balance", { p_account: account, p_operations: operations });
          report.balance = true;
        } catch (e) {
          await accountError(e, "balance");
        }
      }
      report.orders = await processOrders(deadline);
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
    }
  }

  report.paused = (await rpc<{ paused_reason: string | null }>("esim_worker_state")).paused_reason;
  // Emails get a few seconds even when the orders used the whole budget.
  report.emails = await processEmails(Math.max(deadline, Date.now() + 8_000));
  return report;
}

async function cronSecret(): Promise<string | null> {
  const rows = (await db("esim_settings?select=cron_secret&id=eq.true")) as {
    cron_secret: string;
  }[];
  return rows[0]?.cron_secret ?? null;
}

/**
 * A signed-in visitor's page asks for a run: esim_worker_ping() as that
 * visitor. true — run, false — one started less than 10 s ago, null — not
 * signed in.
 */
async function visitorMayRun(req: Request, bearer: string): Promise<boolean | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/esim_worker_ping`, {
    method: "POST",
    headers: {
      apikey: req.headers.get("apikey") || ANON_KEY,
      authorization: `Bearer ${bearer}`,
      "content-type": "application/json",
    },
    body: "{}",
  });
  if (!res.ok) return null;
  return (await res.json()) === true;
}

deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const secret = req.headers.get("x-cron-secret");
  const trusted =
    (!!SERVICE_KEY && bearer === SERVICE_KEY) || (!!secret && secret === (await cronSecret()));
  if (trusted) {
    await rpc("esim_mark_run");
  } else {
    const may = bearer ? await visitorMayRun(req, bearer) : null;
    if (may === null) return json(401, { error: "unauthorized" });
    if (!may) return json(200, { skipped: true });
  }

  const work = run().catch((e: unknown) => {
    console.error(`[esim] run failed: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`);
    return null;
  });
  // A visitor's page does not wait: on Supabase the run goes on after the answer.
  const edge = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
    .EdgeRuntime;
  if (!trusted && edge?.waitUntil) {
    edge.waitUntil(work);
    return json(202, { started: true });
  }
  const report = await work;
  return report ? json(200, report) : json(500, { error: "run failed" });
});
