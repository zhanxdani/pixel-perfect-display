import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { WheelGesturesPlugin } from "embla-carousel-wheel-gestures";
import { Carousel, CarouselContent, CarouselItem, type CarouselApi } from "@/components/ui/carousel";
import { Bone } from "@/components/Skeletons";
import { revealStep, useReveal } from "@/hooks/use-reveal";
import { useT } from "@/i18n";
import { trackCarouselScroll, trackCarouselView } from "@/lib/analytics";
import { cn } from "@/lib/utils";

const DEFAULT_ITEM = "basis-[82%] pl-3 sm:basis-[43.5%] lg:basis-1/4 lg:pl-6";

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return reduced;
}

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
  const t = useT();
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="reveal-title min-w-0">
        <h2 className="h2-display text-foreground">{title}</h2>
        {subtitle ? <p className="mt-2 text-[16px] text-muted-foreground">{subtitle}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-4">
        {seeAllHref ? (
          <a
            href={seeAllHref}
            className="inline-flex min-h-10 items-center text-[15px] font-semibold text-primary hover:underline"
          >
            {t.carousel.seeAll}
          </a>
        ) : null}
        {children}
      </div>
    </div>
  );
}

export function CarouselSkeleton({ title, count = 4 }: { title?: string; count?: number }) {
  return (
    <section className="container-page py-10 md:py-12" aria-busy>
      {title ? <h2 className="h2-display text-foreground">{title}</h2> : <Bone className="h-8 w-56" />}
      <div className="mt-6 flex gap-3 overflow-hidden lg:gap-6">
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
    </section>
  );
}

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
  const t = useT();
  const [api, setApi] = useState<CarouselApi>();
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const scrolled = useRef(false);
  // Appears on first scroll into view: the title from the left, the cards from the right.
  const revealRef = useReveal<HTMLElement>();
  const setSection = useCallback(
    (el: HTMLElement | null) => {
      sectionRef.current = el;
      const stop = revealRef(el);
      return () => {
        stop?.();
        sectionRef.current = null;
      };
    },
    [revealRef],
  );

  const markScroll = useCallback(() => {
    if (scrolled.current) return;
    scrolled.current = true;
    trackCarouselScroll(sectionKey);
  }, [sectionKey]);

  useEffect(() => {
    if (!api) return;
    const update = () => {
      setCanPrev(api.canScrollPrev());
      setCanNext(api.canScrollNext());
    };
    update();
    api.on("select", update).on("reInit", update);
    // Only real movement counts: a tap on a card (pointerDown) is not a scroll.
    const onScroll = () => markScroll();
    api.on("scroll", onScroll);
    return () => {
      api.off("select", update).off("reInit", update);
      api.off("scroll", onScroll);
    };
  }, [api, markScroll]);

  useEffect(() => {
    const el = sectionRef.current;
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

  const go = useCallback(
    (dir: -1 | 1) => {
      if (!api) return;
      markScroll();
      if (dir < 0) api.scrollPrev(reduced);
      else api.scrollNext(reduced);
    },
    [api, reduced, markScroll],
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    go(e.key === "ArrowLeft" ? -1 : 1);
  };

  if (items.length === 0) return null;

  const arrow =
    "hidden h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors duration-150 hover:border-foreground/40 disabled:cursor-default disabled:opacity-40 disabled:hover:border-border lg:inline-flex";

  return (
    <section ref={setSection} className="container-page py-10 md:py-12">
      <Header title={title} subtitle={subtitle} seeAllHref={seeAllHref}>
        <div className="hidden items-center gap-2 lg:flex">
          <button type="button" aria-label={t.carousel.prev} className={arrow} disabled={!canPrev} onClick={() => go(-1)}>
            <ArrowLeft className="h-4 w-4" strokeWidth={1.5} />
          </button>
          <button type="button" aria-label={t.carousel.next} className={arrow} disabled={!canNext} onClick={() => go(1)}>
            <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>
      </Header>
      <div onKeyDownCapture={onKeyDown} className="mt-6">
        <Carousel
          setApi={setApi}
          opts={{ align: "start", containScroll: "trimSnaps", duration: reduced ? 1 : 25 }}
          plugins={[WheelGesturesPlugin()]}
          aria-label={title}
          tabIndex={0}
          className="rounded-[16px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4"
        >
          <CarouselContent className="-ml-3 py-1 lg:-ml-6">
            {items.map((item, i) => (
              <CarouselItem key={getKey ? getKey(item, i) : i} className={cn(itemClassName)}>
                <div className="reveal-right h-full" style={revealStep(i)}>
                  {renderItem(item, i)}
                </div>
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
      </div>
    </section>
  );
}
