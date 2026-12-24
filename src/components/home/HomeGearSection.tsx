import { CarouselArrows, CarouselRow, SeeAllLink } from "@/components/CarouselSection";
import { ShopItemCard } from "@/components/shop/ShopItemCard";
import { useCarouselControls } from "@/hooks/use-carousel-controls";
import { usePageIdle } from "@/hooks/use-page-idle";
import { useReveal } from "@/hooks/use-reveal";
import { localePath, useLang, useT } from "@/i18n";
import { isIphoneApp } from "@/lib/iosApp";
import { SHOP_PAGE_SIZE, useShopItems, useShopOpen, type ShopSearch } from "@/lib/shop";
import { useSiteFlags } from "@/lib/siteFlags";

/** How many things the home page shows; the rest are a click away. */
const HOME_GEAR_SHOWN = 12;
const ALL: ShopSearch = {};
/** The shop's cards are smaller than a tour's: more of them in a row. */
const GEAR_ITEM = "basis-[62%] pl-3 sm:basis-[38%] md:basis-[30%] lg:basis-1/4 lg:pl-6";

/**
 * «Снаряжение» on the home page, under the reviews (docs/shop.md, «На
 * главной»): the first things of /shop in its order (sort_order, then the
 * newest), as a carousel with «Смотреть все». It reads the same list as the
 * first page of /shop, so that page opens from the cache. Below the hero it
 * waits for the page to be idle; nothing while the section is hidden or empty.
 * The title and spacing are the home blocks' (HomeTabs).
 */
export function HomeGearSection() {
  const lang = useLang();
  const t = useT().home.gear;
  const open = useShopOpen();
  // Rent off on the whole site: the line does not promise it (docs/shop.md, «Прокат выключен»).
  const rentOn = useSiteFlags().shop_rent;
  const idle = usePageIdle();
  const controls = useCarouselControls();
  const revealRef = useReveal<HTMLElement>();
  const items =
    useShopItems(lang, ALL, SHOP_PAGE_SIZE, undefined, open && idle).data?.items.slice(
      0,
      HOME_GEAR_SHOWN,
    ) ?? [];
  // The iPhone app sells nothing (docs/ios-native-plan.md).
  if (!open || items.length === 0 || isIphoneApp()) return null;
  return (
    <section
      ref={revealRef}
      aria-labelledby="home-gear-title"
      className="container-page py-6 md:py-10"
      data-testid="home-gear"
    >
      <div className="flex items-end justify-between gap-4">
        <div className="reveal-title min-w-0">
          <h2 id="home-gear-title" className="h2-display text-foreground max-lg:text-[22px]">
            {t.title}
          </h2>
          <p className="mt-1 text-[15px] text-muted-foreground">{rentOn ? t.text : t.textNoRent}</p>
        </div>
        <div className="flex shrink-0 items-center gap-4">
          <SeeAllLink href={localePath(lang, "/shop")} />
          <CarouselArrows controls={controls} />
        </div>
      </div>
      <CarouselRow
        label={t.title}
        items={items}
        sectionKey="shop"
        controls={controls}
        itemClassName={GEAR_ITEM}
        getKey={(x) => x.id}
        renderItem={(x) => <ShopItemCard item={x} />}
        className="mt-4"
      />
    </section>
  );
}
