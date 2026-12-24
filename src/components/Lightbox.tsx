import { useCallback, useRef, type TouchEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { HideTabBar } from "@/components/app-shell/HideTabBar";
import { useT } from "@/i18n";
import { GALLERY_IMAGE_WIDTHS, getImageUrl, getSrcSet } from "@/lib/images";
import { cn } from "@/lib/utils";

/** «2 / 8». */
const counter = (i: number, n: number) => `${i + 1} / ${n}`;

/**
 * Photos over the whole screen, one at a time: the arrows, the keys, a swipe
 * sideways; a swipe down, the cross and Escape close it. `index` null: closed.
 * Used by a tour's page and by the places of «Отели».
 */
export function Lightbox({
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
              <span className="absolute bottom-[max(1.25rem,var(--safe-bottom))] left-1/2 -translate-x-1/2 text-[14px] font-semibold text-card">
                {index !== null ? counter(index, n) : null}
              </span>
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
