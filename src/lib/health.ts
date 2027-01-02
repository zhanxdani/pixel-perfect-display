import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { kickBookingEmails } from "@/lib/booking";
import { kickEsimWorker } from "@/lib/esim";
import { kickPushNotifications } from "@/lib/push";
import { isMissingFunction, rpc } from "@/lib/rpc";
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
  | "contest_emails"
  | "push_notifications";

export type HealthWorkerKey = "booking" | "telegram" | "esim" | "contest" | "push";

export type HealthQueue = {
  key: HealthQueueKey;
  worker: HealthWorkerKey;
  pending: number;
  /**
   * Notices no key is set for (docs/push.md), neither pending nor failed: they
   * wait, or push-notify gave them up in the last 24 hours after five tries.
   * Absent before 20270102120000_cc_health_small.sql.
   */
  no_key?: number;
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
  /**
   * Only guests reported it today: anybody's text, counted for no alert
   * (20261201161000_cc_ops_noise.sql). Absent before that migration.
   */
  guest?: boolean;
};

/**
 * A row of ops_alert_state (R3, 20261130120000_cc_ops_alerts.sql): one per
 * rule — «queue_stuck:<queue>», «queue_failed:<queue>»,
 * «worker_silent:<function>», «esim_paused», «errors_spike», «errors_new»,
 * «files_stuck» (20261222130000_cc_trash_retry.sql).
 * active — the rule fires now.
 */
export type HealthAlert = {
  rule: string;
  active?: boolean;
  announced?: boolean;
  since?: string | null;
  last_sent_at?: string | null;
  last_value?: unknown;
  updated_at?: string | null;
};

export type AdminHealth = {
  generated_at: string;
  migrations: { name: string; applied_at: string; count: number } | null;
  queues: HealthQueue[];
  workers: {
    booking: HealthWorker | null;
    telegram: HealthWorker | null;
    esim: HealthEsimWorker | null;
    contest: HealthWorker | null;
    /** Absent before 20270102120000_cc_health_small.sql. */
    push?: HealthWorker | null;
  } | null;
  /** null: no pg_cron (e2e, SQL tests) or its tables cannot be read. */
  cron: { since: string | null; jobs: HealthCronJob[] } | null;
  errors: {
    total_24h: number;
    /** Without the guests' rows, as «errors_spike» counts. */
    last_10m: number;
    /** The guests' rows among total_24h; absent before 20261201161000_cc_ops_noise.sql. */
    guests_24h?: number;
    top: HealthErrorGroup[];
    hourly: { hour: string; count: number }[];
  } | null;
  /** null until R3's ops_alert_state exists. */
  alerts: HealthAlert[] | null;
};

/** What /api/health answers (src/routes/api.health.ts). */
export type ServerHealth = { release: string; time: string; db: "ok" | "fail" };

/** The thresholds of the cards (docs/health.md, «Цвета»): the numbers of R3's rules (ops_check). */
export const HEALTH_LIMITS = {
  refreshMs: 30_000,
  /** Yellow: a pending row waits this long. */
  pendingWarnSec: 5 * 60,
  /** Red: «queue_stuck» — a pending row waits this long. */
  pendingAlertSec: 15 * 60,
  /** Red: «worker_silent» — work waits this long… */
  workerWaitSec: 5 * 60,
  /** …and the worker has not run for this long. */
  workerSilentSec: 10 * 60,
  /** Red: «errors_spike» — more than this many errors in 10 minutes. */
  errorsSpike10m: 30,
} as const;

/** ok — green, warn — yellow, alert — red, none — no data. */
export type HealthLevel = "ok" | "warn" | "alert" | "none";

const seconds = (from: string | null | undefined, now: string): number | null =>
  from ? Math.max(0, (Date.parse(now) - Date.parse(from)) / 1000) : null;

/** The edge function of each worker: the name in R3's «worker_silent:<function>». */
export const WORKER_FUNCTIONS: Record<HealthWorkerKey, string> = {
  booking: "booking-emails",
  telegram: "telegram-notify",
  esim: "esim-orders",
  contest: "contest-emails",
  push: "push-notify",
};

/** The rules of R3 that fire now (ops_alert_state.active). */
export function activeRules(alerts: HealthAlert[] | null): Set<string> {
  return new Set((alerts ?? []).filter((a) => a.active === true).map((a) => a.rule));
}

/** Why a queue is yellow or red: the keys of ru.admin.health.reasons. */
export type QueueReason =
  | "alertFired"
  | "failedHour"
  | "pendingStuck"
  | "sendingStuck"
  | "workerSilent"
  | "pendingSlow"
  | "failedDay";

/**
 * The worker of a queue is silent — R3's «worker_silent»: the oldest pending
 * row has waited 5 minutes and the worker has not run for 10. An idle worker
 * does not run, so an old last run alone, with fresh work, is no failure.
 */
export function workerSilent(q: HealthQueue, worker: HealthWorker | null, now: string): boolean {
  if ((q.oldest_pending_sec ?? 0) < HEALTH_LIMITS.workerWaitSec) return false;
  const since = seconds(worker?.last_run_at, now);
  return since === null || since >= HEALTH_LIMITS.workerSilentSec;
}

/**
 * The colour of a queue's card and the reasons, worst first. Red when one of
 * R3's rules about it fires, and on the same numbers by itself: ops_check runs
 * every 5 minutes, the page every 30 seconds — and without pg_cron too.
 */
export function queueLevel(
  q: HealthQueue,
  worker: HealthWorker | null,
  now: string,
  active: Set<string> = new Set(),
): { level: HealthLevel; reasons: QueueReason[] } {
  const age = q.oldest_pending_sec ?? 0;
  const red: QueueReason[] = [];
  if (
    active.has(`queue_stuck:${q.key}`) ||
    active.has(`queue_failed:${q.key}`) ||
    active.has(`worker_silent:${WORKER_FUNCTIONS[q.worker]}`)
  ) {
    red.push("alertFired");
  }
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

/**
 * A worker: red when R3's «worker_silent» for it fires; eSIM also when it is
 * paused or orders wait and it has not run for 10 minutes.
 */
export function workerLevel(
  key: HealthWorkerKey,
  data: AdminHealth,
  active: Set<string> = new Set(),
): HealthLevel {
  const w = data.workers?.[key] ?? null;
  if (!w) return "none";
  if (active.has(`worker_silent:${WORKER_FUNCTIONS[key]}`)) return "alert";
  if (key !== "esim") return "ok";
  const esim = data.workers?.esim ?? null;
  if (!esim) return "none";
  if (active.has("esim_paused") || esim.paused_at || esim.paused_reason) return "alert";
  const since = seconds(esim.last_run_at, data.generated_at);
  if (esim.waiting_orders > 0 && (since === null || since >= HEALTH_LIMITS.workerSilentSec)) {
    return "alert";
  }
  return "ok";
}

/** The error log: a spike — red; an error new this day — yellow. */
export function errorsLevel(
  errors: AdminHealth["errors"],
  active: Set<string> = new Set(),
): HealthLevel {
  if (!errors) return "none";
  if (active.has("errors_spike") || errors.last_10m > HEALTH_LIMITS.errorsSpike10m) return "alert";
  // A row only guests reported is anybody's text: shown, but no reason to worry.
  if (errors.top.some((e) => e.is_new && !e.guest)) return "warn";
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

/** R3: a rule fires now — red; none fires — green; no ops_alert_state — no data. */
export function alertsLevel(alerts: HealthAlert[] | null): HealthLevel {
  if (alerts === null) return "none";
  return activeRules(alerts).size ? "alert" : "ok";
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
  push_notifications: kickPushNotifications,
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

/* ---------------- experience events (docs/xp.md, «Уведомления») ---------------- */

/** admin_xp_events_health() (20261207190000_cc_xp_invites_notify.sql). */
export type XpEventsHealth = {
  pending: number;
  retrying: number;
  oldest_pending_at: string | null;
  oldest_pending_sec: number | null;
  delivered_24h: number;
  skipped_24h: number;
  failed_24h: number;
  failed_1h: number;
  last_error: string | null;
  last_error_at: string | null;
  quiet_undelivered: number;
};

/** The job xp-events-deliver runs every 5 minutes: a wait past two runs is yellow, past four red. */
export const XP_EVENTS_LIMITS = { pendingWarnSec: 10 * 60, pendingAlertSec: 20 * 60 } as const;

/**
 * The experience events' queue, asked beside admin_health(): null before the
 * migration, so that the card stays away instead of failing the page.
 */
export function useXpEventsHealth() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["admin", uid, "health", "xp-events"] as const,
    enabled: !!uid,
    queryFn: async (): Promise<XpEventsHealth | null> => {
      try {
        return await rpc<XpEventsHealth>("admin_xp_events_health");
      } catch (e) {
        if (isMissingFunction(e)) return null;
        throw e;
      }
    },
    refetchInterval: HEALTH_LIMITS.refreshMs,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export type XpEventsReason =
  "xpStuck" | "xpFailedHour" | "xpWaiting" | "xpRetrying" | "xpFailedDay";

/** Red: an event waits past four runs, or one failed in the last hour; yellow: retries, a failure today. */
export function xpEventsLevel(h: XpEventsHealth): {
  level: HealthLevel;
  reasons: XpEventsReason[];
} {
  const reasons: XpEventsReason[] = [];
  const wait = h.oldest_pending_sec ?? 0;
  if (wait >= XP_EVENTS_LIMITS.pendingAlertSec) reasons.push("xpStuck");
  if (h.failed_1h > 0) reasons.push("xpFailedHour");
  if (reasons.length) return { level: "alert", reasons };
  if (wait >= XP_EVENTS_LIMITS.pendingWarnSec) reasons.push("xpWaiting");
  if (h.retrying > 0) reasons.push("xpRetrying");
  if (h.failed_24h > 0) reasons.push("xpFailedDay");
  return { level: reasons.length ? "warn" : "ok", reasons };
}

/* ---------------- the apps' notifications (docs/push.md, «Приложение iOS», «Приложение Android») ---------------- */

/** One app's channel of push-notify. */
export type PushChannelHealth = {
  /** What the last run of push-notify said about the channel's key; null — no run yet. */
  configured: boolean | null;
  checked_at: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  last_error_at: string | null;
  devices: number;
  accounts: number;
  pending: number;
  sent_24h: number;
  failed_24h: number;
};

/**
 * admin_push_devices_health(): the iPhones (20261218130000_cc_push_devices.sql)
 * and, since 20261222100000_cc_push_android.sql, the Android phones.
 */
export type PushDevicesHealth = PushChannelHealth & {
  devices_sandbox: number;
  android?: PushChannelHealth;
};

/** Asked beside admin_health(): null before the migration, so that the card stays away. */
export function usePushDevicesHealth() {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  return useQuery({
    queryKey: ["admin", uid, "health", "push-devices"] as const,
    enabled: !!uid,
    queryFn: async (): Promise<PushDevicesHealth | null> => {
      try {
        return await rpc<PushDevicesHealth>("admin_push_devices_health");
      } catch (e) {
        if (isMissingFunction(e)) return null;
        throw e;
      }
    },
    refetchInterval: HEALTH_LIMITS.refreshMs,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: 1,
  });
}

export type PushDevicesReason = "notConfigured" | "noRun" | "refused" | "failedDay";

/**
 * Grey: the key is not set (an optional channel, not a failure) or no run has
 * looked yet. Red: Apple or Google refused our key and nothing has gone
 * through since. Yellow: notifications for the app failed today.
 */
export function pushDevicesLevel(h: PushChannelHealth): {
  level: HealthLevel;
  reasons: PushDevicesReason[];
} {
  if (h.configured === null) return { level: "none", reasons: ["noRun"] };
  if (!h.configured) return { level: "none", reasons: ["notConfigured"] };
  if (h.last_error_at && (!h.last_ok_at || h.last_error_at > h.last_ok_at)) {
    return { level: "alert", reasons: ["refused"] };
  }
  if (h.failed_24h > 0) return { level: "warn", reasons: ["failedDay"] };
  return { level: "ok", reasons: [] };
}
