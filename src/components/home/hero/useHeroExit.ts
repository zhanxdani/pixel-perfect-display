import { useEffect, type RefObject } from "react";

/**
 * The hero's exit on scroll (motion.css, «The hero leaves») for browsers
 * without CSS scroll-driven animations: the same values, set from one passive
 * scroll listener that reads scrollY once per frame. It listens only while the
 * hero is on screen; once the hero has gone, it stays in its final state.
 */
export function useHeroExit(sectionRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || CSS.supports("animation-timeline: view()")) return;
    const media = section.querySelector<HTMLElement>(".hero-exit-media");
    const content = section.querySelector<HTMLElement>(".hero-exit-content");
    if (!media || !content) return;
    const reducedQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

    let top = 0;
    let height = 1;
    let frame = 0;
    let last = -1;
    const apply = () => {
      frame = 0;
      const p = reducedQuery.matches
        ? 0
        : Math.min(1, Math.max(0, (window.scrollY - top) / height));
      if (p === last) return;
      last = p;
      media.style.transform = p ? `translate3d(0, ${p * 30}%, 0) scale(${1 + 0.06 * p})` : "";
      content.style.opacity = p ? String(Math.max(0, 1 - p / 0.6)) : "";
      content.style.transform = p ? `translate3d(0, ${-64 * p}px, 0)` : "";
    };
    const onScroll = () => {
      frame ||= requestAnimationFrame(apply);
    };
    const measure = () => {
      const r = section.getBoundingClientRect();
      top = r.top + window.scrollY;
      height = r.height || 1;
      onScroll();
    };

    let listening = false;
    const io = new IntersectionObserver(([e]) => {
      const on = !!e?.isIntersecting;
      if (on === listening) return;
      listening = on;
      if (on) window.addEventListener("scroll", onScroll, { passive: true });
      else window.removeEventListener("scroll", onScroll);
      onScroll();
    });
    const ro = new ResizeObserver(measure);
    io.observe(section);
    ro.observe(section);
    reducedQuery.addEventListener("change", onScroll);
    return () => {
      io.disconnect();
      ro.disconnect();
      reducedQuery.removeEventListener("change", onScroll);
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [sectionRef]);
}
