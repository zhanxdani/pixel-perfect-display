import { useSyncExternalStore } from "react";

/*
 * Places the ram's button must not cover on a phone (docs/kochkor-helper.md,
 * «Где барашка нет»): such an element passes `kochkorAvoid` as its ref, and
 * while any of them is on screen the button steps aside. The home page's strip
 * of categories is one: swiped from its right edge, it would grab the ram.
 */

let onScreen = 0;
const listeners = new Set<() => void>();

function change(by: number) {
  onScreen = Math.max(0, onScreen + by);
  for (const l of listeners) l();
}

/** A ref callback (React 19: it returns its cleanup). */
export function kochkorAvoid(el: Element | null) {
  if (!el || typeof IntersectionObserver === "undefined") return;
  let visible = false;
  const io = new IntersectionObserver((entries) => {
    const now = entries.some((e) => e.isIntersecting);
    if (now !== visible) {
      visible = now;
      change(now ? 1 : -1);
    }
  });
  io.observe(el);
  return () => {
    io.disconnect();
    if (visible) change(-1);
  };
}

/** Whether an element the ram must not cover is on screen now. */
export function useKochkorAvoided(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => onScreen > 0,
    () => false,
  );
}
