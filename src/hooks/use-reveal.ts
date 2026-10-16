import { useCallback, type CSSProperties } from "react";

/*
 * Sections that appear as they scroll into view (docs/living-home.md,
 * «Анимации прокрутки»). One IntersectionObserver for the whole page.
 *
 * A section that is off screen when the observer first sees it gets
 * data-reveal="hidden"; when it comes into view, "shown", and CSS
 * (src/components/motion/motion.css) moves its parts in: .reveal-title from
 * the left, .reveal-up from below, .reveal-right from the right, the first
 * six with a 60 ms step (--reveal-i). Once per section and page view.
 *
 * Nothing changes for a section that is already on screen, without
 * IntersectionObserver, or with prefers-reduced-motion: the content is simply
 * there. The server's HTML has no attribute, so nothing waits for JavaScript.
 */

let observer: IntersectionObserver | null = null;
/** Sections the observer has reported at least once. */
const seen = new WeakSet<Element>();

function reveal(entries: IntersectionObserverEntry[]) {
  for (const e of entries) {
    const el = e.target as HTMLElement;
    const first = !seen.has(el);
    seen.add(el);
    // On screen from the start (even just its top edge): stays as it is.
    const onScreen =
      first && e.boundingClientRect.top < window.innerHeight && e.boundingClientRect.bottom > 0;
    if (e.isIntersecting || onScreen) {
      if (!first) el.dataset["reveal"] = "shown";
      observer?.unobserve(el);
    } else if (first) {
      el.dataset["reveal"] = "hidden";
    }
  }
}

/** A ref for a section that should appear on scroll. */
export function useReveal<T extends HTMLElement = HTMLElement>() {
  return useCallback((el: T | null) => {
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    observer ??= new IntersectionObserver(reveal, { rootMargin: "0px 0px -8% 0px" });
    const io = observer;
    io.observe(el);
    return () => io.unobserve(el);
  }, []);
}

/** The step of the first six items: style={revealStep(i)}. */
export const revealStep = (index: number) =>
  ({ "--reveal-i": Math.min(index, 6) }) as CSSProperties;
