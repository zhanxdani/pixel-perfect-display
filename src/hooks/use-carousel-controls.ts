import { useCallback, useEffect, useRef, useState } from "react";
import type { CarouselApi } from "@/components/ui/carousel";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { trackCarouselScroll } from "@/lib/analytics";

/**
 * One carousel's state, shared by its arrows (wherever they stand) and its
 * row: the Embla API, whether it can move, and carousel_scroll for the
 * section the row shows (`section`, set by CarouselRow).
 */
export function useCarouselControls() {
  const [api, setApi] = useState<CarouselApi>();
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const reduced = useReducedMotion();
  const section = useRef("");

  useEffect(() => {
    if (!api) return;
    const update = () => {
      setCanPrev(api.canScrollPrev());
      setCanNext(api.canScrollNext());
    };
    update();
    // Only real movement counts: a tap on a card (pointerDown) is not a scroll.
    const onScroll = () => trackCarouselScroll(section.current);
    api.on("select", update).on("reInit", update).on("scroll", onScroll);
    return () => {
      api.off("select", update).off("reInit", update).off("scroll", onScroll);
    };
  }, [api]);

  const go = useCallback(
    (dir: -1 | 1) => {
      if (!api) return;
      trackCarouselScroll(section.current);
      if (dir < 0) api.scrollPrev(reduced);
      else api.scrollNext(reduced);
    },
    [api, reduced],
  );

  return { setApi, canPrev, canNext, go, reduced, section };
}

export type CarouselControls = ReturnType<typeof useCarouselControls>;
