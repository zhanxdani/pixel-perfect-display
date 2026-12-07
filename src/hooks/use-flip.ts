import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type Spot = { left: number; top: number };

/**
 * Where the items stand in `root`, by layout (offsetLeft / offsetTop), not by
 * what is painted: an item's own transform — a FLIP in flight, a CSS entrance
 * (battle-feed-in) — does not move its spot. Items that are not laid out
 * (display: none) have none.
 */
function measure(root: HTMLElement): Map<string, Spot> {
  const next = new Map<string, Spot>();
  for (const el of root.querySelectorAll<HTMLElement>("[data-flip]")) {
    const parent = el.offsetParent;
    if (!parent) continue;
    const inRoot = parent === root;
    const beside = !inRoot && parent === root.offsetParent;
    next.set(el.dataset["flip"]!, {
      left: el.offsetLeft - (beside ? root.offsetLeft : 0),
      top: el.offsetTop - (beside ? root.offsetTop : 0),
    });
  }
  return next;
}

/**
 * Items that change places glide to the new one (FLIP): measure where each
 * [data-flip] child of `container` stands after the change, put it back where
 * it stood with a transform, then let the transform go under a transition.
 * Only transform moves — no layout work per frame. `order` is the items' keys
 * in their order («chui,naryn,…»): the hook runs when it changes. The first
 * render and prefers-reduced-motion move nothing. An item must not hold a
 * transform from a finished CSS animation (fill-mode forwards / both): it
 * would stand over the inline transform of the move.
 */
export function useFlip(container: RefObject<HTMLElement | null>, order: string, ms = 900) {
  const spots = useRef(new Map<string, Spot>());

  useIsoLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const items = [...root.querySelectorAll<HTMLElement>("[data-flip]")];
    for (const el of items) {
      el.style.transition = "none";
      el.style.transform = "";
    }
    const prev = spots.current;
    const next = measure(root);
    spots.current = next;
    if (prev.size === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const moved: HTMLElement[] = [];
    for (const el of items) {
      const key = el.dataset["flip"]!;
      const a = prev.get(key);
      const b = next.get(key);
      if (!a || !b) continue;
      const dx = a.left - b.left;
      const dy = a.top - b.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      el.style.willChange = "transform";
      moved.push(el);
    }
    if (moved.length === 0) return;
    // The browser must see the inverted place before the transition starts.
    void root.offsetWidth;
    const frame = requestAnimationFrame(() => {
      for (const el of moved) {
        el.style.transition = `transform ${ms}ms var(--ease-out)`;
        el.style.transform = "";
      }
    });
    // will-change only while the move lasts.
    const done = window.setTimeout(() => {
      for (const el of moved) el.style.willChange = "";
    }, ms + 100);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(done);
      for (const el of moved) el.style.willChange = "";
    };
  }, [container, order, ms]);

  // A new width moves the items without a change of order: measure again.
  useEffect(() => {
    const root = container.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      spots.current = measure(root);
    });
    ro.observe(root);
    return () => ro.disconnect();
  }, [container]);
}
