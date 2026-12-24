import { useEffect, useRef, useState } from "react";
import { ImageOff, Images } from "lucide-react";
import { Lightbox } from "@/components/Lightbox";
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
            {`${current + 1} / ${n}`}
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
