import { useEffect, type RefObject } from "react";

/** Movement before the gesture's direction is decided, px. */
const DECIDE_PX = 4;

/**
 * Sideways swipes on `ref` never scroll the page. touch-action: pan-y leaves
 * vertical scrolling to the browser; Chrome locks a diagonal swipe to one
 * axis, iOS Safari does not, and the page drifts up or down while photos are
 * swiped. Here a touch that starts more sideways than up or down cancels its
 * touchmoves (the swipe itself still gets them), a vertical one scrolls as usual.
 */
export function useSwipeLock(ref: RefObject<HTMLElement | null>, enabled = true) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    let start: { x: number; y: number } | null = null;
    let sideways: boolean | null = null;

    const onStart = (e: TouchEvent) => {
      const t = e.touches.length === 1 ? e.touches[0] : undefined;
      start = t ? { x: t.clientX, y: t.clientY } : null;
      sideways = null;
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t) return;
      if (sideways === null) {
        const dx = Math.abs(t.clientX - start.x);
        const dy = Math.abs(t.clientY - start.y);
        if (dx < DECIDE_PX && dy < DECIDE_PX) return;
        sideways = dx > dy;
      }
      if (sideways && e.cancelable) e.preventDefault();
    };
    const onEnd = () => {
      start = null;
      sideways = null;
    };

    el.addEventListener("touchstart", onStart, { passive: true });
    // Not passive: it has to be able to cancel the page's scrolling.
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [ref, enabled]);
}
