// Edge Function push-notify: sends the browser notifications' outbox (docs/push.md).
// Started by the site right after an event (push_notifications_ping lets one
// run start every 10 s, none while the flag web_push is off), or by pg_cron
// with x-cron-secret / the service role key every minute while the outbox has
// work (push_notify_kick, 20261202110000_cc_web_push.sql).
//
// Each notification goes to every browser of its account: the Web Push
// protocol (RFC 8030), the message encrypted with aes128gcm (RFC 8291) and
// signed with VAPID (RFC 8292) by @block65/webcrypto-web-push — Web Crypto
// only, the same in Deno and in Node (the e2e stand runs this file in Node).
// The push service's answer decides about the browser
// (push_subscription_report): 404 / 410 — the subscription is gone, removed;
// five failures in a row — removed too.
//
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (docs/push.md, «Ключи»).
// Optional: VAPID_SUBJECT (mailto:support@tourricon.com), PUSH_NOTIFY_TIME_BUDGET_MS.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { buildPushPayload } from "npm:@block65/webcrypto-web-push@2.0.0";
import { asLang, renderPush, type PushJob } from "./templates.ts";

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
const VAPID = {
  subject: env("VAPID_SUBJECT") || "mailto:support@tourricon.com",
  publicKey: env("VAPID_PUBLIC_KEY"),
  privateKey: env("VAPID_PRIVATE_KEY"),
};
const TIME_BUDGET_MS = Number(env("PUSH_NOTIFY_TIME_BUDGET_MS") || "50000") || 50_000;
/** How long a push service may take to answer one request. */
const SEND_TIMEOUT_MS = 10_000;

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

type Subscription = { id: string; endpoint: string; p256dh: string; auth: string; lang: string };
type ClaimedJob = PushJob & { subscriptions: Subscription[] };

/** How long a push service keeps a notification for a browser that is offline. */
const TTL: Record<PushJob["kind"], number> = {
  booking_accepted: 24 * 3600,
  booking_rejected: 24 * 3600,
  booking_cancelled: 24 * 3600,
  chat_message: 6 * 3600,
  trip_reminder: 12 * 3600,
  seat_free: 6 * 3600,
  test: 600,
  xp: 24 * 3600,
};

/** One browser: the push service's status, 0 when it did not answer. */
async function sendTo(
  job: ClaimedJob,
  sub: Subscription,
): Promise<{ status: number; error: string | null }> {
  try {
    const message = renderPush(job, asLang(sub.lang));
    const payload = await buildPushPayload(
      {
        data: message,
        options: {
          ttl: TTL[job.kind] ?? 3600,
          urgency:
            job.kind === "chat_message" || job.kind.startsWith("booking_") ? "high" : "normal",
        },
      },
      {
        endpoint: sub.endpoint,
        expirationTime: null,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      },
      VAPID,
    );
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: payload.headers,
      body: payload.body,
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    const ok = res.status >= 200 && res.status < 300;
    const error = ok
      ? null
      : `${res.status} ${(await res.text().catch(() => "")).slice(0, 200)}`.trim();
    if (ok) await res.body?.cancel().catch(() => {});
    return { status: res.status, error };
  } catch (e) {
    return { status: 0, error: String(e instanceof Error ? e.message : e).slice(0, 200) };
  }
}

async function run() {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const report = { sent: 0, failed: 0, browsers: 0, removed: 0, skipped: null as string | null };
  if (!VAPID.publicKey || !VAPID.privateKey) {
    // The outbox keeps the notifications; they go once the keys are set.
    report.skipped = "no VAPID keys";
    return report;
  }
  while (Date.now() < deadline) {
    const jobs = await rpc<ClaimedJob[]>("push_notifications_claim", { p_limit: 20 });
    if (!jobs.length) break;
    for (const job of jobs) {
      let delivered = 0;
      let left = 0;
      let lastError: string | null = null;
      for (const sub of job.subscriptions ?? []) {
        const { status, error } = await sendTo(job, sub);
        const verdict = await rpc<string>("push_subscription_report", {
          p_id: sub.id,
          p_status: status,
        });
        report.browsers++;
        if (verdict === "ok") delivered++;
        else if (verdict === "gone") report.removed++;
        else left++;
        if (error) lastError = error;
      }
      if (delivered > 0) {
        await rpc("push_notifications_mark", { p_id: job.id, p_ok: true });
        report.sent++;
      } else {
        // No browser left: nothing more to try. Otherwise again on the next run (up to 5 times).
        await rpc("push_notifications_mark", {
          p_id: job.id,
          p_ok: false,
          p_error: left > 0 ? lastError : "no browsers left",
          p_final: left === 0,
        });
        report.failed++;
      }
    }
  }
  return report;
}

async function cronSecret(): Promise<string | null> {
  const rows = (await db("push_settings?select=cron_secret&id=eq.true")) as {
    cron_secret: string;
  }[];
  return rows[0]?.cron_secret ?? null;
}

/** A signed-in visitor's page asks for a run: true — run, false — not now, null — not signed in. */
async function visitorMayRun(req: Request, bearer: string): Promise<boolean | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/push_notifications_ping`, {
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
    await rpc("push_mark_run");
  } else {
    const may = bearer ? await visitorMayRun(req, bearer) : null;
    if (may === null) return json(401, { error: "unauthorized" });
    if (!may) return json(200, { skipped: true });
  }
  const work = run().catch((e: unknown) => {
    console.error(
      `[push-notify] run failed: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`,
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
