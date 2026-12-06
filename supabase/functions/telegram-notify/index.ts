// Edge Function telegram-notify: sends the Telegram outbox (docs/telegram.md).
// Started by the site right after a booking changed (telegram_notifications_ping
// lets one run start every 10 s), by telegram-webhook after an action in the
// chat, or by a scheduler with x-cron-secret / the service role key: pg_cron,
// every minute while a queue has work (telegram_notify_kick,
// 20261129180000_cc_worker_schedule.sql).
// Limits: one message per second per chat, at most 25 per second overall.
// 403 (the person blocked the bot) marks the chat blocked and the message
// failed; 429 waits retry_after and tries again later.
//
// Secrets: TELEGRAM_BOT_TOKEN. Optional: TELEGRAM_API_URL (tests),
// TELEGRAM_NOTIFY_TIME_BUDGET_MS.

import { telegramApi } from "../_shared/telegram-api.ts";
import { renderMessage, type TelegramJob } from "./templates.ts";
// Friends and group trips (docs/social.md): their own queue and templates.
import { claimSocial, isSocialJob, renderSocialMessage, type SocialJob } from "./social.ts";
// «Всё для туристов» (docs/shop.md): its own queue and templates.
import { claimShop, isShopJob, renderShopMessage, type ShopJob } from "./shop.ts";
import { removeTrashFiles } from "./trash.ts";
import { claimChat, isChatJob, renderChatMessage, type ChatJob } from "./chat.ts";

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
const BOT_TOKEN = env("TELEGRAM_BOT_TOKEN");
const TIME_BUDGET_MS = Number(env("TELEGRAM_NOTIFY_TIME_BUDGET_MS") || "50000") || 50_000;
const bot = telegramApi(BOT_TOKEN, env("TELEGRAM_API_URL") || undefined);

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

/**
 * The next messages. p_tour_edits: this version renders «Модератор поправил
 * тур» (tour_edited, docs/moderators.md); p_whatsapp_login: «Новый вход
 * через WhatsApp» (docs/whatsapp.md); p_trip_reminders: «Завтра поездка»
 * (docs/kochkor-helper.md); p_seat_free: «Освободилось место» (docs/departures.md);
 * p_trash_warnings: «Удалённый тур скоро сотрётся» (docs/trash.md);
 * p_booking_reminders: «Заявка ждёт ответа» (docs/booking-emails.md);
 * p_tour_moderation: «Тур опубликован» / «Тур не прошёл модерацию»
 * (docs/moderators.md, «Причины отказа»); p_xp_marks: «Турист отметил тур
 * состоявшимся» (docs/xp.md). A database
 * without an argument yet (the migration not applied) answers 404 — then the
 * messages it has, as before.
 */
const CLAIMS: Record<string, unknown>[] = [
  {
    p_limit: 20,
    p_tour_edits: true,
    p_whatsapp_login: true,
    p_trip_reminders: true,
    p_seat_free: true,
    p_trash_warnings: true,
    p_booking_reminders: true,
    p_tour_moderation: true,
    p_xp_marks: true,
  },
  {
    p_limit: 20,
    p_tour_edits: true,
    p_whatsapp_login: true,
    p_trip_reminders: true,
    p_seat_free: true,
    p_trash_warnings: true,
    p_booking_reminders: true,
    p_tour_moderation: true,
  },
  {
    p_limit: 20,
    p_tour_edits: true,
    p_whatsapp_login: true,
    p_trip_reminders: true,
    p_seat_free: true,
    p_trash_warnings: true,
    p_booking_reminders: true,
  },
  {
    p_limit: 20,
    p_tour_edits: true,
    p_whatsapp_login: true,
    p_trip_reminders: true,
    p_seat_free: true,
    p_trash_warnings: true,
  },
  {
    p_limit: 20,
    p_tour_edits: true,
    p_whatsapp_login: true,
    p_trip_reminders: true,
    p_seat_free: true,
  },
  { p_limit: 20, p_tour_edits: true, p_whatsapp_login: true, p_trip_reminders: true },
  { p_limit: 20, p_tour_edits: true, p_whatsapp_login: true },
  { p_limit: 20, p_tour_edits: true },
  { p_limit: 20 },
];
let claimArgs = 0;
async function claim(): Promise<TelegramJob[]> {
  for (;;) {
    try {
      return await rpc<TelegramJob[]>("telegram_notifications_claim", CLAIMS[claimArgs]);
    } catch (e) {
      if (claimArgs >= CLAIMS.length - 1 || !/: 404 /.test(String((e as Error).message))) throw e;
      claimArgs++;
    }
  }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * «Заявка подтверждена» gets the tour's «Что взять с собой» (the booking
 * trigger does not put it into the data): read by the booking, once. A failure
 * only leaves the list out.
 */
async function withPackList(job: TelegramJob): Promise<TelegramJob> {
  if (job.kind !== "booking_accepted" || !job.booking_id || job.data.what_to_bring) return job;
  try {
    const rows = (await db(
      `bookings?select=tour:tours(slug,what_to_bring)&id=eq.${encodeURIComponent(job.booking_id)}`,
    )) as { tour: { slug: string; what_to_bring: string[] | null } | null }[];
    const tour = rows[0]?.tour;
    if (!tour) return job;
    return {
      ...job,
      data: {
        ...job.data,
        tour_slug: job.data.tour_slug ?? tour.slug,
        what_to_bring: (tour.what_to_bring ?? []).slice(0, 8),
      },
    };
  } catch {
    return job;
  }
}

async function run() {
  const deadline = Date.now() + TIME_BUDGET_MS;
  const report = { sent: 0, failed: 0, files: 0, skipped: null as string | null };
  // The trash's files go whatever the bot can do (docs/trash.md).
  report.files = await removeTrashFiles(rpc, SUPABASE_URL, SERVICE_KEY);
  if (!BOT_TOKEN) {
    report.skipped = "no TELEGRAM_BOT_TOKEN";
    return report;
  }
  const lastPerChat = new Map<number, number>();
  while (Date.now() < deadline) {
    const jobs: (TelegramJob | SocialJob | ShopJob | ChatJob)[] = [
      ...(await claim()),
      ...(await claimSocial(rpc)),
      ...(await claimShop(rpc)),
      ...(await claimChat(rpc)),
    ];
    if (!jobs.length) break;
    for (const job of jobs) {
      const waitChat = 1000 - (Date.now() - (lastPerChat.get(job.chat_id) ?? 0));
      if (waitChat > 0) await sleep(waitChat);
      const t0 = Date.now();
      const mark = isSocialJob(job)
        ? "telegram_social_mark"
        : isShopJob(job)
          ? "telegram_shop_mark"
          : isChatJob(job)
            ? "telegram_chat_mark"
            : "telegram_notifications_mark";
      const message = isSocialJob(job)
        ? renderSocialMessage(job)
        : isShopJob(job)
          ? renderShopMessage(job)
          : isChatJob(job)
            ? renderChatMessage(job)
            : renderMessage(await withPackList(job));
      const res = await bot.sendMessage(
        job.chat_id,
        message.text,
        message.reply_markup ? { reply_markup: message.reply_markup } : {},
      );
      lastPerChat.set(job.chat_id, Date.now());
      if (res.ok) {
        await rpc(mark, {
          p_id: job.id,
          p_ok: true,
          p_message_id: res.result.message_id,
        });
        report.sent++;
      } else {
        // The person blocked the bot or the chat is gone: not a failure of the
        // site. public._telegram_recipient_gone reads last_error by the same
        // rule and keeps such rows out of the alerts and off the dashboard's
        // red (20261201161000_cc_ops_noise.sql) — change both together.
        const blocked =
          res.error_code === 403 ||
          (res.error_code === 400 && /chat not found|deactivated/i.test(res.description));
        // A shop's group chat is not a person's: nothing to mark blocked.
        if (blocked && job.chat_id > 0) {
          // A private chat's id is the person's Telegram id.
          await rpc("telegram_chat_state", {
            _telegram_id: job.chat_id,
            _chat_id: job.chat_id,
            _blocked: true,
          }).catch(() => null);
        }
        await rpc(mark, {
          p_id: job.id,
          p_ok: false,
          p_error: `${res.error_code} ${res.description}`.slice(0, 500),
          p_final: blocked,
        });
        report.failed++;
        if (res.error_code === 429) await sleep(Math.min((res.retry_after ?? 1) * 1000, 10_000));
      }
      const wait = 40 - (Date.now() - t0);
      if (wait > 0) await sleep(wait);
    }
  }
  return report;
}

async function cronSecret(): Promise<string | null> {
  const rows = (await db("telegram_settings?select=cron_secret&id=eq.true")) as {
    cron_secret: string;
  }[];
  return rows[0]?.cron_secret ?? null;
}

async function visitorMayRun(req: Request, bearer: string): Promise<boolean | null> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/telegram_notifications_ping`, {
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
    await rpc("telegram_mark_run");
  } else {
    const may = bearer ? await visitorMayRun(req, bearer) : null;
    if (may === null) return json(401, { error: "unauthorized" });
    if (!may) return json(200, { skipped: true });
  }
  const work = run().catch((e: unknown) => {
    console.error(
      `[telegram-notify] run failed: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`,
    );
    return null;
  });
  const edge = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
    .EdgeRuntime;
  if (!trusted && edge?.waitUntil) {
    edge.waitUntil(work);
    return json(202, { started: true });
  }
  const report = await work;
  return report ? json(200, report) : json(500, { error: "run failed" });
});
