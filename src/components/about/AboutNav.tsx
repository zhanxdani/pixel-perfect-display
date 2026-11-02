import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

export type AboutSection = "story" | "team" | "roadmap" | "investors" | "contacts";

/**
 * The page's own navigation, stuck under the site header (never at the
 * bottom: signed-in phones have the tab bar there): pill chips for the
 * sections the page shows, the current one highlighted as it scrolls by.
 * Smooth scroll respects prefers-reduced-motion through the stylesheet.
 */
export function AboutNav({ sections }: { sections: readonly AboutSection[] }) {
  const t = useT().about.nav;
  const [current, setCurrent] = useState<AboutSection>(sections[0] ?? "story");
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const visible = new Map<AboutSection, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const id = e.target.id as AboutSection;
          if (e.isIntersecting) visible.set(id, e.intersectionRatio);
          else visible.delete(id);
        }
        // The first shown section (in page order) that is on screen.
        const next = sections.find((s) => visible.has(s));
        if (next) setCurrent(next);
      },
      { rootMargin: "-35% 0px -55% 0px", threshold: [0, 0.1, 0.5] },
    );
    for (const s of sections) {
      const el = document.getElementById(s);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [sections]);

  // The current chip stays in view on a phone.
  useEffect(() => {
    const chip = list.current?.querySelector<HTMLElement>(`[data-section="${current}"]`);
    chip?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [current]);

  if (sections.length < 2) return null;

  return (
    <nav
      aria-label={t.label}
      className="sticky top-[calc(4rem+var(--banner-h,0px))] z-20 border-b border-border/70 bg-background/85 backdrop-blur-md md:top-[calc(5rem+var(--banner-h,0px))]"
    >
      <ul
        ref={list}
        className="container-page flex gap-2 overflow-x-auto py-2.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {sections.map((s) => (
          <li key={s} data-section={s} className="shrink-0">
            <a
              href={`#${s}`}
              aria-current={current === s ? "location" : undefined}
              className={cn(
                "inline-flex h-10 items-center rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150",
                current === s
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              {t[s]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
