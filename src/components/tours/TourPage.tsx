import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import { CarouselSection, CarouselSkeleton } from "@/components/CarouselSection";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TourPageSkeleton } from "@/components/Skeletons";
import { PageBreadcrumbs } from "@/components/PageBreadcrumbs";
import { TourCatalogCard } from "@/components/tours/TourCatalogCard";
import { TourView } from "@/components/tours/TourView";
import { routeTo, useLang, useT } from "@/i18n";
import { trackTourCardClick } from "@/lib/analytics";
import type { PublicTour } from "@/lib/booking";
import type { PublicReview } from "@/lib/reviews";
import { useSimilarTours } from "@/lib/carousels";
import { countTour } from "@/lib/featured";

/**
 * The tour page (/tours/:slug, /en/tours/:slug): skeleton, error, not found,
 * the tour and similar tours, in the page's language.
 */
export function TourPageView({
  tour,
  reviews,
}: {
  tour: UseQueryResult<PublicTour | null>;
  /** The loader's reviews (server), for the HTML and structured data. */
  reviews?: PublicReview[] | undefined;
}) {
  const lang = useLang();
  const t = useT();
  // A published tour's page was opened: its counter for «Топ-выбор» (docs/top-picks.md).
  const shown = tour.data?.status === "published" ? tour.data.id : null;
  useEffect(() => {
    if (shown) countTour(shown, "view");
  }, [shown]);

  if (tour.isPending) {
    return (
      <div className="container-page section-y">
        <TourPageSkeleton />
      </div>
    );
  }
  if (tour.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void tour.refetch()} />
      </div>
    );
  }
  if (!tour.data) {
    return (
      <div className="container-page section-y">
        <h1 className="h2-display text-foreground">{t.pages.tourDetail.notFound}</h1>
        <p className="mt-4 text-[17px] text-muted-foreground">{t.pages.tourDetail.notFoundText}</p>
        <Link
          to={routeTo(lang, "/tours")}
          className="mt-8 inline-flex h-12 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.home.cta}
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="container-page py-8 md:py-12">
        <PageBreadcrumbs current={tour.data.title} />
        <TourView tour={tour.data} reviews={reviews} />
      </div>
      {tour.data.status === "published" ? <SimilarTours tourId={tour.data.id} /> : null}
    </>
  );
}

function SimilarTours({ tourId }: { tourId: string }) {
  const lang = useLang();
  const t = useT();
  const similar = useSimilarTours(tourId, 8, lang);
  if (similar.isPending) return <CarouselSkeleton title={t.gallery.similar} />;
  const items = similar.data ?? [];
  return (
    <div className="pb-8 md:pb-12">
      <CarouselSection
        title={t.gallery.similar}
        sectionKey="similar"
        items={items}
        getKey={(c) => c.id}
        renderItem={(c, i) => (
          <TourCatalogCard
            tour={{
              ...c,
              cover_url: c.photos[0] ?? null,
              organizer: { display_name: c.organizer_display_name, slug: c.organizer_slug },
              promoted: c.is_promoted,
            }}
            inCarousel
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 45vw, 82vw"
            onClick={() => trackTourCardClick({ tourId: c.id, source: "similar", position: i + 1 })}
          />
        )}
      />
    </div>
  );
}
