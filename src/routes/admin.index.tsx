import { createFileRoute, Link, type LinkProps } from "@tanstack/react-router";
import { Flag, Inbox, Map, MessageSquareText, Mountain, Trophy, Users } from "lucide-react";
import type { ReactNode } from "react";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { SiteSwitchesCard } from "@/components/admin/SiteSwitches";
import { LegalNoticeCard } from "@/components/admin/LegalNoticeCard";
import { TelegramSetupCard } from "@/components/admin/TelegramSetupCard";
import { TourDemandCard } from "@/components/organizer/TourDemandCard";
import { ErrorBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { useAdminStats, useModeratorQueue, useUnansweredCount } from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { useFlag } from "@/lib/siteFlags";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";
import { StatsSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [noindex()] }),
  component: OverviewPage,
});

const t = ru.admin.overview;

function OverviewPage() {
  const { profile } = useAuth();
  return isAdminProfile(profile) ? <AdminOverview /> : <ModeratorOverview />;
}

/**
 * The moderator's overview (docs/moderators.md): the queues only — no
 * bookings, no user totals, no Telegram setup; each card opens its screen.
 */
function ModeratorOverview() {
  const m = ru.admin.moderatorOverview;
  const queue = useModeratorQueue();
  const claimsOn = useFlag("xp_claims");
  if (queue.isPending) return <StatsSkeleton />;
  if (queue.isError || !queue.data) return <ErrorBlock onRetry={() => void queue.refetch()} />;
  const q = queue.data;
  const total =
    q.pending_tours +
    q.edited_tours +
    q.reports_new +
    q.contest_entries_pending +
    q.contest_comments_pending +
    q.contest_reports_new +
    q.xp_claims;
  return (
    <div>
      <AdminPageHeader title={m.title} />
      <p className="mb-4 text-[14px] text-muted-foreground">{total === 0 ? m.empty : m.hint}</p>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="moderator-overview">
        <Card title={ru.admin.nav.moderation} icon={Map}>
          <div className="grid grid-cols-2 gap-1">
            <Stat
              label={m.pendingTours}
              value={q.pending_tours}
              tone={q.pending_tours > 0 ? "warning" : undefined}
              link={{ to: "/admin/moderation", search: {} }}
            />
            <Stat
              label={m.editedTours}
              value={q.edited_tours}
              link={{ to: "/admin/moderation", search: { edited: true } }}
            />
          </div>
        </Card>
        <Card title={ru.admin.nav.reviews} icon={Flag}>
          <Stat
            label={m.reportsNew}
            value={q.reports_new}
            tone={q.reports_new > 0 ? "destructive" : undefined}
            link={{ to: "/admin/reviews", search: {} }}
          />
        </Card>
        <Card title={ru.admin.nav.contests} icon={Trophy}>
          <div className="grid grid-cols-3 gap-1">
            <Stat
              label={m.contestEntries}
              value={q.contest_entries_pending}
              tone={q.contest_entries_pending > 0 ? "warning" : undefined}
              link={{ to: "/admin/contests", search: {} }}
            />
            <Stat
              label={m.contestComments}
              value={q.contest_comments_pending}
              link={{ to: "/admin/contests", search: {} }}
            />
            <Stat
              label={m.contestReports}
              value={q.contest_reports_new}
              tone={q.contest_reports_new > 0 ? "destructive" : undefined}
              link={{ to: "/admin/contests", search: {} }}
            />
          </div>
        </Card>
        {/* Hike claims (docs/xp-claims.md): while the flag is on or claims still wait. */}
        {claimsOn || q.xp_claims > 0 ? (
          <Card title={ru.admin.nav.xpClaims} icon={Mountain}>
            <Stat
              label={m.xpClaims}
              value={q.xp_claims}
              tone={q.xp_claims > 0 ? "warning" : undefined}
              link={{ to: "/admin/xp/claims", search: {} }}
            />
          </Card>
        ) : null}
      </div>
    </div>
  );
}

function AdminOverview() {
  return (
    <div>
      <AdminPageHeader title={t.title} />
      {/* The shop and «Дирижёр и оркестр»: one button each, at once — even when the numbers fail. */}
      <SiteSwitchesCard />
      <AdminStats />
    </div>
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

        <TelegramSetupCard />
        {/* The message about the new edition of the policy (docs/chat-safety.md). */}
        <LegalNoticeCard />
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
