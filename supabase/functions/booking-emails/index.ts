// Edge Function booking-emails: sends the booking outbox (docs/booking-emails.md).
// Started by the site: the page that created or changed a booking asks for a
// run — booking_emails_ping() lets one start every 10 s. An outside scheduler
// may call it too, with the header x-cron-secret, or the service role key:
// pg_cron does, every minute while an email waits (booking_emails_kick,
// 20261129180000_cc_worker_schedule.sql). One run: the pending emails, through
// Resend, for up to 50 s; each with Idempotency-Key = dedupe_key, so a retry
// never sends twice.
//
// Secrets: RESEND_API_KEY, EMAIL_FROM. Optional: RESEND_API_URL (tests: a
// mock server), RESEND_RPS, BOOKING_EMAILS_TIME_BUDGET_MS. SUPABASE_URL,
// SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { isHotelEmail, renderHotelEmail, type HotelEmailJob } from "./hotels.ts";
import { renderEmail, type BookingEmailJob } from "./templates.ts";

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
const RESEND_API_KEY = env("RESEND_API_KEY");
const RESEND_API_URL = env("RESEND_API_URL") || "https://api.resend.com/emails";
const EMAIL_FROM = env("EMAIL_FROM") || "Tourricon <onboarding@resend.dev>";
const RPS = Math.max(1, Number(env("RESEND_RPS") || "2") || 2);
const TIME_BUDGET_MS = Number(env("BOOKING_EMAILS_TIME_BUDGET_MS") || "50000") || 50_000;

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
  if (!res.ok) throw new Error(`${path.split("?")[0]}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const rpc = <T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> =>
  db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) }) as Promise<T>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The next emails. p_reminders: this version renders «Заявка ждёт ответа»
 * (booking_reminder, docs/booking-emails.md, «Напоминания»); p_tours: «Тур
 * опубликован» and «Тур не прошёл модерацию» (docs/booking-emails.md,
 * «Модерация тура»); p_xp_marks: «Турист отметил тур состоявшимся»
 * (xp_tourist_completed, docs/xp.md); p_hotels: the requests for a stay
 * (hotels.ts, docs/hotels.md). A database
 * without the argument yet (the migration not applied) answers 404 — then the
 * emails it has, as before.
 */
type EmailJob = BookingEmailJob | HotelEmailJob;
const CLAIMS: Record<string, unknown>[] = [
  { p_limit: 20, p_reminders: true, p_tours: true, p_xp_marks: true, p_hotels: true },
  { p_limit: 20, p_reminders: true, p_tours: true, p_xp_marks: true },
  { p_limit: 20, p_reminders: true, p_tours: true },
  { p_limit: 20, p_reminders: true },
  { p_limit: 20 },
];
let claimArgs = 0;
async function claim(): Promise<EmailJob[]> {
  for (;;) {
    try {
      return await rpc<EmailJob[]>("booking_emails_claim", CLAIMS[claimArgs]);
    } catch (e) {
      if (claimArgs >= CLAIMS.length - 1 || !/: 404 /.test(String((e as Error).message))) throw e;
      claimArgs++;
    }
  }
}

async function sendEmail(
  job: EmailJob,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const email = isHotelEmail(job) ? renderHotelEmail(job) : renderEmail(job);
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

async function run() {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const report = { sent: 0, failed: 0, skipped: null as string | null };
  if (!RESEND_API_KEY) {
    // The outbox keeps the emails; they go once the secret is set.
    report.skipped = "no RESEND_API_KEY";
    return report;
  }
  while (Date.now() < deadline) {
    const jobs = await claim();
    if (!jobs.length) break;
    for (const job of jobs) {
      const t0 = Date.now();
      let result: Awaited<ReturnType<typeof sendEmail>>;
      try {
        result = await sendEmail(job);
      } catch (e) {
        result = { ok: false, error: String(e).slice(0, 300) };
      }
      await rpc("booking_emails_mark", {
        p_id: job.id,
        p_ok: result.ok,
        p_error: result.ok ? null : result.error,
        p_provider_id: result.ok ? result.id : null,
      });
      if (result.ok) report.sent++;
      else report.failed++;
      const wait = 1000 / RPS - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
    }
  }
  return report;
}

async function cronSecret(): Promise<string | null> {
  const rows = (await db("booking_email_settings?select=cron_secret&id=eq.true")) as {
    cron_secret: string;
  }[];
  return rows[0]?.cron_secret ?? null;
}

/**
 * A signed-in visitor's page asks for a run: booking_emails_ping() as that
 * visitor. true — run, false — one started less than 10 s ago, null — not
 * signed in.
 */
async function visitorMayRun(req: Request, bearer: string): Promise<boolean | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/booking_emails_ping`, {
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
    await rpc("booking_emails_mark_run");
  } else {
    const may = bearer ? await visitorMayRun(req, bearer) : null;
    if (may === null) return json(401, { error: "unauthorized" });
    if (!may) return json(200, { skipped: true });
  }

  const work = run().catch((e: unknown) => {
    console.error(
      `[booking-emails] run failed: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`,
    );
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
