import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Lightbulb } from "lucide-react";
import { useState, type ReactNode } from "react";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { TrendChart, type TrendPoint } from "@/components/charts/TrendChart";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { formatWait } from "@/lib/organizerWait";
import staffTexts from "@/i18n/staffTexts";
import { staffHead } from "@/lib/seo";
import { useFlag } from "@/lib/siteFlags";
import {
  TOUR_STATS_DAYS,
  tourStatsHints,
  useMyTourStats,
  useMyTourStatsDaily,
  type TourStatsDay,
  type TourStatsDays,
  type TourStatsRow,
} from "@/lib/tourStats";

const t = staffTexts.organizer.stats;

export const Route = createFileRoute("/organizer/_cabinet/tours/$tourId/stats")({
  head: staffHead((s) => `${s.organizer.stats.title} — Tourricon`),
  component: TourStatsPage,
});

const num = new Intl.NumberFormat("ru-RU");
const dec = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const dayMonth = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const dayMonthShort = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

/**
 * /organizer/tours/$tourId/stats (docs/funnel.md, «Аналитика тура для
 * организатора»): one own tour over 7, 30 or 90 days — the numbers, what to
 * improve, and two charts by day. Behind the flag organizer_analytics.
 */
function TourStatsPage() {
  const { tourId } = Route.useParams();
  const on = useFlag("organizer_analytics");
  const [days, setDays] = useState<TourStatsDays>(30);
  const stats = useMyTourStats(days, on);
  const daily = useMyTourStatsDaily(tourId, days, on);

  if (!on) return <BackOnly text={t.unavailable} />;
  if (stats.isPending) return <LoadingBlock />;
  if (stats.isError) return <ErrorBlock onRetry={() => void stats.refetch()} />;
  const row = stats.data.tours.find((r) => r.tour_id === tourId);
  if (!row) return <BackOnly text={t.notFound} />;

  return (
    <div className="flex flex-col gap-6" data-testid="tour-stats-page">
      <div>
        <Link
          to="/organizer/tours"
          className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          {t.back}
        </Link>
        <h1 className="mt-3 h2-display text-foreground">{t.title}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[16px] text-muted-foreground">
          <span className="font-semibold text-foreground">{row.title}</span>
          {row.status === "published" ? (
            <a
              href={`/tours/${row.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[14px] font-semibold text-primary hover:underline"
            >
              {t.openTour}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
        </p>
        <p className="mt-3 max-w-[720px] text-[15px] text-muted-foreground">{t.lead}</p>
      </div>

      <div>
        <div aria-label={t.period} role="group">
          <SegmentedTabs
            value={String(days)}
            onChange={(v) => setDays(Number(v) as TourStatsDays)}
            items={TOUR_STATS_DAYS.map((d) => ({
              value: String(d),
              label: fill(t.days, { n: d }),
            }))}
          />
        </div>
        <p className="text-[13px] text-muted-foreground" data-testid="tour-stats-period">
          {fill(t.range, {
            from: dayMonth.format(asDate(stats.data.from)),
            to: dayMonth.format(asDate(stats.data.to)),
          })}
        </p>
      </div>

      <Kpis row={row} />
      <Hints row={row} days={days} />
      <DayCharts days={daily.data} failed={daily.isError} onRetry={() => void daily.refetch()} />
      <p className="max-w-[720px] text-[13px] text-muted-foreground">{t.notes}</p>
    </div>
  );
}

function BackOnly({ text }: { text: string }) {
  return (
    <div>
      <h1 className="h2-display text-foreground">{text}</h1>
      <Link
        to="/organizer/tours"
        className="mt-4 inline-block font-semibold text-primary hover:underline"
      >
        {t.back}
      </Link>
    </div>
  );
}

/* ---------------- the numbers ---------------- */

function Kpis({ row }: { row: TourStatsRow }) {
  const k = t.kpi;
  return (
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="tour-stats-kpis">
      <Kpi id="views" label={k.views} value={num.format(row.views)} />
      <Kpi id="clicks" label={k.clicks} value={num.format(row.clicks)} />
      <Kpi id="whatsapp" label={k.whatsapp} value={num.format(row.whatsapp)} />
      <Kpi
        id="likes"
        label={k.likes}
        value={num.format(row.likes)}
        note={fill(k.likesTotal, { n: num.format(row.likes_total) })}
      />
      <Kpi id="bookings" label={k.bookings} value={num.format(row.bookings)} />
      <Kpi id="accepted" label={k.accepted} value={num.format(row.accepted)} />
      <Kpi
        id="conversion"
        label={k.conversion}
        value={row.conversion === null ? k.none : dec.format(row.conversion)}
        note={
          row.peer_conversion === null
            ? k.peerNone
            : fill(k.peer, { value: dec.format(row.peer_conversion) })
        }
      />
      <Kpi
        id="response"
        label={k.response}
        value={row.response_minutes === null ? k.none : formatWait(row.response_minutes)}
        note={
          row.bookings > 0 ? fill(k.answered, { n: row.answered, total: row.bookings }) : undefined
        }
      />
    </dl>
  );
}

function Kpi({
  id,
  label,
  value,
  note,
}: {
  id: string;
  label: string;
  value: ReactNode;
  note?: string | undefined;
}) {
  return (
    <div
      className="rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
      data-testid={`tour-stats-kpi-${id}`}
    >
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd
        className="mt-1 text-[24px] font-bold leading-none tabular-nums text-foreground"
        data-value
      >
        {value}
      </dd>
      {note ? <dd className="mt-1.5 text-[13px] text-muted-foreground">{note}</dd> : null}
    </div>
  );
}

/* ---------------- what to improve ---------------- */

function Hints({ row, days }: { row: TourStatsRow; days: number }) {
  const hints = tourStatsHints(row, days);
  return (
    <section
      className="rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
      aria-labelledby="tour-stats-hints"
      data-testid="tour-stats-hints"
    >
      <h2
        id="tour-stats-hints"
        className="flex items-center gap-2 text-[16px] font-semibold text-foreground"
      >
        <Lightbulb className="h-4 w-4 text-primary" aria-hidden />
        {t.hintsTitle}
      </h2>
      {hints.length === 0 ? (
        <p className="mt-2 text-[15px] text-muted-foreground">{t.noHints}</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {hints.map((h) => (
            <li
              key={h}
              data-hint={h}
              className="rounded-[10px] bg-secondary px-3 py-2 text-[15px] text-foreground"
            >
              {fill(t.hints[h], {
                value: row.conversion === null ? "" : dec.format(row.conversion),
                peer: row.peer_conversion === null ? "" : dec.format(row.peer_conversion),
              })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------- by day ---------------- */

type TrafficKey = "views" | "clicks" | "whatsapp";
type BookingKey = "bookings" | "accepted";

function DayCharts({
  days,
  failed,
  onRetry,
}: {
  days: TourStatsDay[] | undefined;
  failed: boolean;
  onRetry: () => void;
}) {
  if (failed) return <ErrorBlock onRetry={onRetry} />;
  if (!days) {
    return (
      <div className="grid gap-4 md:grid-cols-2" aria-busy="true">
        <div className="h-[290px] animate-pulse rounded-[12px] bg-muted" />
        <div className="h-[290px] animate-pulse rounded-[12px] bg-muted" />
      </div>
    );
  }
  const point = (d: TourStatsDay) => ({
    x: dayMonthShort.format(asDate(d.day)).replace(".", ""),
    tip: dayMonth.format(asDate(d.day)),
  });
  const traffic: TrendPoint<TrafficKey>[] = days.map((d) => ({
    ...point(d),
    views: d.views,
    clicks: d.clicks,
    whatsapp: d.whatsapp,
  }));
  const bookings: TrendPoint<BookingKey>[] = days.map((d) => ({
    ...point(d),
    bookings: d.bookings,
    accepted: d.accepted,
  }));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TrendChart
        title={t.charts.traffic}
        testId="tour-stats-chart-traffic"
        data={traffic}
        series={[
          { key: "views", label: t.kpi.views },
          { key: "clicks", label: t.kpi.clicks },
          { key: "whatsapp", label: t.kpi.whatsapp },
        ]}
      />
      <TrendChart
        title={t.charts.bookings}
        testId="tour-stats-chart-bookings"
        data={bookings}
        series={[
          { key: "bookings", label: t.kpi.bookings },
          { key: "accepted", label: t.kpi.accepted },
        ]}
      />
    </div>
  );
}
