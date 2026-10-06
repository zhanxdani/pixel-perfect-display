import { createFileRoute, Link } from "@tanstack/react-router";
import { ErrorBlock } from "@/components/LoadingBlock";
import { MountainsImage } from "@/components/MountainsImage";
import { CarouselSection, CarouselSkeleton } from "@/components/CarouselSection";
import { DestinationTile, FeaturedReviewCard, FeedTourCard } from "@/components/home/HomeFeedBlocks";
import ru from "@/i18n/ru";
import { useHomeFeed } from "@/lib/carousels";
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

      <HomeFeedSections />
    </>
  );
}

function HomeFeedSections() {
  const feed = useHomeFeed();

  if (feed.isPending) {
    return (
      <div className="section-y">
        <CarouselSkeleton />
        <CarouselSkeleton />
        <CarouselSkeleton title={ru.home.destinationsTitle} />
      </div>
    );
  }
  if (feed.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void feed.refetch()} />
      </div>
    );
  }

  const { sections, destinations, reviews } = feed.data;
  const tourSection = (s: (typeof sections)[number]) => (
    <CarouselSection
      key={s.key}
      title={s.title}
      sectionKey={s.key}
      seeAllHref={`/tours?${s.see_all_query}`}
      items={s.items}
      getKey={(t) => t.id}
      renderItem={(t, i) => <FeedTourCard tour={t} sectionKey={s.key} index={i} />}
    />
  );

  return (
    <div className="py-6 md:py-10">
      {sections.slice(0, 2).map(tourSection)}
      <CarouselSection
        title={ru.home.destinationsTitle}
        sectionKey="destinations"
        items={destinations}
        getKey={(d) => d.location_slug}
        renderItem={(d) => <DestinationTile d={d} />}
      />
      <CarouselSection
        title={ru.home.reviewsTitle}
        sectionKey="reviews"
        items={reviews}
        itemClassName="basis-[82%] pl-3 sm:basis-[43.5%] lg:basis-1/3 lg:pl-6"
        getKey={(r) => r.id}
        renderItem={(r) => <FeaturedReviewCard r={r} />}
      />
      {sections.slice(2).map(tourSection)}
    </div>
  );
}
