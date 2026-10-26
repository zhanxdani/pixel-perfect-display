import type { ReactNode } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { CarouselSection, CarouselSkeleton } from "@/components/CarouselSection";
import { ContestHomeBanner } from "@/components/contests/ContestHomeBanner";
import { HomeHero } from "@/components/home/HomeHero";
import { HeroCategoryStrip } from "@/components/home/hero/HeroCategoryStrip";
import {
  DestinationTile,
  FeaturedReviewCard,
  FeedTourCard,
} from "@/components/home/HomeFeedBlocks";
import { LiveFeedSection } from "@/components/home/LiveFeedSection";
import { PartnersRow } from "@/components/partners/PartnersRow";
import { useReveal } from "@/hooks/use-reveal";
import { localePath, useLang, useT } from "@/i18n";
import { useHomeFeed } from "@/lib/carousels";
import { useHomeHero } from "@/lib/hero";
import { useHeroData, type HomeLoaderData } from "@/lib/livingHome";
import type { HomeSectionKey } from "@/types/carousels";
import type { HeroData } from "@/types/living";

const NO_HERO_DATA: HeroData = { media: null, categories: [] };

/**
 * The home page (/, /en, /ky): hero (on phones with its categories under it),
 * the partners' row, then the feed in the page's language.
 */
export function HomePage({ data }: { data?: HomeLoaderData }) {
  const lang = useLang();
  const titles = useHomeHero(data?.hero).data;
  const heroData = useHeroData(lang, { initial: data?.heroData }).data ?? NO_HERO_DATA;
  return (
    <>
      <HomeHero {...(titles ? { hero: titles } : {})} data={heroData} />
      <HeroCategoryStrip categories={heroData.categories} />
      <PartnersRow initial={data?.partners} />

      <HomeFeedSections />
    </>
  );
}

function HomeFeedSections() {
  const lang = useLang();
  const t = useT();
  const feed = useHomeFeed(lang);

  if (feed.isPending) {
    return (
      <div className="section-y">
        <CarouselSkeleton />
        <CarouselSkeleton />
        <CarouselSkeleton title={t.home.destinationsTitle} />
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
      title={t.home.sectionTitles[s.key] ?? s.title}
      sectionKey={s.key}
      seeAllHref={`${localePath(lang, "/tours")}?${s.see_all_query}`}
      items={s.items}
      getKey={(t) => t.id}
      renderItem={(t, i) => <FeedTourCard tour={t} sectionKey={s.key} index={i} />}
    />
  );

  // Fixed order: destinations, reviews, «Новые на Tourricon», «Однодневные поездки»,
  // «Рядом с Бишкеком»; any other sections the feed returns follow in feed order.
  const preferred: HomeSectionKey[] = ["new", "one_day", "near_bishkek"];
  const ordered = [
    ...preferred
      .map((k) => sections.find((s) => s.key === k))
      .filter((s): s is (typeof sections)[number] => Boolean(s)),
    ...sections.filter((s) => !preferred.includes(s.key)),
  ];

  return (
    <div className="py-6 md:py-10">
      <CarouselSection
        title={t.home.destinationsTitle}
        sectionKey="destinations"
        items={destinations}
        getKey={(d) => d.location_slug}
        renderItem={(d) => <DestinationTile d={d} />}
      />
      <LiveFeedSection />
      <CarouselSection
        title={t.home.reviewsTitle}
        sectionKey="reviews"
        items={reviews}
        itemClassName="basis-[82%] pl-3 sm:basis-[43.5%] lg:basis-1/3 lg:pl-6"
        getKey={(r) => r.id}
        renderItem={(r) => <FeaturedReviewCard r={r} />}
      />
      {ordered.slice(0, 1).map(tourSection)}
      <Reveal>
        <ContestHomeBanner />
      </Reveal>
      {ordered.slice(1).map(tourSection)}
    </div>
  );
}

/** A block that rises into view the first time it is scrolled to (useReveal). */
function Reveal({ children }: { children: ReactNode }) {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref}>
      <div className="reveal-up">{children}</div>
    </div>
  );
}
