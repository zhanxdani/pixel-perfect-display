import { Link } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import {
  CarouselArrows,
  CarouselCardsSkeleton,
  CarouselRow,
  SeeAllLink,
} from "@/components/CarouselSection";
import { DestinationTile, FeedTourCard } from "@/components/home/HomeFeedBlocks";
import { HomeTabs } from "@/components/home/HomeTabs";
import { Bone } from "@/components/Skeletons";
import { useCarouselControls } from "@/hooks/use-carousel-controls";
import { revealStep, useReveal } from "@/hooks/use-reveal";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { localePath, routeTo, useLang, useT } from "@/i18n";
import { trackCarouselView, trackDestinationsExpand, trackHomeTabSelect } from "@/lib/analytics";
import { orderSections } from "@/lib/carousels";
import { cn } from "@/lib/utils";
import type { Destination, HomeSection, TourCardData } from "@/types/carousels";

/*
 * The home page under the hero (docs/carousels.md, «Главная»): «Туры на
 * Tourricon» — the feed's sections as tabs over one carousel — and «Популярные
 * направления» as a grid that opens in place. «Что происходит на Tourricon»
 * is LiveFeedSection.
 */

/** «Туры на Tourricon»: a tab per feed section, one carousel, «Смотреть все» of the chosen tab. */
export function ToursBlock({ sections }: { sections: HomeSection[] }) {
  const lang = useLang();
  const t = useT();
  const controls = useCarouselControls();
  const ordered = orderSections(sections);
  if (ordered.length === 0) return null;

  const titleOf = (s: HomeSection) => t.home.sectionTitles[s.key] ?? s.title;
  const byKey = new Map(ordered.map((s) => [s.key as string, s]));

  return (
    <HomeTabs
      id="home-tours"
      // One section: its own title, no pills.
      title={ordered.length === 1 ? titleOf(ordered[0]!) : t.home.toursTitle}
      storageKey="tourricon:home-tab:tours"
      onChange={(key) => trackHomeTabSelect("tours", key)}
      headerExtra={(key) => {
        const s = byKey.get(key);
        return (
          <>
            {s ? <SeeAllLink href={`${localePath(lang, "/tours")}?${s.see_all_query}`} /> : null}
            <CarouselArrows controls={controls} />
          </>
        );
      }}
      tabs={ordered.map((s) => ({
        key: s.key,
        label: t.home.sectionTabs[s.key] ?? titleOf(s),
        content: (shown) =>
          shown ? (
            <CarouselRow
              label={titleOf(s)}
              items={s.items}
              sectionKey={s.key}
              controls={controls}
              getKey={(x) => x.id}
              renderItem={(x, i) => <FeedTourCard tour={x} sectionKey={s.key} index={i} />}
            />
          ) : (
            <TourLinks items={s.items} />
          ),
      }))}
    />
  );
}

/** A tab that is not shown: its tours as plain links, so every tour is in the page's HTML. */
function TourLinks({ items }: { items: TourCardData[] }) {
  const lang = useLang();
  return (
    <ul>
      {items.map((x) => (
        <li key={x.id}>
          <Link to={routeTo(lang, "/tours/$slug")} params={{ slug: x.slug }}>
            {x.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Tiles shown before «Показать все направления» (one row on a computer). */
const DESTINATIONS_FIRST = 4;

/** «Популярные направления»: a grid of the first four; the rest open in place. */
export function DestinationsBlock({ destinations }: { destinations: Destination[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const reduced = useReducedMotion();
  const moreId = useId();
  const sectionRef = useRef<HTMLElement | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const revealRef = useReveal<HTMLElement>();
  const setSection = useCallback(
    (el: HTMLElement | null) => {
      sectionRef.current = el;
      return revealRef(el);
    },
    [revealRef],
  );
  const count = destinations.length;

  // carousel_view, as when this was a carousel: once, when a third is on screen.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || count === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          trackCarouselView("destinations", count);
          io.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [count]);

  if (count === 0) return null;
  const first = destinations.slice(0, DESTINATIONS_FIRST);
  const rest = destinations.slice(DESTINATIONS_FIRST);

  const toggle = () => {
    if (!open) {
      setOpen(true);
      trackDestinationsExpand();
      return;
    }
    // Closing: if the button would end up above the screen (under the header), bring it back.
    const button = buttonRef.current;
    const more = moreRef.current;
    if (button && more) {
      const top = button.getBoundingClientRect().top - more.offsetHeight;
      if (top < 80) window.scrollBy({ top: top - 120, behavior: reduced ? "instant" : "smooth" });
    }
    setOpen(false);
  };

  const grid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";
  return (
    <section
      ref={setSection}
      id="destinations"
      aria-labelledby="home-destinations-title"
      className="container-page scroll-mt-24 py-6 md:py-10"
    >
      <h2
        id="home-destinations-title"
        className="reveal-title h2-display text-foreground max-lg:text-[22px]"
      >
        {t.home.destinationsTitle}
      </h2>
      <ul className={cn(grid, "mt-4")}>
        {first.map((d, i) => (
          <li key={d.location_slug} className="reveal-up" style={revealStep(i)}>
            <DestinationTile d={d} />
          </li>
        ))}
      </ul>
      {rest.length > 0 ? (
        <>
          {/* In the HTML from the start; out of reach (inert) while closed. */}
          <div
            ref={moreRef}
            id={moreId}
            className="home-more"
            data-open={open}
            inert={!open}
            aria-hidden={!open}
          >
            <div>
              <ul className={cn(grid, "pt-3")}>
                {rest.map((d, i) => (
                  <li
                    key={d.location_slug}
                    className="home-more-item"
                    style={{ "--more-i": i } as CSSProperties}
                  >
                    <DestinationTile d={d} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={open}
            aria-controls={moreId}
            onClick={toggle}
            className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary forced-colors:border forced-colors:border-[ButtonText]"
          >
            {open ? t.home.destinationsLess : t.home.destinationsAll.replace("{n}", String(count))}
            <ChevronDown
              aria-hidden
              className={cn(
                "h-4 w-4 transition-transform duration-200 motion-reduce:transition-none",
                open && "rotate-180",
              )}
            />
          </button>
        </>
      ) : null}
    </section>
  );
}

/** The feed while it loads: the same blocks' shapes, so nothing moves when it comes. */
export function HomeFeedSkeleton() {
  return (
    <div aria-busy>
      <section className="container-page py-6 md:py-10">
        <Bone className="h-[26px] w-56 lg:h-[38px]" />
        <div className="mt-2 flex gap-2 overflow-hidden pb-3 pt-1">
          {["w-[112px]", "w-[84px]", "w-[96px]", "w-[132px]"].map((w) => (
            <Bone key={w} className={cn("h-9 shrink-0 rounded-full", w)} />
          ))}
        </div>
        <CarouselCardsSkeleton className="mt-1" />
      </section>
      <section className="container-page py-6 md:py-10">
        <Bone className="h-[26px] w-64 lg:h-[38px]" />
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Bone key={i} className="aspect-[4/5] rounded-[16px]" />
          ))}
        </div>
        <Bone className="mt-4 h-12 w-full rounded-[12px]" />
      </section>
      <section className="container-page py-6 md:py-10">
        <Bone className="h-[26px] w-72 lg:h-[38px]" />
        <div className="mt-2 flex gap-2 overflow-hidden pb-3 pt-1">
          {["w-[84px]", "w-[132px]"].map((w) => (
            <Bone key={w} className={cn("h-9 shrink-0 rounded-full", w)} />
          ))}
        </div>
        <div className="mt-1 flex gap-3 overflow-hidden lg:gap-6">
          {[0, 1, 2].map((i) => (
            <Bone
              key={i}
              className="h-[300px] w-[82%] shrink-0 rounded-[16px] sm:w-[43.5%] lg:w-[calc(33.333%-16px)]"
            />
          ))}
        </div>
      </section>
    </div>
  );
}
