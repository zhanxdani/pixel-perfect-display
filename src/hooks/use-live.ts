import { useEffect, useRef, useState, type RefObject } from "react";

/**
 * Is a block «live»: on screen (IntersectionObserver) in a visible tab
 * (document.visibilityState). While it is not, the block gets
 * data-live="off" — CSS stops its animations with animation-play-state
 * (src/components/battle/battle.css) — and its owner stops polling and
 * ticking. true on the server and in the first render: nothing is held back
 * before the browser has measured.
 */
export function useLive<T extends HTMLElement = HTMLElement>(): {
  ref: RefObject<T | null>;
  live: boolean;
} {
  const ref = useRef<T | null>(null);
  const [onScreen, setOnScreen] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);

  useEffect(() => {
    const el = ref.current;
    const onVisibility = () => setPageVisible(document.visibilityState === "visible");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    let io: IntersectionObserver | undefined;
    if (el && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(([e]) => setOnScreen(!!e?.isIntersecting));
      io.observe(el);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      io?.disconnect();
    };
  }, []);

  const live = onScreen && pageVisible;
  useEffect(() => {
    const el = ref.current;
    if (el) el.dataset["live"] = live ? "on" : "off";
  }, [live]);

  return { ref, live };
}
