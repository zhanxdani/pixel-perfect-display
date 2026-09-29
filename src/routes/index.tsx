import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { MountainsImage } from "@/components/MountainsImage";
import { TourCatalogCard } from "@/components/tours/TourCatalogCard";
import ru from "@/i18n/ru";
import { useCatalogTours } from "@/lib/tours";
import { CardGridSkeleton } from "@/components/Skeletons";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: seo({
      title: "Tourricon — туры по Кыргызстану от местных гидов",
      description: ru.home.subtitle,
      path: "/",
    }),
  }),
  component: Index,
});

function Index() {
  return (
    <>
      <section className="relative isolate">
        <MountainsImage
          alt={ru.notFound.imageAlt}
          priority
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-foreground/45" />
        <div className="container-page relative flex min-h-[560px] flex-col justify-end pb-16 pt-32 md:min-h-[680px] md:pb-24">
          <h1 className="h1-display max-w-3xl text-card">{ru.home.title}</h1>
          <p className="mt-5 max-w-xl text-[17px] text-card/85">{ru.home.subtitle}</p>
          <div className="mt-10">
            <Link
              to="/tours"
              className="inline-flex h-12 items-center justify-center rounded-[12px] bg-card px-6 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-card/90"
            >
              {ru.home.cta}
            </Link>
          </div>
        </div>
      </section>

      <LatestTours />
    </>
  );
}

const HOME_TOURS = 6;

function LatestTours() {
  const tours = useCatalogTours();
  const list = (tours.data ?? []).slice(0, HOME_TOURS);

  return (
    <section className="container-page section-y">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="h2-display text-foreground">{ru.catalog.homeTitle}</h2>
          <p className="mt-3 max-w-xl text-[17px] text-muted-foreground">
            {ru.pages.tours.description}
          </p>
        </div>
        {list.length > 0 ? (
          <Link
            to="/tours"
            className="inline-flex min-h-10 items-center gap-1 text-[15px] font-semibold text-primary hover:underline"
          >
            {ru.catalog.homeAll}
            <ArrowRight className="h-4 w-4" />
          </Link>
        ) : null}
      </div>
      <div className="mt-8">
        {tours.isPending ? (
          <CardGridSkeleton count={3} />
        ) : tours.isError ? (
          <ErrorBlock onRetry={() => void tours.refetch()} />
        ) : list.length === 0 ? (
          <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
            {ru.catalog.emptyText}
          </p>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((tour) => (
              <li key={tour.id}>
                <TourCatalogCard tour={tour} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
