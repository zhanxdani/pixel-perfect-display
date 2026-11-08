import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, ImageOff, Images, X } from "lucide-react";
import { HideTabBar } from "@/components/app-shell/HideTabBar";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { useSwipeLock } from "@/hooks/use-swipe-lock";
import { useT } from "@/i18n";
import { GALLERY_IMAGE_WIDTHS, getImageUrl, getSrcSet } from "@/lib/images";
import { cn } from "@/lib/utils";

function Img({
  url,
  eager,
  sizes,
  className,
  alt = "",
}: {
  url: string;
  eager?: boolean;
  sizes: string;
  className?: string;
  alt?: string;
}) {
  return (
    <img
      src={getImageUrl(url, { width: 800 })}
      srcSet={getSrcSet(url, GALLERY_IMAGE_WIDTHS)}
      sizes={sizes}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      {...(eager ? { fetchPriority: "high" as const } : {})}
      draggable={false}
      className={cn("h-full w-full object-cover", className)}
    />
  );
}

const counter = (i: number, n: number) => `${i + 1} / ${n}`;

// The first photo is in both the phone and the desktop layout; the same sizes
// make the browser pick the same file, so it downloads once.
const FIRST_PHOTO_SIZES = "(min-width: 1024px) 420px, (min-width: 768px) 50vw, 100vw";

/** Tour page photos: large photo + 2×2 grid on desktop, swipeable on mobile, full-screen lightbox. */
export function TourGallery({ photos, title }: { photos: string[]; title: string }) {
  const dict = useT();
  // «Башня Бурана», then «Башня Бурана — Фото 2»… (docs/seo.md, «alt»).
  const photoAlt = (i: number) =>
    i === 0 ? title : `${title} — ${dict.gallery.photo.replace("{n}", String(i + 1))}`;
  const [open, setOpen] = useState<number | null>(null);
  // The photo that opened the lightbox gets the focus back when it closes.
  const opener = useRef<HTMLElement | null>(null);
  const openAt = (i: number, el: HTMLElement) => {
    opener.current = el;
    setOpen(i);
  };
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  // Swiping the phone gallery never moves the page (iOS).
  const mobileRef = useRef<HTMLDivElement>(null);
  useSwipeLock(mobileRef, photos.length > 1);

  useEffect(() => {
    if (!api) return;
    const on = () => setCurrent(api.selectedScrollSnap());
    api.on("select", on);
    return () => void api.off("select", on);
  }, [api]);

  if (photos.length === 0) {
    return (
      <div className="flex aspect-[16/9] items-center justify-center rounded-[20px] bg-muted text-muted-foreground">
        <ImageOff className="h-8 w-8" />
      </div>
    );
  }

  const n = photos.length;
  const tiles = photos.slice(1, 5);

  return (
    <>
      {/* Mobile */}
      <div ref={mobileRef} className="relative md:hidden">
        <Carousel
          setApi={setApi}
          opts={{ align: "start" }}
          aria-label={title}
          className="overflow-hidden rounded-[16px]"
        >
          <CarouselContent className="-ml-0">
            {photos.map((url, i) => (
              <CarouselItem key={url + i} className="pl-0">
                <button
                  type="button"
                  onClick={(e) => openAt(i, e.currentTarget)}
                  aria-label={dict.gallery.photo.replace("{n}", String(i + 1))}
                  className="block aspect-[4/3] w-full bg-muted"
                >
                  <Img
                    url={url}
                    eager={i === 0}
                    sizes={i === 0 ? FIRST_PHOTO_SIZES : "100vw"}
                    alt={photoAlt(i)}
                  />
                </button>
              </CarouselItem>
            ))}
          </CarouselContent>
        </Carousel>
        {n > 1 ? (
          <span className="pointer-events-none absolute bottom-3 right-3 rounded-full bg-foreground/70 px-2.5 py-1 text-[12px] font-semibold text-card">
            {counter(current, n)}
          </span>
        ) : null}
      </div>

      {/* Desktop */}
      <div
        className={cn(
          "hidden aspect-[16/9] gap-2 overflow-hidden rounded-[20px] md:grid",
          tiles.length > 0 ? "grid-cols-4 grid-rows-2" : "grid-cols-1",
        )}
      >
        <button
          type="button"
          onClick={(e) => openAt(0, e.currentTarget)}
          aria-label={dict.gallery.photo.replace("{n}", "1")}
          className={cn("bg-muted", tiles.length > 0 && "col-span-2 row-span-2")}
        >
          <Img
            url={photos[0]!}
            eager
            sizes={FIRST_PHOTO_SIZES}
            alt={title}
            className="transition-opacity duration-150 hover:opacity-90"
          />
        </button>
        {tiles.map((url, k) => {
          const i = k + 1;
          const last = k === tiles.length - 1;
          return (
            <div
              key={url + i}
              className={cn(
                "relative bg-muted",
                // The right half is 2×2: one tile fills it, two stack as full-width
                // rows, three put the last one on a full-width row, four fill the cells.
                tiles.length === 1 && "col-span-2 row-span-2",
                tiles.length === 2 && "col-span-2",
                tiles.length === 3 && k === 2 && "col-span-2",
              )}
            >
              <button
                type="button"
                onClick={(e) => openAt(i, e.currentTarget)}
                aria-label={dict.gallery.photo.replace("{n}", String(i + 1))}
                className="block h-full w-full"
              >
                <Img
                  url={url}
                  sizes="(min-width: 1024px) 210px, 25vw"
                  alt={photoAlt(i)}
                  className="transition-opacity duration-150 hover:opacity-90"
                />
              </button>
              {last ? (
                <button
                  type="button"
                  onClick={(e) => openAt(0, e.currentTarget)}
                  className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 py-1.5 text-[13px] font-semibold text-foreground shadow-sm hover:bg-muted"
                >
                  <Images className="h-4 w-4" strokeWidth={1.5} />
                  {dict.gallery.showAll}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <Lightbox photos={photos} title={title} index={open} onIndex={setOpen} returnFocus={opener} />
    </>
  );
}

function Lightbox({
  photos,
  title,
  index,
  onIndex,
  returnFocus,
}: {
  photos: string[];
  title: string;
  index: number | null;
  onIndex: (i: number | null) => void;
  returnFocus: { current: HTMLElement | null };
}) {
  const dict = useT();
  const n = photos.length;
  const start = useRef<{ x: number; y: number; at: number } | null>(null);
  const go = useCallback(
    (d: number) => {
      if (index === null) return;
      onIndex((index + d + n) % n);
    },
    [index, n, onIndex],
  );

  // A swipe: sideways changes the photo, down closes. A quick flick counts
  // too (speed over 0.11 px/ms), not only a long drag.
  const onTouchStart = (e: TouchEvent) => {
    const t = e.touches[0]!;
    start.current = { x: t.clientX, y: t.clientY, at: e.timeStamp };
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (start.current === null) return;
    const t = e.changedTouches[0]!;
    const dx = t.clientX - start.current.x;
    const dy = t.clientY - start.current.y;
    const ms = Math.max(1, e.timeStamp - start.current.at);
    start.current = null;
    const flick = (d: number) => Math.abs(d) > 40 || Math.abs(d) / ms > 0.11;
    if (Math.abs(dy) > Math.abs(dx)) {
      if (dy > 0 && flick(dy)) onIndex(null);
      return;
    }
    if (flick(dx)) go(dx < 0 ? 1 : -1);
  };

  const btn =
    "absolute z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-card/10 text-card transition-colors duration-150 hover:bg-card/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-card";

  return (
    <Dialog.Root open={index !== null} onOpenChange={(o) => !o && onIndex(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-foreground/95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:duration-200 data-[state=closed]:duration-150" />
        {/* Opens from 95 % like the other dialogs; photo to photo stays instant (keys and swipes). */}
        <Dialog.Content
          className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:duration-200 data-[state=closed]:duration-150"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") go(-1);
            if (e.key === "ArrowRight") go(1);
          }}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          aria-describedby={undefined}
          // Back to the photo that was clicked (also where clicks don't focus buttons, like Safari).
          onCloseAutoFocus={(e) => {
            if (!returnFocus.current) return;
            e.preventDefault();
            returnFocus.current.focus();
          }}
        >
          <HideTabBar />
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {index !== null ? (
            <img
              key={index}
              src={getImageUrl(photos[index]!, { width: 1600 })}
              srcSet={getSrcSet(photos[index]!, GALLERY_IMAGE_WIDTHS)}
              sizes="100vw"
              alt={dict.gallery.photo.replace("{n}", String(index + 1))}
              className="max-h-[86dvh] max-w-[92vw] select-none object-contain"
              draggable={false}
            />
          ) : null}
          <Dialog.Close
            aria-label={dict.gallery.close}
            className={cn(
              btn,
              "right-[max(1rem,env(safe-area-inset-right))] top-[max(1rem,env(safe-area-inset-top))]",
            )}
          >
            <X className="h-5 w-5" strokeWidth={1.5} />
          </Dialog.Close>
          {n > 1 ? (
            <>
              <button
                type="button"
                aria-label={dict.carousel.prev}
                onClick={() => go(-1)}
                className={cn(btn, "left-4 top-1/2 -translate-y-1/2")}
              >
                <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                aria-label={dict.carousel.next}
                onClick={() => go(1)}
                className={cn(btn, "right-4 top-1/2 -translate-y-1/2")}
              >
                <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
              </button>
              <span className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 text-[14px] font-semibold text-card">
                {index !== null ? counter(index, n) : null}
              </span>
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
