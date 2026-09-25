import { createFileRoute, Link } from "@tanstack/react-router";
import { Clock, ImageOff } from "lucide-react";
import { BookingCard } from "@/components/booking/BookingCard";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { usePublicTour } from "@/lib/booking";

export const Route = createFileRoute("/tours/$slug")({
  head: () => ({
    meta: [
      { title: "Тур — Tourricon" },
      { name: "description", content: ru.pages.tourDetail.description },
      { property: "og:title", content: "Тур — Tourricon" },
      { property: "og:description", content: ru.pages.tourDetail.description },
    ],
  }),
  component: TourDetail,
});

function TourDetail() {
  const { slug } = Route.useParams();
  const tour = usePublicTour(slug);

  if (tour.isPending) {
    return (
      <div className="container-page section-y">
        <LoadingBlock />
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

  const t = tour.data;
  return (
    <div className="container-page py-8 md:py-12">
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
        <div className="min-w-0">
          <div className="aspect-[16/9] overflow-hidden rounded-[20px] bg-muted">
            {t.cover_url ? (
              <img src={t.cover_url} alt={t.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <ImageOff className="h-8 w-8" />
              </div>
            )}
          </div>

          <h1 className="h1-display mt-8 text-foreground">{t.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[15px] text-muted-foreground">
            {t.organizer ? (
              <Link
                to="/organizers/$slug"
                params={{ slug: t.organizer.slug }}
                className="font-semibold text-primary hover:underline"
              >
                {t.organizer.display_name}
              </Link>
            ) : null}
            {t.duration_hours ? (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4" />
                {ru.pages.tourDetail.duration.replace("{hours}", String(t.duration_hours))}
              </span>
            ) : null}
          </div>

          {t.short_description ? (
            <p className="mt-6 text-[18px] text-foreground">{t.short_description}</p>
          ) : null}
          {t.description ? (
            <p className="mt-4 whitespace-pre-line text-[16px] text-muted-foreground">
              {t.description}
            </p>
          ) : null}
        </div>

        <aside className="lg:sticky lg:top-28 lg:self-start">
          <BookingCard tour={t} />
        </aside>
      </div>
    </div>
  );
}
