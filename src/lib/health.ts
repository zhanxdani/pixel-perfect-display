import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { kickBookingEmails } from "@/lib/booking";
import { kickEsimWorker } from "@/lib/esim";
import { rpc } from "@/lib/rpc";
import { kickChatNotifications, kickTelegramNotifications } from "@/lib/telegram";

/*
 * The «System health» dashboard of /admin/health (docs/health.md): the
 * outboxes, the workers, pg_cron, the error log, the alerts and the build, in
 * one answer of admin_health() (assert_admin) plus /api/health for the build
 * the server runs. The page asks again every 30 seconds while it is visible.
 */

export type HealthQueueKey =
  | "booking_emails"
  | "telegram_notifications"
  | "telegram_social_notifications"
  | "telegram_shop_notifications"
  | "telegram_chat_notifications"
  | "esim_emails"
  | "contest_emails";

export type HealthWorkerKey = "booking" | "telegram" | "esim" | "contest";

export type HealthQueue = {
  key: HealthQueueKey;
  worker: HealthWorkerKey;
  pending: number;
  sending: number;
  /** Sending for 15 minutes: the worker died mid-run; the next claim takes them back. */
  stuck: number;
  /** Failed rows created in the last 24 hours / hour (rows keep no time of failure). */
  failed_24h: number;
  failed_1h: number;
  oldest_pending_at: string | null;
  oldest_pending_sec: number | null;
  last_error: string | null;
  last_error_at: string | null;
};

export type HealthWorker = { last_run_at: string | null };

export type HealthEsimWorker = HealthWorker & {
  paused_at: string | null;
  paused_reason: string | null;
  waiting_orders: number;
};

export type HealthCronJob = {
  name: string;
  schedule: string;
  active: boolean;
  last_start: string | null;
  last_end: string | null;
  last_status: string | null;
  last_message: string | null;
  /** Runs and failures among the last 1000 runs of all jobs. */
  runs: number;
  failed: number;
};

export type HealthErrorGroup = {
  fingerprint: string;
  count: number;
  last_at: string;
  message: string;
  path: string | null;
  source: string;
  /** Not seen in the 7 days before these 24 hours. */
  is_new: boolean;
};

/** A row of ops_alert_state (R3) as it is: its columns are not assumed. */
export type HealthAlert = Record<string, unknown>;

export type AdminHealth = {
  generated_at: string;
  migrations: { name: string; applied_at: string; count: number } | null;
  queues: HealthQueue[];
  workers: {
    booking: HealthWorker | null;
    telegram: HealthWorker | null;
    esim: HealthEsimWorker | null;
    contest: HealthWorker | null;
  } | null;
  /** null: no pg_cron (e2e, SQL tests) or its tables cannot be read. */
  cron: { since: string | null; jobs: HealthCronJob[] } | null;
  errors: {
    total_24h: number;
    last_10m: number;
    top: HealthErrorGroup[];
    hourly: { hour: string; count: number }[];
  } | null;
  /** null until R3's ops_alert_state exists. */
  alerts: HealthAlert[] | null;
};

/** What /api/health answers (src/routes/api.health.ts). */
export type ServerHealth = { release: string; time: string; db: "ok" | "fail" };

/** The thresholds of the cards (docs/health.md, «Цвета»). R3 alerts on the same numbers. */
export const HEALTH_LIMITS = {
  refreshMs: 30_000,
  /** Yellow: a pending row waits this long. */
  pendingWarnSec: 5 * 60,
  /** Red: R3's «очередь стоит». */
  pendingAlertSec: 15 * 60,
  /** Red: R3's «воркер молчит» — work waits and the worker has not run for this long. */
  workerSilentSec: 10 * 60,
  /** Red: R3's «всплеск ошибок» — this many errors in 10 minutes. */
  errorsSpike10m: 30,
} as const;

/** ok — green, warn — yellow, alert — red, none — no data. */
export type HealthLevel = "ok" | "warn" | "alert" | "none";

const seconds = (from: string | null | undefined, now: string): number | null =>
  from ? Math.max(0, (Date.parse(now) - Date.parse(from)) / 1000) : null;

/** Why a queue is yellow or red: the keys of ru.admin.health.reasons. */
export type QueueReason =
  "failedHour" | "pendingStuck" | "sendingStuck" | "workerSilent" | "pendingSlow" | "failedDay";

/**
 * The worker of a queue is silent: its oldest pending row waits longer than
 * workerSilentSec and the worker has not run since that row arrived. Measured
 * from the row, not from the last run alone: an idle worker does not run, so
 * an old last run with fresh work is normal for the first minute.
 */
export function workerSilent(q: HealthQueue, worker: HealthWorker | null, now: string): boolean {
  if (q.oldest_pending_at === null || (q.oldest_pending_sec ?? 0) < HEALTH_LIMITS.workerSilentSec) {
    return false;
  }
  const last = worker?.last_run_at ?? null;
  return last === null || Date.parse(last) < Date.parse(q.oldest_pending_at);
}

/** The colour of a queue's card and the reasons, worst first. */
export function queueLevel(
  q: HealthQueue,
  worker: HealthWorker | null,
  now: string,
): { level: HealthLevel; reasons: QueueReason[] } {
  const age = q.oldest_pending_sec ?? 0;
  const red: QueueReason[] = [];
  if (q.failed_1h > 0) red.push("failedHour");
  if (age >= HEALTH_LIMITS.pendingAlertSec) red.push("pendingStuck");
  if (q.stuck > 0) red.push("sendingStuck");
  if (workerSilent(q, worker, now)) red.push("workerSilent");
  const yellow: QueueReason[] = [];
  if (age >= HEALTH_LIMITS.pendingWarnSec && age < HEALTH_LIMITS.pendingAlertSec) {
    yellow.push("pendingSlow");
  }
  if (q.failed_24h > q.failed_1h) yellow.push("failedDay");
  if (red.length) return { level: "alert", reasons: [...red, ...yellow] };
  if (yellow.length) return { level: "warn", reasons: yellow };
  return { level: "ok", reasons: [] };
}

/** eSIM: paused — red; orders wait and the worker has not run for 10 minutes — red. */
export function esimLevel(w: HealthEsimWorker | null, now: string): HealthLevel {
  if (!w) return "none";
  if (w.paused_at || w.paused_reason) return "alert";
  const since = seconds(w.last_run_at, now);
  if (w.waiting_orders > 0 && (since === null || since >= HEALTH_LIMITS.workerSilentSec)) {
    return "alert";
  }
  return "ok";
}

/** The error log: a spike — red; an error new this day — yellow. */
export function errorsLevel(errors: AdminHealth["errors"]): HealthLevel {
  if (!errors) return "none";
  if (errors.last_10m > HEALTH_LIMITS.errorsSpike10m) return "alert";
  if (errors.top.some((e) => e.is_new)) return "warn";
  return "ok";
}

/** pg_cron: a job whose latest run failed — red; null — no data. */
export function cronLevel(cron: AdminHealth["cron"]): HealthLevel {
  if (!cron) return "none";
  if (cron.jobs.some((j) => j.active && j.last_status === "failed")) return "alert";
  return "ok";
}

/** The build: this tab against the server. A different one — an old tab (yellow). */
export function releaseLevel(tab: string, server: ServerHealth | undefined): HealthLevel {
  if (!server) return "none";
  if (server.db !== "ok") return "alert";
  return server.release === tab ? "ok" : "warn";
}

/** R3's alerts: a row sent within the hour — red; rows present — yellow. */
export function alertsLevel(alerts: HealthAlert[] | null, now: string): HealthLevel {
  if (alerts === null) return "none";
  const recent = alerts.some((a) => {
    const sent = typeof a["last_sent_at"] === "string" ? a["last_sent_at"] : null;
    const age = seconds(sent, now);
    return age !== null && age < 3600;
  });
  if (recent) return "alert";
  return alerts.length ? "warn" : "ok";
}

/** The worst of several levels; «none» counts only when nothing else is known. */
export function worst(levels: HealthLevel[]): HealthLevel {
  for (const l of ["alert", "warn", "ok"] as const) if (levels.includes(l)) return l;
  return "none";
}

/**
 * «Запустить сейчас»: the site's own starters (src/lib/). contest-emails has
 * none — it takes only pg_cron's secret or the service key, so its queue runs
 * on the schedule (contest_emails_kick) alone.
 */
export const QUEUE_KICKS: Record<HealthQueueKey, (() => void) | null> = {
  booking_emails: kickBookingEmails,
  telegram_notifications: kickTelegramNotifications,
  telegram_social_notifications: kickTelegramNotifications,
  telegram_shop_notifications: kickTelegramNotifications,
  telegram_chat_notifications: kickChatNotifications,
  esim_emails: kickEsimWorker,
  contest_emails: null,
};

export const adminHealthKey = (uid: string | null) => ["admin", uid, "health"] as const;

/** admin_health(), again every 30 s while the tab is visible. */
export function useAdminHealth() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: adminHealthKey(uid),
    enabled: !!uid,
    queryFn: () => rpc<AdminHealth>("admin_health"),
    refetchInterval: HEALTH_LIMITS.refreshMs,
    // A hidden tab does not ask (react-query's default, said aloud).
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

/** /api/health: the build the server runs and whether it reaches the database. */
export function useServerHealth() {
  return useQuery({
    queryKey: ["api-health"] as const,
    queryFn: async (): Promise<ServerHealth> => {
      // 503 still carries the body: the database does not answer.
      const res = await fetch("/api/health", { cache: "no-store" });
      const body = (await res.json()) as ServerHealth;
      if (typeof body?.release !== "string") throw new Error(`api/health: ${res.status}`);
      return body;
    },
    refetchInterval: HEALTH_LIMITS.refreshMs,
    refetchIntervalInBackground: false,
    retry: 1,
  });
}

/** The function is missing: the migration is not applied yet (PostgREST PGRST202, Postgres 42883). */
export function isMissingFunction(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "PGRST202" || code === "42883";
}
