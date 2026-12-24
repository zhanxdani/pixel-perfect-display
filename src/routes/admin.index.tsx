import { createFileRoute, Link, type LinkProps } from "@tanstack/react-router";
import {
  CheckCircle2,
  ChevronRight,
  Flag,
  Inbox,
  Map,
  MessageSquareText,
  Users,
} from "lucide-react";
import type { ReactNode } from "react";
import { Count, groupIcons, sectionIcons, useAdminNav } from "@/components/admin/AdminNav";
import { TourDemandCard } from "@/components/organizer/TourDemandCard";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Skeleton } from "@/components/ui/skeleton";
import staffTexts from "@/i18n/staffTexts";
import { useAdminStats, useUnansweredCount } from "@/lib/admin";
import { cn } from "@/lib/utils";
import { StatsSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [noindex()] }),
  component: OverviewPage,
});

const t = staffTexts.admin.overview;
const sh = staffTexts.admin.shell;

/**
 * «Пульт» (docs/admin-redesign/README.md): what waits for a decision, the
 * groups of the panel as tiles, and for the administrator the site's numbers.
 * A moderator sees the queues of their level only (docs/moderators.md) — no
 * bookings, no user totals.
 */
function OverviewPage() {
  const nav = useAdminNav();
  const today = new Intl.DateTimeFormat("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  const date = today.charAt(0).toUpperCase() + today.slice(1);
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-baseline gap-x-5 gap-y-1">
        <h1 className="text-[24px] font-extrabold leading-tight text-foreground md:text-[28px]">
          {sh.home}
        </h1>
        <p className="text-[14px] text-muted-foreground">
          {date}
          {nav.ready && nav.total > 0 ? (
            <>
              {" · "}
              {sh.waitingTotal.split("{n}")[0]}
              <b className="font-bold tabular-nums text-foreground">{nav.total}</b>
            </>
          ) : null}
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <Waiting nav={nav} />
        <Board nav={nav} />
      </div>

      {nav.admin ? (
        <section className="mt-8">
          <h2 className="mb-3 text-[18px] font-bold text-foreground">{sh.numbersTitle}</h2>
          <AdminStats />
        </section>
      ) : null}
    </div>
  );
}

type Nav = ReturnType<typeof useAdminNav>;

/** «Ждут решения»: every queue with something in it, the busiest first. */
function Waiting({ nav }: { nav: Nav }) {
  const list = [...nav.waiting].sort((a, b) => b.count - a.count);
  return (
    <section
      className="rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] lg:sticky lg:top-[76px] lg:order-2"
      data-testid={nav.admin ? "admin-waiting" : "moderator-overview"}
    >
      <h2 className="flex items-center justify-between px-4 pb-1 pt-3.5 text-[15px] font-bold text-foreground">
        {sh.waitingTitle}
        {nav.total > 0 ? <Count value={nav.total} /> : null}
      </h2>
      {!nav.ready ? (
        <div className="space-y-2 p-4 pt-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : nav.failed ? (
        <div className="p-4 pt-2">
          <ErrorBlock onRetry={nav.retry} />
        </div>
      ) : list.length === 0 ? (
        <p className="flex items-center gap-2 px-4 pb-4 pt-2 text-[14px] text-muted-foreground">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-success" strokeWidth={1.75} />
          {sh.waitingEmpty}
        </p>
      ) : (
        <ul className="px-2 pb-2">
          {list.map((w) => {
            const Icon = w.icon;
            return (
              <li key={w.key}>
                <Link
                  {...w.link}
                  className="flex min-h-14 items-center gap-3 rounded-[12px] px-2 py-2 transition-colors duration-150 hover:bg-secondary"
                >
                  <span
                    className={cn(
                      "grid h-9 w-9 shrink-0 place-items-center rounded-[10px]",
                      w.tone === "destructive"
                        ? "bg-destructive/12 text-destructive"
                        : "bg-warning/15 text-warning",
                    )}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-semibold leading-snug text-foreground">
                      {w.label}
                    </span>
                    <span className="block text-[12px] text-muted-foreground">{w.group}</span>
                  </span>
                  <span
                    className={cn(
                      "text-[18px] font-bold tabular-nums",
                      w.tone === "destructive" ? "text-destructive" : "text-warning",
                    )}
                  >
                    {w.count}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * The groups as tiles: on a computer each lists its sections; on a phone a
 * tile is one line with «Открыть», only «Модерация» stays open.
 */
function Board({ nav }: { nav: Nav }) {
  const tiles = nav.groups.filter((g) => g.id !== "today");
  return (
    <nav aria-label={staffTexts.admin.nav.label} className="lg:order-1">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {tiles.map((g) => {
          const Icon = groupIcons[g.id];
          const open = g.id === "moderation";
          const first = g.sections[0];
          return (
            <li
              key={g.id}
              className={cn(
                "relative flex flex-col rounded-[16px] border bg-card p-4 shadow-[var(--shadow-card)]",
                g.count > 0 ? "border-warning/40" : "border-border",
              )}
            >
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-secondary text-primary">
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                </span>
                <h2 className="flex-1 text-[16px] font-bold text-foreground">{g.title}</h2>
                {g.count ? <Count value={g.count} /> : null}
              </div>
              <ul className={cn("mt-2.5 grid content-start gap-0.5", !open && "max-lg:hidden")}>
                {g.sections.map((item) => {
                  const SIcon = sectionIcons[item.key];
                  const n = nav.counts[item.to];
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        className={cn(
                          "-mx-2 flex min-h-11 items-center gap-2.5 rounded-[10px] px-2 text-[14px] transition-colors duration-150 hover:bg-secondary lg:min-h-9",
                          n ? "font-semibold text-foreground" : "text-muted-foreground",
                        )}
                      >
                        <SIcon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                        <span className="flex-1">{staffTexts.admin.nav[item.key]}</span>
                        {n ? <Count value={n} /> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {!open && first ? (
                <div className="mt-1.5 flex items-center gap-3 lg:hidden">
                  <p className="line-clamp-2 min-w-0 flex-1 text-[13px] text-muted-foreground">
                    {g.sections.map((x) => staffTexts.admin.nav[x.key]).join(" · ")}
                  </p>
                  <Link
                    to={first.to}
                    aria-label={`${sh.open}: ${g.title}`}
                    // The whole tile opens the group on a phone, not «Открыть» alone.
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-[10px] px-2 text-[14px] font-bold text-primary after:absolute after:inset-0 after:rounded-[16px] after:content-['']"
                  >
                    {sh.open}
                    <ChevronRight className="h-4 w-4" />
                  </Link>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function AdminStats() {
  const stats = useAdminStats();
  // The admin's list «Без ответа» (docs/booking-emails.md, «Напоминания»); null before the migration.
  const unanswered = useUnansweredCount(48).data ?? null;

  if (stats.isPending) return <StatsSkeleton />;
  if (stats.isError || !stats.data) return <ErrorBlock onRetry={() => void stats.refetch()} />;
  const s = stats.data;

  return (
    <div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-6">
        <Card title={t.users} icon={Users} className="xl:col-span-3">
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
            <Stat
              label={t.tourists}
              value={s.tourists}
              link={{ to: "/admin/users", search: { role: "tourist" } }}
            />
            <Stat
              label={t.organizers}
              value={s.organizers}
              link={{ to: "/admin/users", search: { role: "organizer" } }}
            />
            <Stat
              label={t.admins}
              value={s.admins}
              link={{ to: "/admin/users", search: { role: "admin" } }}
            />
            <Stat
              label={t.blocked}
              value={s.blocked_users}
              tone={s.blocked_users > 0 ? "destructive" : undefined}
              link={{ to: "/admin/users", search: { status: "blocked" } }}
            />
          </div>
        </Card>

        <Card title={t.tours} icon={Map} className="xl:col-span-3">
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            <Stat
              label={t.published}
              value={s.published_tours}
              link={{ to: "/admin/tours", search: { status: "published" } }}
            />
            <Stat
              label={t.pending}
              value={s.pending_tours}
              tone={s.pending_tours > 0 ? "warning" : undefined}
              link={{ to: "/admin/moderation", search: {} }}
            />
            <Stat
              label={t.edited}
              value={s.edited_tours}
              link={{ to: "/admin/moderation", search: { edited: true } }}
            />
          </div>
        </Card>

        <Card title={t.bookings} icon={Inbox} className="md:col-span-2 xl:col-span-6">
          <div
            className={cn(
              "grid grid-cols-2 gap-1",
              unanswered === null ? "sm:grid-cols-5" : "sm:grid-cols-6",
            )}
          >
            <Stat label={t.bookingStatuses.new} value={s.bookings_new} />
            {unanswered === null ? null : (
              <Stat
                label={t.unanswered}
                value={unanswered}
                tone={unanswered > 0 ? "warning" : undefined}
                link={{ to: "/admin/bookings", search: { unanswered: 48 } }}
              />
            )}
            <Stat label={t.bookingStatuses.accepted} value={s.bookings_accepted} />
            <Stat label={t.bookingStatuses.completed} value={s.bookings_completed} />
            <Stat label={t.bookingStatuses.rejected} value={s.bookings_rejected} />
            <Stat label={t.bookingStatuses.cancelled} value={s.bookings_cancelled} />
          </div>
        </Card>

        <Card title={t.reviews} icon={MessageSquareText} className="xl:col-span-3">
          <div className="grid grid-cols-2 gap-1">
            <Stat label={t.reviewsPublished} value={s.reviews_published} />
            <Stat label={t.reviewsHidden} value={s.reviews_hidden} />
          </div>
        </Card>

        <Card title={t.reports} icon={Flag} className="xl:col-span-3">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
            <Stat
              label={t.reports}
              value={s.reports_new}
              tone={s.reports_new > 0 ? "destructive" : undefined}
              link={{ to: "/admin/reviews", search: {} }}
              hideLabel
            />
            <p className="text-[13px] text-muted-foreground">{t.reportsHint}</p>
          </div>
        </Card>
      </div>
      {/* What travellers asked the ram for and did not find (docs/kochkor-helper.md). */}
      <div className="mt-4">
        <TourDemandCard limit={10} />
      </div>
    </div>
  );
}

function Card({
  title,
  icon: Icon,
  className,
  children,
}: {
  title: string;
  icon: typeof Users;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]",
        className,
      )}
    >
      <h2 className="mb-2 flex items-center gap-2 text-[14px] font-semibold text-foreground">
        <Icon className="h-4 w-4 text-muted-foreground" />
        {title}
      </h2>
      {children}
    </section>
  );
}

const toneClass = {
  warning: "text-warning",
  destructive: "text-destructive",
};

function Stat({
  label,
  value,
  tone,
  link,
  hideLabel = false,
}: {
  label: string;
  value: number;
  tone?: keyof typeof toneClass | undefined;
  link?: Pick<LinkProps, "to" | "search">;
  hideLabel?: boolean;
}) {
  const body = (
    <>
      <span className={cn("block text-[13px] text-muted-foreground", hideLabel && "sr-only")}>
        {label}
      </span>
      <span
        className={cn(
          "block text-[26px] font-bold leading-tight tabular-nums text-foreground",
          tone && toneClass[tone],
        )}
      >
        {new Intl.NumberFormat("ru-RU").format(value)}
      </span>
    </>
  );
  // Numbers line up at the bottom even when a label wraps.
  const base = "flex h-full flex-col justify-between rounded-[10px] px-2 py-2";
  return link ? (
    <Link {...link} className={cn(base, "transition-colors duration-150 hover:bg-muted")}>
      {body}
    </Link>
  ) : (
    <div className={base}>{body}</div>
  );
}
