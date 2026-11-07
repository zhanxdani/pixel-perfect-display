import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Building2, Languages, MapPin, Star, UserRound } from "lucide-react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { CardGridSkeleton, ListSkeleton } from "@/components/Skeletons";
import { Stars } from "@/components/organizer/ReviewCard";
import { TourCatalogCard } from "@/components/tours/TourCatalogCard";
import { count, formatDateIn, formatRatingIn, routeTo, useLang, useT } from "@/i18n";
import { trackTourCardClick } from "@/lib/analytics";
import type { OrganizerPage } from "@/types/i18n";
import { PageBreadcrumbs } from "@/components/PageBreadcrumbs";
import { keepWords } from "@/lib/typography";

const REVIEW_UNIT = {
  ru: ["отзыв", "отзыва", "отзывов"],
  en: ["review", "reviews"],
  ky: "пикир",
} as const;

/**
 * The public organizer page (/organizers/:slug, /en/organizers/:slug):
 * profile with the description in the page's language, rating, public tours
 * and the latest reviews (always in their own language).
 */
export function OrganizerPageView({ page }: { page: UseQueryResult<OrganizerPage | null> }) {
  const lang = useLang();
  const t = useT();
  const op = t.organizerPage;

  if (page.isPending) {
    return (
      <div className="container-page section-y">
        <ListSkeleton count={1} />
        <CardGridSkeleton count={3} className="mt-10" />
      </div>
    );
  }
  if (page.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void page.refetch()} />
      </div>
    );
  }
  if (!page.data) {
    return (
      <div className="container-page section-y">
        <h1 className="h2-display text-foreground">{op.notFound}</h1>
        <p className="mt-4 text-[17px] text-muted-foreground">{op.notFoundText}</p>
        <Link
          to={routeTo(lang, "/tours")}
          className="mt-8 inline-flex h-12 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.home.cta}
        </Link>
      </div>
    );
  }

  const { organizer: o, rating, tours, reviews } = page.data;
  const place = [o.city, o.region_name].filter(Boolean).join(", ");
  const showOriginalNote = !o.is_translated && o.original_language !== lang && !!o.description;

  return (
    <div className="container-page py-10 md:py-14">
      <PageBreadcrumbs current={o.display_name} />
      <header className="flex flex-col gap-6 rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)] md:flex-row md:items-start md:p-8">
        {o.logo_url ? (
          <img
            src={o.logo_url}
            alt={o.display_name}
            width={96}
            height={96}
            className="h-24 w-24 shrink-0 rounded-[16px] object-cover"
          />
        ) : (
          <span className="flex h-24 w-24 shrink-0 items-center justify-center rounded-[16px] bg-secondary text-primary">
            {o.type === "company" ? (
              <Building2 className="h-10 w-10" />
            ) : (
              <UserRound className="h-10 w-10" />
            )}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-primary">
            {o.type === "company" ? op.company : op.individual}
          </p>
          <h1 className="h1-display mt-1 wrap-anywhere text-foreground">
            {keepWords(o.display_name)}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px] text-muted-foreground">
            {place ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4" />
                {place}
              </span>
            ) : null}
            {rating.total > 0 ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                <Star className="h-4 w-4 fill-rating text-rating" />
                {formatRatingIn(lang, Number(rating.average))}
                <span className="font-normal text-muted-foreground">
                  · {count(lang, rating.total, REVIEW_UNIT)}
                </span>
              </span>
            ) : null}
            {o.completed_tours_count > 0 ? (
              <span>{op.completed.replace("{count}", String(o.completed_tours_count))}</span>
            ) : null}
            <span>{op.since.replace("{date}", formatDateIn(lang, o.created_at))}</span>
          </div>
          {o.description ? (
            <p className="mt-5 max-w-3xl wrap-anywhere whitespace-pre-line text-[16px] text-foreground">
              {o.description}
            </p>
          ) : null}
          {showOriginalNote ? (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-[13px] font-medium text-muted-foreground">
              <Languages className="h-3.5 w-3.5" />
              {t.tourPage.originalNote.replace("{lang}", t.langNames[o.original_language])}
            </p>
          ) : null}
        </div>
      </header>

      <section className="mt-12">
        <h2 className="h2-display text-foreground">{op.tours}</h2>
        {tours.length === 0 ? (
          <p className="mt-5 rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
            {op.noTours}
          </p>
        ) : (
          <ul className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {tours.map((c, i) => (
              <li key={c.id}>
                <TourCatalogCard
                  tour={{
                    ...c,
                    cover_url: c.photos[0] ?? null,
                    organizer: null,
                    promoted: c.is_promoted,
                  }}
                  imagePriority={i < 3 ? "eager" : "lazy"}
                  onClick={() =>
                    trackTourCardClick({ tourId: c.id, source: "organizer", position: i + 1 })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {reviews.length > 0 ? (
        <section className="mt-12">
          <h2 className="h2-display text-foreground">{op.reviews}</h2>
          <ul className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            {reviews.map((r) => (
              <li key={r.id}>
                <article className="flex h-full flex-col gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
                  <header className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <Stars value={r.rating} />
                      <span className="text-[15px] font-semibold text-foreground">
                        {r.tourist_name || t.reviews.anonymous}
                      </span>
                    </div>
                    <time dateTime={r.created_at} className="text-[14px] text-muted-foreground">
                      {formatDateIn(lang, r.created_at)}
                    </time>
                  </header>
                  {r.text ? (
                    <p
                      lang={r.language}
                      className="wrap-anywhere whitespace-pre-line text-[15px] text-foreground"
                    >
                      {r.text}
                    </p>
                  ) : null}
                  {r.text && r.language !== lang ? (
                    <p className="text-[13px] text-muted-foreground">
                      {t.reviews.inLanguage.replace("{lang}", t.langNames[r.language])}
                    </p>
                  ) : null}
                  {r.organizer_reply ? (
                    <div className="rounded-[12px] bg-secondary px-4 py-3">
                      <p className="text-[13px] font-semibold text-primary">{t.reviews.reply}</p>
                      <p className="mt-1 wrap-anywhere whitespace-pre-line text-[15px] text-foreground">
                        {r.organizer_reply}
                      </p>
                    </div>
                  ) : null}
                  <Link
                    to={routeTo(lang, "/tours/$slug")}
                    params={{ slug: r.tour_slug }}
                    className="mt-auto truncate text-[14px] font-semibold text-primary hover:underline"
                  >
                    {r.tour_title}
                  </Link>
                </article>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
