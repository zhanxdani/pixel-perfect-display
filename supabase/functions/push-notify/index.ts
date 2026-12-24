// Edge Function push-notify: sends the notifications' outbox (docs/push.md) to
// the browsers (Web Push), to the iOS app (APNs) and to the Android app (Firebase).
// Started by the site right after an event (push_notifications_ping lets one
// run start every 10 s, none while the flag web_push is off), or by pg_cron
// with x-cron-secret / the service role key every minute while the outbox has
// work (push_notify_kick, 20261202110000_cc_web_push.sql).
//
// Browsers. Each notification goes to every browser of its account: the Web
// Push protocol (RFC 8030), the message encrypted with aes128gcm (RFC 8291)
// and signed with VAPID (RFC 8292) by @block65/webcrypto-web-push — Web Crypto
// only, the same in Deno and in Node (the e2e stand runs this file in Node).
// The push service's answer decides about the browser
// (push_subscription_report): 404 / 410 — the subscription is gone, removed;
// five failures in a row — removed too.
//
// The iOS app. A row queued for «ios» also goes to every device of the account
// (push_devices, 20261218130000_cc_push_devices.sql) through Apple
// (_shared/apns.ts): the same text, a route for the app, a thread per chat.
// Apple's answer decides about the device (push_device_report): 410 or a token
// it does not know — removed. Without the APNs secrets the devices are passed
// by and the run says «not configured» (push_apns_report → /admin/health).
//
// The Android app. The same for a row queued for «android» (20261222100000_
// cc_push_android.sql), through Google (_shared/fcm.ts, push_fcm_report).
//
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (docs/push.md, «Ключи»);
// APNS_KEY_P8, APNS_KEY_ID, APNS_TEAM_ID (docs/push.md, «Ключ APNs»);
// FCM_SERVICE_ACCOUNT (docs/push.md, «Ключ Firebase»).
// Optional: VAPID_SUBJECT (mailto:support@tourricon.com), APNS_TOPIC
// (com.tourricon.app), PUSH_NOTIFY_TIME_BUDGET_MS.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { buildPushPayload } from "npm:@block65/webcrypto-web-push@2.0.0";
import {
  apnsAuth,
  apnsConfig,
  apnsVerdict,
  buildApnsRequest,
  sendApns,
  type ApnsAnswer,
  type ApnsMessage,
  type ApnsVerdict,
} from "../_shared/apns.ts";
import {
  FcmKeyError,
  buildFcmRequest,
  fcmAuth,
  fcmConfig,
  fcmVerdict,
  sendFcm,
} from "../_shared/fcm.ts";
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
/** null — the secrets are not set: the devices are passed by. */
const APNS = apnsConfig(env);
const apnsToken = APNS ? apnsAuth(APNS) : null;
const FCM = fcmConfig(env);
const TIME_BUDGET_MS = Number(env("PUSH_NOTIFY_TIME_BUDGET_MS") || "50000") || 50_000;
/** How long a push service may take to answer one request. */
const SEND_TIMEOUT_MS = 10_000;
const fcmToken = FCM ? fcmAuth(FCM, SEND_TIMEOUT_MS) : null;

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
type Phone = { id: string; token: string; lang: string };
/** An iPhone, and which of Apple's servers knows it. */
type Device = Phone & { environment: string };
/**
 * devices — since 20261218130000_cc_push_devices.sql, android — since
 * 20261222100000_cc_push_android.sql; none on a database without them.
 */
type ClaimedJob = PushJob & {
  subscriptions: Subscription[];
  devices?: Device[];
  android?: Phone[];
};

/**
 * The next notifications. p_hotels: this version writes hotel_request_status
 * (docs/hotels.md); a database without the argument yet answers 404 — then the
 * notifications it has, as before.
 */
let hotels = true;
async function claim(): Promise<ClaimedJob[]> {
  if (hotels) {
    try {
      return await rpc<ClaimedJob[]>("push_notifications_claim", { p_limit: 20, p_hotels: true });
    } catch (e) {
      if (!/: 404 /.test(String((e as Error).message))) throw e;
      hotels = false;
    }
  }
  return rpc<ClaimedJob[]>("push_notifications_claim", { p_limit: 20 });
}

/** How long a push service keeps a notification for a browser that is offline. */
const TTL: Record<PushJob["kind"], number> = {
  booking_new: 24 * 3600,
  booking_accepted: 24 * 3600,
  booking_rejected: 24 * 3600,
  booking_cancelled: 24 * 3600,
  hotel_request_status: 24 * 3600,
  chat_message: 6 * 3600,
  trip_reminder: 12 * 3600,
  seat_free: 6 * 3600,
  test: 600,
  xp: 24 * 3600,
};

const urgent = (kind: PushJob["kind"]) =>
  kind === "chat_message" || kind === "hotel_request_status" || kind.startsWith("booking_");

/** The notification for one phone, in its language. */
function messageFor(job: ClaimedJob, phone: Phone): ApnsMessage {
  const text = renderPush(job, asLang(phone.lang));
  return {
    id: job.id,
    kind: job.kind,
    title: text.title,
    body: text.body,
    path: text.path,
    data: job.data ?? {},
    ttl: TTL[job.kind] ?? 3600,
    urgent: urgent(job.kind),
  };
}

/** The phones of one app: who takes their notifications, and what this run has learnt about our key there. */
type PhoneChannel = {
  name: "apns" | "fcm";
  phones(job: ClaimedJob): Phone[];
  send(job: ClaimedJob, phone: Phone): Promise<ApnsAnswer>;
  verdict(status: number, reason: string | null): ApnsVerdict;
  /** Nothing was sent, and it passes: the notification waits for the next run. */
  passes(failure: unknown): boolean;
  /** Set: nothing more is sent there in this run — no key, it was refused, or Google gives no token now. */
  down: string | null;
  /** It is down for a while only. */
  waits: boolean;
  refused: string | null;
  ok: boolean;
};

const phoneChannels = (): PhoneChannel[] => [
  {
    name: "apns",
    phones: (job) => job.devices ?? [],
    send: async (job, phone) =>
      sendApns(
        buildApnsRequest(
          APNS!,
          await apnsToken!(),
          phone as Device,
          messageFor(job, phone),
          Date.now() / 1000,
        ),
        SEND_TIMEOUT_MS,
      ),
    verdict: apnsVerdict,
    // Apple's token is made here, of the key alone.
    passes: () => false,
    down: APNS ? null : "apns not configured",
    waits: false,
    refused: null,
    ok: false,
  },
  {
    name: "fcm",
    phones: (job) => job.android ?? [],
    send: async (job, phone) =>
      sendFcm(
        buildFcmRequest(FCM!, await fcmToken!(), phone, messageFor(job, phone)),
        SEND_TIMEOUT_MS,
      ),
    verdict: fcmVerdict,
    passes: (failure) => !(failure instanceof FcmKeyError),
    down: FCM ? null : "fcm not configured",
    waits: false,
    refused: null,
    ok: false,
  },
];

/** One phone: the answer of Apple or Google, and what it means. */
async function sendToPhone(channel: PhoneChannel, job: ClaimedJob, phone: Phone) {
  try {
    const answer = await channel.send(job, phone);
    return { ...answer, verdict: channel.verdict(answer.status, answer.reason) };
  } catch (e) {
    // The key does not parse or gives no token: nothing was sent.
    const error = `${channel.name}: ${String(e instanceof Error ? e.message : e).slice(0, 180)}`;
    const verdict = channel.passes(e) ? ("later" as const) : ("provider" as const);
    return { status: 0, reason: null, error, verdict };
  }
}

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
          urgency: urgent(job.kind) ? "high" : "normal",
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

/** What the run learnt about the keys, for /admin/health; a database without the migration has no such function. */
async function reportKeys(channels: PhoneChannel[]) {
  for (const { name, ok, refused } of channels) {
    try {
      await rpc(`push_${name}_report`, {
        p_configured: !!(name === "apns" ? APNS : FCM),
        p_ok: ok,
        p_error: refused,
      });
    } catch {
      // Before its migration: nothing to tell.
    }
  }
}

async function run() {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const report = {
    sent: 0,
    failed: 0,
    browsers: 0,
    devices: 0,
    removed: 0,
    apns: APNS ? "ok" : "not configured",
    fcm: FCM ? "ok" : "not configured",
    skipped: null as string | null,
  };
  const web = !!VAPID.publicKey && !!VAPID.privateKey;
  const channels = phoneChannels();
  if (!web && !APNS && !FCM) {
    // The outbox keeps the notifications; they go once the keys are set.
    report.skipped = "no VAPID keys";
    await reportKeys(channels);
    return report;
  }
  while (Date.now() < deadline) {
    const jobs = await claim();
    if (!jobs.length) break;
    for (const job of jobs) {
      let delivered = 0;
      let left = 0;
      let lastError: string | null = null;
      for (const sub of job.subscriptions ?? []) {
        if (!web) {
          // Waits for the keys, as the whole outbox does without them.
          left++;
          lastError = "no VAPID keys";
          continue;
        }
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
      let phones = 0;
      for (const channel of channels) {
        for (const phone of channel.phones(job)) {
          phones++;
          if (channel.down) {
            // Not the phone's fault. Without a key a retry would change nothing: passed by.
            if (channel.waits) left++;
            lastError ??= channel.down;
            continue;
          }
          const answer = await sendToPhone(channel, job, phone);
          if (answer.verdict === "provider" || answer.verdict === "later") {
            // Our key, team or project is refused, or Google gives no token for a
            // moment: no more requests there in this run.
            channel.down = answer.error ?? `${channel.name} refused`;
            channel.waits = answer.verdict === "later";
            if (channel.waits) left++;
            else channel.refused = channel.down;
            report[channel.name] = channel.down;
            lastError = channel.down;
            continue;
          }
          const verdict = await rpc<string>("push_device_report", {
            p_id: phone.id,
            p_status: answer.status,
            p_reason: answer.reason,
          });
          report.devices++;
          if (verdict === "ok") {
            delivered++;
            channel.ok = true;
          } else if (verdict === "gone") report.removed++;
          else left++;
          if (answer.error) lastError = answer.error;
          // The phone is let go, yet the app and our key may be of two projects: the card says so.
          if (answer.reason === "SENDER_ID_MISMATCH") channel.refused = answer.error;
        }
      }
      if (delivered > 0) {
        await rpc("push_notifications_mark", { p_id: job.id, p_ok: true });
        report.sent++;
      } else {
        // Nowhere left to send: nothing more to try. Otherwise again on the next run (up to 5 times).
        await rpc("push_notifications_mark", {
          p_id: job.id,
          p_ok: false,
          p_error:
            left > 0 ? lastError : phones ? (lastError ?? "no devices left") : "no browsers left",
          p_final: left === 0,
        });
        report.failed++;
      }
    }
  }
  await reportKeys(channels);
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
