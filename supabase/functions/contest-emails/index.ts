// Edge Function contest-emails: sends the contest emails from the outbox
// (public.contest_emails) through Resend. docs/contests.md, «Письма».
//
//   POST (pg_cron through pg_net, header x-cron-secret; or the service role key)
//     → claims batches with contest_emails_claim(), sends each email with
//       Idempotency-Key = its dedupe_key, reports with contest_emails_mark().
//   POST ?unsubscribe=<token>  — one-click unsubscribe (List-Unsubscribe-Post).
//   GET  ?unsubscribe=<token>  — redirects to the site's unsubscribe page.
//
// Secrets: RESEND_API_KEY (required), EMAIL_FROM (e.g. "Tourricon <contests@tourricon.kg>",
// a Resend-verified domain), RESEND_RPS (requests per second, default 2).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { renderEmail, type EmailJob } from "./templates.ts";

// The Deno global, typed here so the file needs no Deno type definitions.
const deno = (
  globalThis as unknown as {
    Deno: {
      env: { get(name: string): string | undefined };
      serve(handler: (req: Request) => Response | Promise<Response>): void;
    };
  }
).Deno;

const SUPABASE_URL = deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const RESEND_API_KEY = deno.env.get("RESEND_API_KEY") ?? "";
const EMAIL_FROM = deno.env.get("EMAIL_FROM") ?? "Tourricon <onboarding@resend.dev>";
const RPS = Math.max(1, Number(deno.env.get("RESEND_RPS") ?? "2") || 2);

const BATCH = 50;
/** Stop taking new batches after this long (the platform limit is higher). */
const TIME_BUDGET_MS = 50_000;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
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
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

const rpc = (fn: string, args: Record<string, unknown>) =>
  db(`rpc/${fn}`, { method: "POST", body: JSON.stringify(args) });

async function cronSecret(): Promise<string | null> {
  const rows = (await db("contest_email_settings?select=cron_secret&id=eq.true")) as {
    cron_secret: string;
  }[];
  return rows[0]?.cron_secret ?? null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function send(
  job: EmailJob,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const email = renderEmail(job);
  const res = await fetch("https://api.resend.com/emails", {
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
      ...(email.unsubscribeUrl
        ? {
            headers: {
              "List-Unsubscribe": `<${SUPABASE_URL}/functions/v1/contest-emails?unsubscribe=${job.unsubscribe_token}>, <${email.unsubscribeUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }
        : {}),
      tags: [{ name: "kind", value: job.kind }],
    }),
  });
  const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (res.ok && body?.id) return { ok: true, id: body.id };
  return { ok: false, error: `${res.status} ${body?.message ?? ""}`.trim() };
}

async function processQueue() {
  const started = Date.now();
  let sent = 0;
  let failed = 0;
  while (Date.now() - started < TIME_BUDGET_MS) {
    const jobs = ((await rpc("contest_emails_claim", { p_limit: BATCH })) ?? []) as EmailJob[];
    if (jobs.length === 0) break;
    for (const job of jobs) {
      const t0 = Date.now();
      let result: Awaited<ReturnType<typeof send>>;
      try {
        result = await send(job);
      } catch (e) {
        result = { ok: false, error: String(e) };
      }
      await rpc("contest_emails_mark", {
        p_id: job.id,
        p_ok: result.ok,
        p_error: result.ok ? null : result.error,
        p_provider_id: result.ok ? result.id : null,
      });
      if (result.ok) sent++;
      else failed++;
      // Resend's rate limit (2 requests per second by default).
      const wait = 1000 / RPS - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
    }
  }
  return { sent, failed };
}

deno.serve(async (req) => {
  const url = new URL(req.url);
  const token = url.searchParams.get("unsubscribe");

  if (token) {
    if (req.method === "GET") {
      const site = (
        (await db("contest_email_settings?select=site_url&id=eq.true")) as {
          site_url: string;
        }[]
      )[0]?.site_url;
      if (!site) return json(404, { error: "no site_url" });
      return Response.redirect(
        `${site}/unsubscribe/contests?token=${encodeURIComponent(token)}`,
        302,
      );
    }
    if (!/^[0-9a-f-]{36}$/i.test(token)) return json(400, { error: "bad token" });
    await rpc("contest_news_unsubscribe", { p_token: token });
    return json(200, { ok: true });
  }

  if (req.method !== "POST") return json(405, { error: "method not allowed" });
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const secret = req.headers.get("x-cron-secret");
  const allowed =
    (!!SERVICE_KEY && bearer === SERVICE_KEY) || (!!secret && secret === (await cronSecret()));
  if (!allowed) return json(401, { error: "unauthorized" });
  // The time of the last run (contest_email_settings.last_run_at), as the
  // other workers keep it. Before 20261129180000_cc_worker_schedule.sql is
  // applied the function is missing: the run goes on without the mark.
  await rpc("contest_emails_mark_run", {}).catch(() => null);
  if (!RESEND_API_KEY) return json(500, { error: "RESEND_API_KEY is not set" });

  try {
    return json(200, await processQueue());
  } catch (e) {
    console.error(e);
    return json(500, { error: String(e) });
  }
});
