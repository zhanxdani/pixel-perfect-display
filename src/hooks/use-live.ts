import { useEffect, useState, type RefCallback } from "react";

/**
 * Is the tab visible (document.visibilityState). true on the server and in
 * the first render.
 */
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const onVisibility = () => setVisible(document.visibilityState === "visible");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  return visible;
}

/**
 * Is a block «live»: on screen (IntersectionObserver) in a visible tab
 * (document.visibilityState). While it is not, the block gets
 * data-live="off" — CSS stops its animations with animation-play-state
 * (src/components/battle/battle.css) — and its owner stops polling and
 * ticking. true on the server and in the first render: nothing is held back
 * before the browser has measured. A page with several moving parts gives
 * each its own useLive (/battle: the hero, the map, the feed, the race), so a
 * part scrolled away stands still while another is watched.
 */
export function useLive<T extends HTMLElement = HTMLElement>(): {
  /** Goes to the block's `ref`; a block that is mounted later is watched from then on. */
  ref: RefCallback<T>;
  live: boolean;
} {
  const [el, setEl] = useState<T | null>(null);
  const [onScreen, setOnScreen] = useState(true);
  const pageVisible = usePageVisible();

  useEffect(() => {
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOnScreen(!!e?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [el]);

  const live = onScreen && pageVisible;
  useEffect(() => {
    if (el) el.dataset["live"] = live ? "on" : "off";
  }, [el, live]);

  return { ref: setEl, live };
}
