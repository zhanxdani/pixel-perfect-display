import { CarouselArrows, CarouselRow, SeeAllLink } from "@/components/CarouselSection";
import { HotelCard } from "@/components/hotels/guest/HotelCard";
import { useCarouselControls } from "@/hooks/use-carousel-controls";
import { usePageIdle } from "@/hooks/use-page-idle";
import { useReveal } from "@/hooks/use-reveal";
import { localePath, useLang, useT } from "@/i18n";
import { HOTELS_PAGE_SIZE, useHotels, type HotelsSearch } from "@/lib/hotels";
import { useHotelsOn } from "@/lib/hotelsCategory";

/** How many properties the home page shows; the rest are a click away. */
const HOME_HOTELS_SHOWN = 12;
const ALL: HotelsSearch = {};
const HOTEL_ITEM = "basis-[78%] pl-3 sm:basis-[46%] md:basis-[38%] lg:basis-1/3 lg:pl-6";

/**
 * «Отели» on the home page, under the collections abroad (docs/hotels-plan.md,
 * О5): the first properties of /hotels, whose first page then opens from the
 * cache. It waits for the page to be idle; nothing with the flag «hotels» off or
 * while there is no property.
 */
export function HomeHotelsSection() {
  const lang = useLang();
  const t = useT().hotels.guest;
  const on = useHotelsOn();
  const idle = usePageIdle();
  const controls = useCarouselControls();
  const revealRef = useReveal<HTMLElement>();
  const items =
    useHotels(lang, ALL, HOTELS_PAGE_SIZE, null, on && idle).data?.items.slice(
      0,
      HOME_HOTELS_SHOWN,
    ) ?? [];
  if (!on || items.length === 0) return null;
  return (
    <section
      ref={revealRef}
      aria-labelledby="home-hotels-title"
      className="container-page py-6 md:py-10"
      data-testid="home-hotels"
    >
      <div className="flex items-end justify-between gap-4">
        <div className="reveal-title min-w-0">
          <h2 id="home-hotels-title" className="h2-display text-foreground max-lg:text-[22px]">
            {t.title}
          </h2>
          <p className="mt-1 text-[15px] text-muted-foreground">{t.homeText}</p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <SeeAllLink href={localePath(lang, "/hotels")} />
          <CarouselArrows controls={controls} />
        </div>
      </div>
      <CarouselRow
        label={t.title}
        items={items}
        sectionKey="hotels"
        controls={controls}
        itemClassName={HOTEL_ITEM}
        getKey={(h) => h.id}
        renderItem={(h) => <HotelCard hotel={h} search={ALL} />}
        className="mt-4"
      />
    </section>
  );
}
