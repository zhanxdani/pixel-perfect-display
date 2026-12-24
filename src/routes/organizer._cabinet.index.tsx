import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Inbox, Map, MapPinPlus, Plus, Star, TrendingUp } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ResponseTimeCard } from "@/components/organizer/ResponseTimeCard";
import { ReviewCard } from "@/components/organizer/ReviewCard";
import { TourDemandCard } from "@/components/organizer/TourDemandCard";
import { TourStatsCard } from "@/components/organizer/TourStatsCard";
import { TelegramNudge } from "@/components/telegram/TelegramConnectDialog";
import staffTexts from "@/i18n/staffTexts";
import { useOrganizerReviews, useOrganizerStats } from "@/lib/organizer";
import { plural } from "@/lib/tours";
import { ListSkeleton, StatsSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/organizer/_cabinet/")({
  head: () => ({ meta: [noindex()] }),
  component: OrganizerHome,
});

const t = staffTexts.organizer.home;

function OrganizerHome() {
  const stats = useOrganizerStats();
  const reviews = useOrganizerReviews(3);

  if (stats.isPending) return <StatsSkeleton />;
  if (stats.isError) return <ErrorBlock onRetry={() => void stats.refetch()} />;
  const s = stats.data;

  return (
    <div className="flex flex-col gap-8">
      <h1 className="h2-display text-foreground">{t.title}</h1>

      {!s || s.total_tours === 0 ? <FirstTourBlock /> : null}
      <TelegramNudge returnTo="/organizer" />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard icon={Map} label={t.stats.published} value={s?.published_tours ?? 0} />
        <StatCard icon={Inbox} label={t.stats.newBookings} value={s?.new_bookings ?? 0} />
        <StatCard icon={TrendingUp} label={t.stats.bookings30} value={s?.bookings_30d ?? 0} />
        <StatCard
          icon={Star}
          label={t.stats.rating}
          value={
            s?.total_reviews ? (
              <>
                {Number(s.average_rating ?? 0).toLocaleString("ru-RU", {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })}
                <span className="ml-1 text-[20px] text-rating">★</span>
              </>
            ) : (
              "—"
            )
          }
          hint={
            s?.total_reviews
              ? `${s.total_reviews} ${plural(s.total_reviews, "отзыв", "отзыва", "отзывов")}`
              : t.stats.noRating
          }
        />
      </div>

      {/* Views and requests over 30 days (docs/funnel.md, «Аналитика тура для организатора»). */}
      <TourStatsCard />

      {/* How fast requests are answered, 30 days (docs/booking-emails.md, «Время ответа»). */}
      <ResponseTimeCard />

      {/* What travellers asked the ram for and did not find (docs/kochkor-helper.md). */}
      <TourDemandCard />

      <section>
        <div className="flex items-center justify-between gap-4">
          <h2 className="h3-display text-foreground">{t.latestReviews}</h2>
          {reviews.data && reviews.data.length > 0 ? (
            <Link
              to="/organizer/reviews"
              className="inline-flex min-h-10 items-center gap-1 text-[15px] font-semibold text-primary hover:underline"
            >
              {t.allReviews}
              <ArrowRight className="h-4 w-4" />
            </Link>
          ) : null}
        </div>
        <div className="mt-4 flex flex-col gap-4">
          {reviews.isPending ? (
            <ListSkeleton count={2} thumb={false} />
          ) : reviews.isError ? (
            <ErrorBlock onRetry={() => void reviews.refetch()} />
          ) : reviews.data.length === 0 ? (
            <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
              {t.noReviews}
            </p>
          ) : (
            reviews.data.map((r) => <ReviewCard key={r.id} review={r} />)
          )}
        </div>
      </section>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
      <span className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-secondary text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <div>
        <p className="text-[28px] font-bold leading-none text-foreground">{value}</p>
        <p className="mt-2 text-[14px] text-muted-foreground">{label}</p>
        {hint ? <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );
}

function FirstTourBlock() {
  return (
    <div className="flex flex-col items-start gap-5 rounded-[20px] border border-primary/20 bg-secondary p-8 md:flex-row md:items-center md:p-10">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[16px] bg-primary text-primary-foreground">
        <MapPinPlus className="h-7 w-7" />
      </span>
      <div className="flex-1">
        <h2 className="h2-display text-foreground">{t.firstTour.title}</h2>
        <p className="mt-2 max-w-xl text-[16px] text-muted-foreground">{t.firstTour.text}</p>
      </div>
      <Link
        to="/organizer/tours/new"
        className="inline-flex h-12 shrink-0 items-center gap-2 rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
      >
        <Plus className="h-5 w-5" />
        {t.firstTour.button}
      </Link>
    </div>
  );
}
