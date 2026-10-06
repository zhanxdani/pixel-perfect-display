import { createFileRoute, Link } from "@tanstack/react-router";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TourView } from "@/components/tours/TourView";
import ru from "@/i18n/ru";
import { CarouselSection, CarouselSkeleton } from "@/components/CarouselSection";
import { TourCatalogCard } from "@/components/tours/TourCatalogCard";
import { trackTourCardClick } from "@/lib/analytics";
import { useSimilarTours } from "@/lib/carousels";
import { TourPageSkeleton } from "@/components/Skeletons";
import { fetchPublicTour, usePublicTour, type PublicTour } from "@/lib/booking";
import { formatPrice } from "@/lib/organizer";
import { seo } from "@/lib/seo";
import { formatDuration } from "@/lib/tours";

export const Route = createFileRoute("/tours/$slug")({
  // Loaded on the server too, so link previews (WhatsApp, Telegram) get the
  // tour's photo, title and price. The page itself reads the query below,
  // which also covers organizers previewing their own drafts.
  loader: async ({ params }) => {
    try {
      return { tour: await fetchPublicTour({ slug: params.slug }) };
    } catch {
      return { tour: null };
    }
  },
  head: ({ loaderData, params }) => ({
    meta: tourMeta(loaderData?.tour ?? null, params.slug),
  }),
  component: TourDetail,
});

/** «18 500 сом за человека · 3 дня · Сон-Куль. Краткое описание» */
function tourMeta(t: PublicTour | null, slug: string) {
  if (!t || t.status !== "published") {
    return seo({
      title: "Тур — Tourricon",
      description: ru.pages.tourDetail.description,
      path: `/tours/${slug}`,
    });
  }
  const facts = [
    `${formatPrice(t.price_kgs)} сом ${ru.catalog.perPerson}`,
    t.duration_hours ? formatDuration(t.duration_hours) : null,
    t.locations.slice(0, 3).join(", ") || null,
  ].filter(Boolean);
  const description = [facts.join(" · "), t.short_description].filter(Boolean).join(". ");
  return seo({
    title: `${t.title} — ${formatPrice(t.price_kgs)} сом | Tourricon`,
    description,
    path: `/tours/${t.slug}`,
    image: t.cover_url,
    imageAlt: t.title,
    type: "article",
  });
}

function TourDetail() {
  const { slug } = Route.useParams();
  // The loader's copy (public tours only) renders the page on the server, so
  // the gallery photo is in the HTML; drafts still load in the browser.
  const tour = usePublicTour(slug, Route.useLoaderData().tour);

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
        <h1 className="h2-display text-foreground">{ru.pages.tourDetail.notFound}</h1>
        <p className="mt-4 text-[17px] text-muted-foreground">{ru.pages.tourDetail.notFoundText}</p>
        <Link
          to="/tours"
          className="mt-8 inline-flex h-12 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {ru.home.cta}
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="container-page py-8 md:py-12">
        <TourView tour={tour.data} />
      </div>
      {tour.data.status === "published" ? <SimilarTours tourId={tour.data.id} /> : null}
    </>
  );
}

function SimilarTours({ tourId }: { tourId: string }) {
  const similar = useSimilarTours(tourId);
  if (similar.isPending) return <CarouselSkeleton title={ru.gallery.similar} />;
  const items = similar.data ?? [];
  return (
    <div className="pb-8 md:pb-12">
      <CarouselSection
        title={ru.gallery.similar}
        sectionKey="similar"
        items={items}
        getKey={(t) => t.id}
        renderItem={(t, i) => (
          <TourCatalogCard
            tour={{
              ...t,
              cover_url: t.photos[0] ?? null,
              organizer: { display_name: t.organizer_display_name, slug: t.organizer_slug },
              promoted: t.is_promoted,
            }}
            inCarousel
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 45vw, 82vw"
            onClick={() => trackTourCardClick({ tourId: t.id, source: "similar", position: i + 1 })}
          />
        )}
      />
    </div>
  );
}
