import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { WheelGesturesPlugin } from "embla-carousel-wheel-gestures";
import { Carousel, CarouselContent, CarouselItem } from "@/components/ui/carousel";
import { Bone } from "@/components/Skeletons";
import { useCarouselControls, type CarouselControls } from "@/hooks/use-carousel-controls";
import { revealStep, useReveal } from "@/hooks/use-reveal";
import { useT } from "@/i18n";
import { trackCarouselView } from "@/lib/analytics";
import { cn } from "@/lib/utils";

const DEFAULT_ITEM = "basis-[82%] pl-3 sm:basis-[43.5%] lg:basis-1/4 lg:pl-6";

function Header({
  title,
  subtitle,
  seeAllHref,
  children,
}: {
  title: string;
  subtitle?: string | undefined;
  seeAllHref?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="reveal-title min-w-0">
        <h2 className="h2-display text-foreground">{title}</h2>
        {subtitle ? <p className="mt-2 text-[16px] text-muted-foreground">{subtitle}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-4">
        {seeAllHref ? <SeeAllLink href={seeAllHref} /> : null}
        {children}
      </div>
    </div>
  );
}

/** «Смотреть все» next to a carousel's title. */
export function SeeAllLink({ href }: { href: string }) {
  const t = useT();
  return (
    <a
      href={href}
      className="inline-flex min-h-10 items-center text-[15px] font-semibold text-primary hover:underline"
    >
      {t.carousel.seeAll}
    </a>
  );
}

export function CarouselSkeleton({ title, count = 4 }: { title?: string; count?: number }) {
  return (
    <section className="container-page py-10 md:py-12" aria-busy>
      {title ? (
        <h2 className="h2-display text-foreground">{title}</h2>
      ) : (
        <Bone className="h-8 w-56" />
      )}
      <CarouselCardsSkeleton count={count} className="mt-6" />
    </section>
  );
}

/** A row of tour card bones, the size of a carousel's cards. */
export function CarouselCardsSkeleton({
  count = 4,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div className={cn("flex gap-3 overflow-hidden lg:gap-6", className)}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="w-[82%] shrink-0 sm:w-[43.5%] lg:w-[calc(25%-18px)]">
          <div className="overflow-hidden rounded-[16px] border border-border bg-card">
            <Bone className="aspect-[4/3] rounded-none" />
            <div className="flex flex-col gap-3 p-5">
              <Bone className="h-3.5 w-1/3" />
              <Bone className="h-5 w-4/5" />
              <Bone className="mt-2 h-6 w-2/5" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** «Назад» / «Вперёд» of a carousel: from 1024 px, usually next to its title. */
export function CarouselArrows({ controls }: { controls: CarouselControls }) {
  const t = useT();
  const arrow =
    "hidden h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors duration-150 hover:border-foreground/40 disabled:cursor-default disabled:opacity-40 disabled:hover:border-border lg:inline-flex";
  return (
    <div className="hidden items-center gap-2 lg:flex">
      <button
        type="button"
        aria-label={t.carousel.prev}
        className={arrow}
        disabled={!controls.canPrev}
        onClick={() => controls.go(-1)}
      >
        <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
      </button>
      <button
        type="button"
        aria-label={t.carousel.next}
        className={arrow}
        disabled={!controls.canNext}
        onClick={() => controls.go(1)}
      >
        <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
      </button>
    </div>
  );
}

/**
 * The carousel itself, without a section or a title: Embla, wheel gestures,
 * ←/→ on the focused row, carousel_view the first time a third of it is on
 * screen. Each card is a `.carousel-card` (the scroll reveal and the home
 * tabs' switch move it).
 */
export function CarouselRow<T>({
  label,
  items,
  renderItem,
  sectionKey,
  controls,
  itemClassName = DEFAULT_ITEM,
  getKey,
  className,
}: {
  /** The carousel's accessible name: the section's title. */
  label: string;
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  sectionKey: string;
  controls: CarouselControls;
  itemClassName?: string;
  getKey?: (item: T, index: number) => string;
  className?: string;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const { go, reduced, setApi, section } = controls;
  useEffect(() => {
    section.current = sectionKey;
  }, [section, sectionKey]);

  useEffect(() => {
    const el = rowRef.current;
    if (!el || items.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          trackCarouselView(sectionKey, items.length);
          io.disconnect();
        }
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [sectionKey, items.length]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    go(e.key === "ArrowLeft" ? -1 : 1);
  };

  if (items.length === 0) return null;

  return (
    <div ref={rowRef} onKeyDownCapture={onKeyDown} className={className}>
      <Carousel
        setApi={setApi}
        opts={{ align: "start", containScroll: "trimSnaps", duration: reduced ? 1 : 25 }}
        plugins={[WheelGesturesPlugin()]}
        aria-label={label}
        tabIndex={0}
        className="rounded-[16px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4"
      >
        <CarouselContent className="-ml-3 py-1 lg:-ml-6">
          {items.map((item, i) => (
            <CarouselItem key={getKey ? getKey(item, i) : i} className={cn(itemClassName)}>
              <div className="reveal-right carousel-card h-full" style={revealStep(i)}>
                {renderItem(item, i)}
              </div>
            </CarouselItem>
          ))}
        </CarouselContent>
      </Carousel>
    </div>
  );
}

/** A titled carousel section (the tour page's «Похожие туры»). */
export function CarouselSection<T>({
  title,
  subtitle,
  seeAllHref,
  items,
  renderItem,
  sectionKey,
  itemClassName = DEFAULT_ITEM,
  getKey,
}: {
  title: string;
  subtitle?: string | undefined;
  seeAllHref?: string | undefined;
  items: T[];
  renderItem: (item: T, index: number) => ReactNode;
  sectionKey: string;
  itemClassName?: string;
  getKey?: (item: T, index: number) => string;
}) {
  const controls = useCarouselControls();
  // Appears on first scroll into view: the title from the left, the cards from the right.
  const revealRef = useReveal<HTMLElement>();

  if (items.length === 0) return null;

  return (
    <section ref={revealRef} className="container-page py-10 md:py-12">
      <Header title={title} subtitle={subtitle} seeAllHref={seeAllHref}>
        <CarouselArrows controls={controls} />
      </Header>
      <CarouselRow
        label={title}
        items={items}
        renderItem={renderItem}
        sectionKey={sectionKey}
        controls={controls}
        itemClassName={itemClassName}
        {...(getKey ? { getKey } : {})}
        className="mt-6"
      />
    </section>
  );
}
