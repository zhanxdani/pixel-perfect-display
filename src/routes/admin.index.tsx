import { createFileRoute, Link, type LinkProps } from "@tanstack/react-router";
import { Flag, Inbox, Map, MessageSquareText, Users } from "lucide-react";
import type { ReactNode } from "react";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { TelegramSetupCard } from "@/components/admin/TelegramSetupCard";
import { ErrorBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { useAdminStats } from "@/lib/admin";
import { cn } from "@/lib/utils";
import { StatsSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [noindex()] }),
  component: OverviewPage,
});

const t = ru.admin.overview;

function OverviewPage() {
  const stats = useAdminStats();

  if (stats.isPending) return <StatsSkeleton />;
  if (stats.isError || !stats.data) return <ErrorBlock onRetry={() => void stats.refetch()} />;
  const s = stats.data;

  return (
    <div>
      <AdminPageHeader title={t.title} />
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
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-5">
            <Stat label={t.bookingStatuses.new} value={s.bookings_new} />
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
