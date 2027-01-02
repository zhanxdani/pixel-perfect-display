import { createFileRoute } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Play, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AdminPageHeader, Tag, table, TableMessage } from "@/components/admin/AdminUi";
import { TrendChart, type TrendPoint } from "@/components/charts/TrendChart";
import { ErrorBlock } from "@/components/LoadingBlock";
import { StatsSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import {
  activeRules,
  alertsLevel,
  cronLevel,
  errorsLevel,
  QUEUE_KICKS,
  pushDevicesLevel,
  queueLevel,
  releaseLevel,
  useAdminHealth,
  useServerHealth,
  usePushDevicesHealth,
  useXpEventsHealth,
  workerLevel,
  xpEventsLevel,
  type AdminHealth,
  type HealthAlert,
  type HealthLevel,
  type HealthQueue,
  type HealthWorker,
  type HealthWorkerKey,
  type PushChannelHealth,
  type PushDevicesReason,
} from "@/lib/health";
import { RELEASE } from "@/lib/release";
import { isMissingFunction } from "@/lib/rpc";
import { staffHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.health;

export const Route = createFileRoute("/admin/health")({
  head: staffHead((s) => `${s.admin.health.title} — Tourricon`),
  component: HealthPage,
});

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

const num = new Intl.NumberFormat("ru-RU");
const clock = new Intl.DateTimeFormat("ru-RU", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Asia/Bishkek",
});
const dateTime = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Bishkek",
});
const hourOf = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", timeZone: "Asia/Bishkek" });

/** «5 мин назад» from the database's now. */
function ago(at: string | null | undefined, now: string): string {
  if (!at) return t.noData;
  const sec = Math.max(0, (Date.parse(now) - Date.parse(at)) / 1000);
  if (sec < 60) return t.ago.now;
  if (sec < 3600) return fill(t.ago.min, { n: Math.floor(sec / 60) });
  if (sec < 86_400) return fill(t.ago.hour, { n: Math.floor(sec / 3600) });
  return fill(t.ago.day, { n: Math.floor(sec / 86_400) });
}

/** «12 мин», «1 ч 5 мин». */
function age(sec: number | null): string {
  if (sec === null) return "—";
  if (sec < 60) return fill(t.age.sec, { n: Math.floor(sec) });
  if (sec < 3600) return fill(t.age.min, { n: Math.floor(sec / 60) });
  if (sec < 86_400) {
    return fill(t.age.hour, { n: Math.floor(sec / 3600), m: Math.floor((sec % 3600) / 60) });
  }
  return fill(t.age.day, { n: Math.floor(sec / 86_400) });
}

const LEVEL_TONE = {
  ok: "success",
  warn: "warning",
  alert: "destructive",
  none: "muted",
} as const satisfies Record<HealthLevel, "success" | "warning" | "destructive" | "muted">;

const LEVEL_CARD: Record<HealthLevel, string> = {
  ok: "border-success/40 bg-success/5",
  warn: "border-warning/50 bg-warning/8",
  alert: "border-destructive/50 bg-destructive/6",
  none: "border-border bg-card",
};

/**
 * /admin/health (docs/health.md): what used to be SQL in roadmap.md. Admins
 * only (src/lib/staff.ts; admin_health() checks it too). Every block that has
 * no data yet says so; the page itself never fails on a missing part.
 */
function HealthPage() {
  const health = useAdminHealth();
  const server = useServerHealth();
  const data = health.data;

  return (
    <div>
      <AdminPageHeader title={t.title}>
        <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
          {health.dataUpdatedAt ? (
            <span data-testid="health-updated">
              {fill(t.updated, { time: clock.format(health.dataUpdatedAt) })}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => {
              void health.refetch();
              void server.refetch();
            }}
            className="inline-flex h-11 lg:h-9 items-center gap-1.5 rounded-[10px] border border-input bg-card px-3 text-[13px] font-semibold text-foreground transition-colors duration-150 hover:bg-muted"
          >
            <RefreshCw
              className={cn("h-4 w-4", health.isFetching && "animate-spin")}
              aria-hidden="true"
            />
            {t.refresh}
          </button>
        </div>
      </AdminPageHeader>
      <p className="mb-5 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>

      {health.isPending ? (
        <StatsSkeleton count={4} />
      ) : health.isError && !data ? (
        isMissingFunction(health.error) ? (
          <p
            className="rounded-[12px] border border-warning/50 bg-warning/8 p-4 text-[14px] text-foreground"
            data-testid="health-not-applied"
          >
            {t.notApplied}
          </p>
        ) : (
          <ErrorBlock onRetry={() => void health.refetch()} />
        )
      ) : data ? (
        <div className="flex flex-col gap-8">
          <Summary data={data} server={server.data} />
          <Queues data={data} onKicked={() => void health.refetch()} />
          <Workers data={data} />
          <Cron data={data} />
          <Errors data={data} />
          <Alerts data={data} />
        </div>
      ) : null}
    </div>
  );
}

/* ---------------- building blocks ---------------- */

function Card({
  title,
  level,
  testId,
  children,
  className,
}: {
  title: ReactNode;
  level: HealthLevel;
  testId: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex flex-col gap-2 rounded-[12px] border p-4 shadow-[var(--shadow-card)]",
        LEVEL_CARD[level],
        className,
      )}
      data-testid={testId}
      data-level={level}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-[15px] font-semibold leading-snug text-foreground">{title}</h3>
        <Tag tone={LEVEL_TONE[level]}>{t.level[level]}</Tag>
      </div>
      {children}
    </section>
  );
}

function Line({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p className="text-[13px] leading-snug text-muted-foreground" data-testid={testId}>
      {children}
    </p>
  );
}

function SectionTitle({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="mb-3 text-[18px] font-bold text-foreground">
      {children}
    </h2>
  );
}

/* ---------------- the summary ---------------- */

function Summary({
  data,
  server,
}: {
  data: AdminHealth;
  server: ReturnType<typeof useServerHealth>["data"];
}) {
  const release = releaseLevel(RELEASE, server);
  const errors = data.errors;
  const alerts = data.alerts;
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card title={t.summary.release} level={release} testId="health-release">
        <Line>{fill(t.summary.releaseTab, { tab: RELEASE })}</Line>
        <Line>{fill(t.summary.releaseServer, { server: server?.release ?? t.noData })}</Line>
        {server && server.db !== "ok" ? <Line>{t.summary.dbFail}</Line> : null}
        {release === "warn" ? (
          <>
            <Line>{t.summary.releaseOld}</Line>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="self-start text-[13px] font-semibold text-primary underline-offset-2 hover:underline"
            >
              {t.summary.reload}
            </button>
          </>
        ) : null}
      </Card>

      <Card
        title={t.summary.migrations}
        level={data.migrations ? "ok" : "none"}
        testId="health-migrations"
      >
        {data.migrations ? (
          <>
            <p className="break-all font-mono text-[13px] text-foreground">
              {data.migrations.name}
            </p>
            <Line>
              {dateTime.format(new Date(data.migrations.applied_at))} ·{" "}
              {fill(t.summary.migrationsCount, { n: data.migrations.count })}
            </Line>
          </>
        ) : (
          <Line>{t.summary.migrationsNone}</Line>
        )}
      </Card>

      <Card
        title={t.summary.errors}
        level={errorsLevel(errors, activeRules(alerts))}
        testId="health-errors-summary"
      >
        {errors ? (
          <>
            <p className="text-[22px] font-bold tabular-nums text-foreground">
              {num.format(errors.total_24h)}
            </p>
            <Line>{fill(t.summary.errors10m, { n: num.format(errors.last_10m) })}</Line>
          </>
        ) : (
          <Line>{t.noData}</Line>
        )}
      </Card>

      <Card title={t.summary.alerts} level={alertsLevel(alerts)} testId="health-alerts-summary">
        {alerts === null ? (
          <Line>{t.summary.alertsNone}</Line>
        ) : (
          <Line>{fill(t.summary.alertsCount, { n: activeRules(alerts).size })}</Line>
        )}
      </Card>
    </div>
  );
}

/* ---------------- the queues ---------------- */

function workerOf(data: AdminHealth, key: HealthWorkerKey): HealthWorker | null {
  return data.workers?.[key] ?? null;
}

function Queues({ data, onKicked }: { data: AdminHealth; onKicked: () => void }) {
  const active = activeRules(data.alerts);
  return (
    <section aria-labelledby="health-queues">
      <SectionTitle id="health-queues">{t.queues.title}</SectionTitle>
      {data.queues.length === 0 ? (
        <Line>{t.noData}</Line>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.queues.map((q) => (
            <QueueCard
              key={q.key}
              q={q}
              worker={workerOf(data, q.worker)}
              now={data.generated_at}
              active={active}
              onKicked={onKicked}
            />
          ))}
          <XpEventsCard now={data.generated_at} />
          <PushDevicesCards now={data.generated_at} />
        </div>
      )}
    </section>
  );
}

function QueueCard({
  q,
  worker,
  now,
  active,
  onKicked,
}: {
  q: HealthQueue;
  worker: HealthWorker | null;
  now: string;
  active: Set<string>;
  onKicked: () => void;
}) {
  const { level, reasons } = queueLevel(q, worker, now, active);
  const kick = QUEUE_KICKS[q.key];
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const qc = useQueryClient();
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const run = () => {
    if (!kick) return;
    kick();
    toast(t.queues.running);
    setBusy(true);
    // The workers let one run start every 10 s (*_ping): the button waits as
    // long, then the numbers are asked again.
    timer.current = setTimeout(() => {
      setBusy(false);
      onKicked();
      void qc.invalidateQueries({ queryKey: ["api-health"] });
    }, 10_000);
  };

  return (
    <Card title={t.queues.names[q.key]} level={level} testId={`health-queue-${q.key}`}>
      {reasons.length ? (
        <ul className="flex flex-col gap-0.5 text-[13px] font-medium text-foreground">
          {reasons.map((r) => (
            <li key={r}>{t.reasons[r]}</li>
          ))}
        </ul>
      ) : null}
      <dl className="grid grid-cols-3 gap-2 py-1 text-center">
        <Stat label={t.queues.pending} value={q.pending} testId="pending" />
        <Stat label={t.queues.sending} value={q.sending} testId="sending" />
        <Stat label={t.queues.failed} value={q.failed_24h} testId="failed" />
      </dl>
      <Line>
        {t.queues.oldest}: {age(q.oldest_pending_sec)}
      </Line>
      {q.waiting_keys ? (
        <Line testId="waiting-keys">{fill(t.queues.waitingKeys, { n: q.waiting_keys })}</Line>
      ) : null}
      <Line>
        {t.queues.lastRun}: {worker?.last_run_at ? ago(worker.last_run_at, now) : t.queues.never}
      </Line>
      {q.last_error ? (
        <div className="rounded-[8px] bg-muted/60 px-2.5 py-1.5 text-[12px] text-muted-foreground">
          <span className="font-semibold text-foreground">{t.queues.lastError}</span>
          {q.last_error_at ? ` · ${ago(q.last_error_at, now)}` : null}
          <p className="mt-0.5 line-clamp-3 break-words font-mono" data-testid="last-error">
            {q.last_error}
          </p>
        </div>
      ) : null}
      <div className="mt-auto pt-1">
        {kick ? (
          <button
            type="button"
            onClick={run}
            disabled={busy}
            className="inline-flex h-11 lg:h-9 items-center gap-1.5 rounded-[10px] bg-primary px-3 text-[13px] font-semibold text-primary-foreground transition-opacity duration-150 hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {busy ? t.queues.running : t.queues.run}
          </button>
        ) : (
          <Line>{t.queues.cronOnly}</Line>
        )}
      </div>
    </Card>
  );
}

/**
 * The experience events (docs/xp.md, «Уведомления»): not a worker's queue but
 * the pg_cron job xp-events-deliver, so no «run now». Hidden before the
 * migration (admin_xp_events_health() is missing).
 */
function XpEventsCard({ now }: { now: string }) {
  const q = useXpEventsHealth();
  const h = q.data;
  if (!h) return null;
  const x = t.queues.xp;
  const { level, reasons } = xpEventsLevel(h);
  return (
    <Card title={x.title} level={level} testId="health-xp-events">
      {reasons.length ? (
        <ul className="flex flex-col gap-0.5 text-[13px] font-medium text-foreground">
          {reasons.map((r) => (
            <li key={r}>{x.reasons[r]}</li>
          ))}
        </ul>
      ) : null}
      <dl className="grid grid-cols-3 gap-2 py-1 text-center">
        <Stat label={x.pending} value={h.pending} testId="pending" />
        <Stat label={x.retrying} value={h.retrying} testId="retrying" />
        <Stat label={x.failed} value={h.failed_24h} testId="failed" />
      </dl>
      <Line>
        {x.oldest}: {age(h.oldest_pending_sec)}
      </Line>
      <Line testId="xp-delivered">
        {x.delivered}: {num.format(h.delivered_24h)} · {x.skipped}: {num.format(h.skipped_24h)}
      </Line>
      {h.quiet_undelivered ? (
        <Line>{fill(x.quiet, { n: num.format(h.quiet_undelivered) })}</Line>
      ) : null}
      {h.last_error ? (
        <div className="rounded-[8px] bg-muted/60 px-2.5 py-1.5 text-[12px] text-muted-foreground">
          <span className="font-semibold text-foreground">{t.queues.lastError}</span>
          {h.last_error_at ? ` · ${ago(h.last_error_at, now)}` : null}
          <p className="mt-0.5 line-clamp-3 break-words font-mono" data-testid="last-error">
            {h.last_error}
          </p>
        </div>
      ) : null}
      <div className="mt-auto pt-1">
        <Line>{x.hint}</Line>
      </div>
    </Card>
  );
}

/**
 * The apps' notifications (docs/push.md, «Приложение iOS», «Приложение
 * Android»): optional channels of push-notify. Grey «не настроено» while a
 * channel's secrets are not set; each is hidden before its migration.
 */
function PushDevicesCards({ now }: { now: string }) {
  const h = usePushDevicesHealth().data;
  if (!h) return null;
  return (
    <>
      <PushDevicesCard
        h={h}
        x={t.queues.apns}
        note={
          h.devices_sandbox
            ? fill(t.queues.apns.sandbox, { n: num.format(h.devices_sandbox) })
            : null
        }
        now={now}
        testId="health-push-devices"
      />
      {h.android ? (
        <PushDevicesCard h={h.android} x={t.queues.fcm} now={now} testId="health-push-android" />
      ) : null}
    </>
  );
}

type PushChannelTexts = Record<
  | "title"
  | "hint"
  | "devices"
  | "pending"
  | "sent"
  | "failed"
  | "accounts"
  | "lastOk"
  | "lastError"
  | "never",
  string
> & { reasons: Record<PushDevicesReason, string> };

function PushDevicesCard({
  h,
  x,
  note,
  now,
  testId,
}: {
  h: PushChannelHealth;
  x: PushChannelTexts;
  note?: string | null;
  now: string;
  testId: string;
}) {
  const { level, reasons } = pushDevicesLevel(h);
  return (
    <Card title={x.title} level={level} testId={testId}>
      {reasons.length ? (
        <ul className="flex flex-col gap-0.5 text-[13px] font-medium text-foreground">
          {reasons.map((r) => (
            <li key={r} data-testid="reason">
              {x.reasons[r]}
            </li>
          ))}
        </ul>
      ) : null}
      <dl className="grid grid-cols-3 gap-2 py-1 text-center">
        <Stat label={x.devices} value={h.devices} testId="devices" />
        <Stat label={x.pending} value={h.pending} testId="pending" />
        <Stat label={x.failed} value={h.failed_24h} testId="failed" />
      </dl>
      <Line>
        {fill(x.accounts, { n: num.format(h.accounts) })} · {x.sent}: {num.format(h.sent_24h)}
      </Line>
      {note ? <Line>{note}</Line> : null}
      {h.configured ? (
        <Line>
          {x.lastOk}: {h.last_ok_at ? ago(h.last_ok_at, now) : x.never}
        </Line>
      ) : null}
      {h.last_error ? (
        <div className="rounded-[8px] bg-muted/60 px-2.5 py-1.5 text-[12px] text-muted-foreground">
          <span className="font-semibold text-foreground">{x.lastError}</span>
          {h.last_error_at ? ` · ${ago(h.last_error_at, now)}` : null}
          <p className="mt-0.5 line-clamp-3 break-words font-mono" data-testid="last-error">
            {h.last_error}
          </p>
        </div>
      ) : null}
      <div className="mt-auto pt-1">
        <Line>{x.hint}</Line>
      </div>
    </Card>
  );
}

function Stat({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className="rounded-[8px] bg-card/70 px-1 py-1.5">
      <dt className="text-[11px] leading-tight text-muted-foreground">{label}</dt>
      <dd className="text-[18px] font-bold tabular-nums text-foreground" data-testid={testId}>
        {num.format(value)}
      </dd>
    </div>
  );
}

/* ---------------- the workers ---------------- */

const WORKERS: readonly HealthWorkerKey[] = ["booking", "telegram", "esim", "contest", "push"];

function Workers({ data }: { data: AdminHealth }) {
  const now = data.generated_at;
  const active = activeRules(data.alerts);
  return (
    <section aria-labelledby="health-workers">
      <SectionTitle id="health-workers">{t.workers.title}</SectionTitle>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {WORKERS.map((key) => {
          const w = workerOf(data, key);
          const esim = key === "esim" ? (data.workers?.esim ?? null) : null;
          const level = workerLevel(key, data, active);
          return (
            <Card
              key={key}
              title={<span className="font-mono">{t.workers.names[key]}</span>}
              level={level}
              testId={`health-worker-${key}`}
            >
              {!w ? (
                <Line>{t.noData}</Line>
              ) : (
                <Line>
                  {w.last_run_at
                    ? fill(t.workers.lastRun, { ago: ago(w.last_run_at, now) })
                    : t.workers.never}
                </Line>
              )}
              {esim && (esim.paused_at || esim.paused_reason) ? (
                <Line>
                  {fill(t.workers.paused, {
                    ago: ago(esim.paused_at, now),
                    reason: esim.paused_reason ?? "—",
                  })}
                </Line>
              ) : null}
              {esim && esim.waiting_orders > 0 ? (
                <Line>{fill(t.workers.waiting, { n: esim.waiting_orders })}</Line>
              ) : null}
            </Card>
          );
        })}
      </div>
    </section>
  );
}

/* ---------------- pg_cron ---------------- */

function Cron({ data }: { data: AdminHealth }) {
  const cron = data.cron;
  const level = cronLevel(cron);
  return (
    <section aria-labelledby="health-cron" data-testid="health-cron" data-level={level}>
      <SectionTitle id="health-cron">{t.cron.title}</SectionTitle>
      {!cron ? (
        <p className="rounded-[12px] border border-border bg-card p-4 text-[14px] text-muted-foreground">
          {t.cron.none}
        </p>
      ) : (
        <>
          {cron.since ? (
            <Line>{fill(t.cron.since, { time: dateTime.format(new Date(cron.since)) })}</Line>
          ) : null}
          <div className={cn(table.wrap, "mt-2")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>{t.cron.job}</th>
                  <th className={table.th}>{t.cron.schedule}</th>
                  <th className={table.th}>{t.cron.lastRun}</th>
                  <th className={table.th}>{t.cron.status}</th>
                  <th className={cn(table.th, "text-right")}>{t.cron.failed}</th>
                  <th className={table.th}>{t.cron.message}</th>
                </tr>
              </thead>
              <tbody>
                {cron.jobs.length === 0 ? (
                  <TableMessage colSpan={6}>{t.noData}</TableMessage>
                ) : (
                  cron.jobs.map((j) => (
                    <tr key={j.name} className={table.row}>
                      <td className={cn(table.td, "font-mono text-[13px]")}>
                        {j.name}
                        {!j.active ? (
                          <span className="ml-2 text-muted-foreground">({t.cron.inactive})</span>
                        ) : null}
                      </td>
                      <td className={cn(table.td, "font-mono text-[13px]")}>{j.schedule}</td>
                      <td className={cn(table.td, "whitespace-nowrap")}>
                        {j.last_start ? ago(j.last_start, data.generated_at) : t.cron.never}
                      </td>
                      <td className={table.td}>
                        {j.last_status ? (
                          <Tag
                            tone={
                              j.last_status === "succeeded"
                                ? "success"
                                : j.last_status === "failed"
                                  ? "destructive"
                                  : "muted"
                            }
                          >
                            {j.last_status}
                          </Tag>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className={cn(table.td, "text-right tabular-nums")}>
                        {num.format(j.failed)}
                      </td>
                      <td
                        className={cn(
                          table.td,
                          "max-w-[320px] truncate font-mono text-[12px] text-muted-foreground",
                        )}
                        title={j.last_message ?? undefined}
                      >
                        {j.last_message ?? "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

/* ---------------- the error log ---------------- */

function Errors({ data }: { data: AdminHealth }) {
  const errors = data.errors;
  if (!errors) {
    return (
      <section aria-labelledby="health-errors" data-testid="health-errors">
        <SectionTitle id="health-errors">{t.errors.title}</SectionTitle>
        <Line>{t.noData}</Line>
      </section>
    );
  }
  const points: TrendPoint<"count">[] = errors.hourly.map((h) => {
    const hour = hourOf.format(new Date(h.hour));
    return { x: `${hour}:00`, tip: fill(t.errors.chartTip, { hour }), count: h.count };
  });
  return (
    <section aria-labelledby="health-errors" data-testid="health-errors">
      <SectionTitle id="health-errors">{t.errors.title}</SectionTitle>
      <div className="flex flex-col gap-3">
        <TrendChart
          title={t.errors.chart}
          testId="health-errors-chart"
          data={points}
          series={[{ key: "count", label: t.summary.errors }]}
        />
        <div className={table.wrap}>
          <table className={table.table} data-testid="health-errors-table">
            <thead>
              <tr>
                <th className={cn(table.th, "text-right")}>{t.errors.count}</th>
                <th className={table.th}>{t.errors.message}</th>
                <th className={table.th}>{t.errors.path}</th>
                <th className={table.th}>{t.errors.last}</th>
              </tr>
            </thead>
            <tbody>
              {errors.top.length === 0 ? (
                <TableMessage colSpan={4}>{t.errors.empty}</TableMessage>
              ) : (
                errors.top.map((e) => (
                  <tr key={e.fingerprint} className={table.row} data-testid="health-error-row">
                    <td className={cn(table.td, "text-right font-semibold tabular-nums")}>
                      {num.format(e.count)}
                    </td>
                    <td className={cn(table.td, "max-w-[420px]")}>
                      <p className="line-clamp-2 break-words font-mono text-[12px]">{e.message}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span className="font-mono">
                          {e.source} · {e.fingerprint}
                        </span>
                        {e.is_new ? <Tag tone="warning">{t.errors.new}</Tag> : null}
                        {e.guest ? (
                          <span title={t.errors.guestHint} data-testid="error-guest">
                            <Tag tone="muted">{t.errors.guest}</Tag>
                          </span>
                        ) : null}
                      </p>
                    </td>
                    <td className={cn(table.td, "font-mono text-[12px]")}>{e.path ?? "—"}</td>
                    <td className={cn(table.td, "whitespace-nowrap")}>
                      {ago(e.last_at, data.generated_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Line>{t.errors.how}</Line>
      </div>
    </section>
  );
}

/* ---------------- the alerts (R3) ---------------- */

const text = (v: unknown): string =>
  v === null || v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v);

function Alerts({ data }: { data: AdminHealth }) {
  const alerts: HealthAlert[] | null = data.alerts;
  const now = data.generated_at;
  return (
    <section aria-labelledby="health-alerts" data-testid="health-alerts">
      <SectionTitle id="health-alerts">{t.alerts.title}</SectionTitle>
      {alerts === null ? (
        <p className="rounded-[12px] border border-border bg-card p-4 text-[14px] text-muted-foreground">
          {t.alerts.none}
        </p>
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>{t.alerts.rule}</th>
                <th className={table.th}>{t.alerts.state}</th>
                <th className={table.th}>{t.alerts.since}</th>
                <th className={table.th}>{t.alerts.lastSent}</th>
                <th className={table.th}>{t.alerts.value}</th>
              </tr>
            </thead>
            <tbody>
              {alerts.length === 0 ? (
                <TableMessage colSpan={5}>{t.alerts.empty}</TableMessage>
              ) : (
                alerts.map((a) => (
                  <tr key={a.rule} className={table.row} data-testid="health-alert-row">
                    <td className={cn(table.td, "font-mono text-[13px]")}>{a.rule}</td>
                    <td className={table.td}>
                      <Tag tone={a.active ? "destructive" : "success"}>
                        {a.active ? t.alerts.firing : t.alerts.calm}
                      </Tag>
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap")}>
                      {a.active && a.since ? ago(a.since, now) : "—"}
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap")}>
                      {a.last_sent_at ? ago(a.last_sent_at, now) : "—"}
                    </td>
                    <td
                      className={cn(
                        table.td,
                        "max-w-[420px] truncate font-mono text-[12px] text-muted-foreground",
                      )}
                      title={text(a.last_value)}
                    >
                      {text(a.last_value)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
