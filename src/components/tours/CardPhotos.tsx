import { useEffect, useRef, useState, type MouseEvent, type TouchEvent } from "react";
import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { useT } from "@/i18n";
import { useSwipeLock } from "@/hooks/use-swipe-lock";
import { trackCardPhotoSwipe } from "@/lib/analytics";
import { CARD_IMAGE_WIDTHS, getImageUrl, getSrcSet } from "@/lib/images";
import { cn } from "@/lib/utils";

const SWIPE_PX = 40;

function useTouchOnly() {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia("(hover: none) and (pointer: coarse)");
    setTouch(mql.matches);
    const on = () => setTouch(mql.matches);
    mql.addEventListener("change", on);
    return () => mql.removeEventListener("change", on);
  }, []);
  return touch;
}

/**
 * Photos of a tour card: dots, hover arrows, swipe. Inside a horizontal
 * carousel on touch devices swiping is off so the two swipes never conflict.
 * Photos after the first load only once the user interacts with the card.
 */
export function CardPhotos({
  tourId,
  photos,
  alt,
  sizes,
  inCarousel = false,
  priority = "lazy",
}: {
  tourId: string;
  photos: string[];
  /** The tour and its place: «Башня Бурана, Бурана»; later photos add «Фото N». */
  alt: string;
  sizes: string;
  inCarousel?: boolean;
  /** The first photo: "lazy" below the fold, "eager" on screen, "high" for the page's main image. */
  priority?: "high" | "eager" | "lazy";
}) {
  const t = useT();
  const list = photos.slice(0, 5);
  const [index, setIndex] = useState(0);
  const [awake, setAwake] = useState(false);
  const touchOnly = useTouchOnly();
  const swipeEnabled = !(inCarousel && touchOnly) && list.length > 1;
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const tracked = useRef(false);
  // A sideways swipe flips the photo and leaves the page where it is (iOS).
  const rootRef = useRef<HTMLDivElement>(null);
  useSwipeLock(rootRef, swipeEnabled);

  const go = (next: number) => {
    const n = Math.max(0, Math.min(list.length - 1, next));
    if (n === index) return;
    setAwake(true);
    setIndex(n);
    if (!tracked.current) {
      tracked.current = true;
      trackCardPhotoSwipe(tourId);
    }
  };

  const stop = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const onTouchStart = (e: TouchEvent) => {
    // In a carousel on a phone the photos can't be swiped: don't load them.
    if (!swipeEnabled) return;
    setAwake(true);
    const t = e.touches[0]!;
    start.current = { x: t.clientX, y: t.clientY };
    swiped.current = false;
  };
  const onTouchEnd = (e: TouchEvent) => {
    if (!swipeEnabled || !start.current) return;
    const t = e.changedTouches[0]!;
    const dx = t.clientX - start.current.x;
    const dy = t.clientY - start.current.y;
    start.current = null;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) {
      swiped.current = true;
      go(index + (dx < 0 ? 1 : -1));
    }
  };
  // A swipe must not open the tour; a plain tap still does.
  const onClickCapture = (e: MouseEvent) => {
    if (swiped.current) {
      swiped.current = false;
      stop(e);
    }
  };

  if (list.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-muted-foreground">
        <ImageOff className="h-6 w-6" />
      </div>
    );
  }

  const arrow =
    "absolute top-1/2 z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-card/95 text-foreground shadow-sm opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:hover)]:flex";

  return (
    <div
      ref={rootRef}
      className="absolute inset-0"
      onMouseEnter={() => setAwake(true)}
      onFocus={() => setAwake(true)}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onClickCapture={onClickCapture}
      style={swipeEnabled ? { touchAction: "pan-y" } : undefined}
    >
      <div
        className="flex h-full transition-transform duration-200 ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(-${index * 100}%)` }}
      >
        {list.map((url, i) =>
          i === 0 || awake ? (
            <img
              key={url + i}
              src={getImageUrl(url, { width: 400 })}
              srcSet={getSrcSet(url, CARD_IMAGE_WIDTHS)}
              sizes={sizes}
              alt={i === 0 ? alt : `${alt} — ${t.gallery.photo.replace("{n}", String(i + 1))}`}
              // Only the first photo loads up front; the rest once the card is used.
              loading={i === 0 ? (priority === "lazy" ? "lazy" : "eager") : "eager"}
              {...(i === 0 && priority === "high" ? { fetchPriority: "high" as const } : {})}
              draggable={false}
              className="h-full w-full shrink-0 object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ) : (
            <div key={url + i} className="h-full w-full shrink-0 bg-muted" />
          ),
        )}
      </div>

      {list.length > 1 ? (
        <>
          {index > 0 ? (
            <button
              type="button"
              aria-label={t.carousel.prev}
              className={cn(arrow, "left-2")}
              onClick={(e) => {
                stop(e);
                go(index - 1);
              }}
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
            </button>
          ) : null}
          {index < list.length - 1 ? (
            <button
              type="button"
              aria-label={t.carousel.next}
              className={cn(arrow, "right-2")}
              onClick={(e) => {
                stop(e);
                go(index + 1);
              }}
            >
              <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
            </button>
          ) : null}
          <div className="absolute inset-x-0 bottom-3 z-10 flex justify-center gap-1.5">
            {list.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={t.gallery.photo.replace("{n}", String(i + 1))}
                aria-current={i === index}
                onClick={(e) => {
                  stop(e);
                  if (swipeEnabled || !touchOnly) go(i);
                }}
                className={cn(
                  "h-1.5 w-1.5 rounded-full bg-card shadow-sm transition-opacity duration-150",
                  i === index ? "opacity-100" : "opacity-50",
                )}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
