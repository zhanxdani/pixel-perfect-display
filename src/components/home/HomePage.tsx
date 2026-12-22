import type { ReactNode } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ContestHomeBanner } from "@/components/contests/ContestHomeBanner";
import { HomeHero } from "@/components/home/HomeHero";
import { HeroCategoryStrip } from "@/components/home/hero/HeroCategoryStrip";
import { HomeBattleSection } from "@/components/home/HomeBattleSection";
import { DestinationsBlock, HomeFeedSkeleton, ToursBlock } from "@/components/home/HomeBlocks";
import { HomeGearSection } from "@/components/home/HomeGearSection";
import { HomeNomadHomesSection } from "@/components/home/HomeNomadHomesSection";
import { LiveFeedSection } from "@/components/home/LiveFeedSection";
import { WorldCollectionsBlock } from "@/components/home/WorldCollectionsBlock";
import { PartnersRow } from "@/components/partners/PartnersRow";
import { HomeFriendsSection } from "@/components/social/HomeFriendsSection";
import { HomeXpCard } from "@/components/xp/HomeXpCard";
import { useReveal } from "@/hooks/use-reveal";
import { useLang } from "@/i18n";
import { useHomeFeed } from "@/lib/carousels";
import { useHomeHero } from "@/lib/hero";
import { useHeroData, type HomeLoaderData } from "@/lib/livingHome";
import type { HomeFeed } from "@/types/carousels";
import type { HeroData } from "@/types/living";
import type { WorldCollection } from "@/lib/world";
import { useFeatured } from "@/lib/featured";

const NO_HERO_DATA: HeroData = { media: null, categories: [] };

/**
 * The home page (/, /en, /ky): hero (on phones with its categories under it),
 * the battle's block (flag «battle»), the partners' row, then the feed in the page's language in three blocks
 * (docs/carousels.md, «Главная»).
 */
export function HomePage({ data }: { data?: HomeLoaderData }) {
  const lang = useLang();
  const titles = useHomeHero(data?.hero).data;
  const heroData = useHeroData(lang, { initial: data?.heroData }).data ?? NO_HERO_DATA;
  // First, so the strip, the hero and every card under it read the loader's marks.
  useFeatured(data?.featured);
  return (
    <>
      <HomeHero {...(titles ? { hero: titles } : {})} data={heroData} />
      <HeroCategoryStrip categories={heroData.categories} toursTotal={heroData.tours_total} />
      {/* «Батл областей» right under the first screen, its boxes kept (docs/battle.md; flag «battle»). */}
      <HomeBattleSection />
      {/* Under the hero: the banners load with the page. */}
      <PartnersRow initial={data?.partners} eager />
      {/* «Мой опыт» above the feed, its height kept (docs/xp.md; flag «battle»). */}
      <HomeXpCard />

      <HomeFeedSections initial={data?.feed} collections={data?.collections} />
    </>
  );
}

function HomeFeedSections({
  initial,
  collections,
}: {
  initial?: HomeFeed | null | undefined;
  collections?: WorldCollection[] | null | undefined;
}) {
  const lang = useLang();
  const feed = useHomeFeed(lang, initial);

  if (feed.isPending) return <HomeFeedSkeleton />;
  if (feed.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void feed.refetch()} />
      </div>
    );
  }

  const { sections, destinations, reviews } = feed.data;
  // Tours, the contest banner while a contest runs, destinations, collections abroad
  // (docs/world-tours.md), «Дом кочевника» (docs/nomad-homes.md), the life of
  // Tourricon, then «Снаряжение» (docs/shop.md).
  return (
    <div className="pb-2 md:pb-4">
      <ToursBlock sections={sections} />
      {/* «У друзей» (docs/social.md): signed in, with something to show; read after the page. */}
      <HomeFriendsSection />
      <Reveal>
        <ContestHomeBanner />
      </Reveal>
      <DestinationsBlock destinations={destinations} />
      <WorldCollectionsBlock initial={collections} />
      {/* «Дом кочевника» (docs/nomad-homes.md): under the collections abroad. */}
      <HomeNomadHomesSection />
      <LiveFeedSection reviews={reviews} />
      <HomeGearSection />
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
