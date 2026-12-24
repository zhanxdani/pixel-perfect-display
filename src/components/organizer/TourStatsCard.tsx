import { Link } from "@tanstack/react-router";
import { ArrowRight, BarChart3 } from "lucide-react";
import staffTexts from "@/i18n/staffTexts";
import { useFlag } from "@/lib/siteFlags";
import { plural } from "@/lib/tours";
import { tourStatsTotals, useMyTourStats } from "@/lib/tourStats";

const t = staffTexts.organizer.stats.card;
const num = new Intl.NumberFormat("ru-RU");
const dec = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });

/** How many tours the card lists, the most viewed first. */
const TOP_TOURS = 3;

/**
 * «Просмотры и заявки за 30 дней» on the cabinet's home page (docs/funnel.md,
 * «Аналитика тура для организатора»): views, requests and requests per 100
 * views over all own tours, and the most viewed tours with a link to each
 * tour's statistics. Behind the flag organizer_analytics; nothing before the
 * migration or without published tours.
 */
export function TourStatsCard() {
  const on = useFlag("organizer_analytics");
  const stats = useMyTourStats(30, on);
  if (!on || !stats.data || stats.data.tours.length === 0) return null;
  const rows = stats.data.tours;
  const total = tourStatsTotals(rows);
  const top = rows.filter((r) => r.views > 0 || r.bookings > 0).slice(0, TOP_TOURS);

  return (
    <section
      className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
      aria-labelledby="tour-stats-card"
      data-testid="tour-stats-card"
    >
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary">
          <BarChart3 className="h-5 w-5" aria-hidden />
        </span>
        <h2 id="tour-stats-card" className="pt-2 text-[14px] text-muted-foreground">
          {t.title}
        </h2>
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        <StatNumber
          label={t.views}
          value={num.format(total.views)}
          testId="tour-stats-card-views"
        />
        <StatNumber label={t.bookings} value={num.format(total.bookings)} />
        <StatNumber
          label={t.conversion}
          value={total.conversion === null ? "—" : dec.format(total.conversion)}
        />
      </dl>
      {top.length === 0 ? (
        <p className="mt-4 text-[14px] text-muted-foreground">{t.empty}</p>
      ) : (
        <ul className="mt-4 flex flex-col divide-y divide-border border-t border-border">
          {top.map((r) => (
            <li key={r.tour_id} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1 truncate text-[15px] text-foreground">{r.title}</span>
              <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
                {num.format(r.views)} {plural(r.views, "просмотр", "просмотра", "просмотров")} ·{" "}
                {num.format(r.bookings)} {plural(r.bookings, "заявка", "заявки", "заявок")}
              </span>
              <Link
                to="/organizer/tours/$tourId/stats"
                params={{ tourId: r.tour_id }}
                className="inline-flex min-h-10 shrink-0 items-center gap-1 text-[14px] font-semibold text-primary hover:underline"
                aria-label={`${t.open}: ${r.title}`}
              >
                {t.open}
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link
        to="/organizer/tours"
        className="mt-2 inline-flex min-h-10 items-center gap-1 text-[14px] font-semibold text-primary hover:underline"
      >
        {t.allTours}
        <ArrowRight className="h-4 w-4" aria-hidden />
      </Link>
    </section>
  );
}

function StatNumber({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd
        className="mt-1 text-[24px] font-bold leading-none tabular-nums text-foreground"
        data-testid={testId}
      >
        {value}
      </dd>
    </div>
  );
}
