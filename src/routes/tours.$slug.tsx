import { createFileRoute, Link } from "@tanstack/react-router";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { TourView } from "@/components/tours/TourView";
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

  return (
    <div className="container-page py-8 md:py-12">
      <TourView tour={tour.data} />
    </div>
  );
}
