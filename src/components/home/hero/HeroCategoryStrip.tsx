import { Link } from "@tanstack/react-router";
import { CategoryIcon } from "@/components/home/hero/CategoryIcon";
import { categoryCatalogHref } from "@/components/home/hero/rows";
import { count, UNITS, useLang, useT } from "@/i18n";
import { trackHeroCategoryClick } from "@/lib/analytics";
import type { HeroCategory } from "@/types/living";

/**
 * Phones only (docs/living-home.md, «Mobile»): the hero's categories as one
 * row of icons right under it, in the same order, each in a round mint
 * button with a soft green glow (.neon-dot in styles.css). It swipes
 * sideways and stands still; every category opens the catalog filtered by
 * it. Nothing while there are no categories.
 */
export function HeroCategoryStrip({ categories }: { categories: readonly HeroCategory[] }) {
  const lang = useLang();
  const t = useT();
  if (categories.length === 0) return null;

  return (
    <nav aria-label={t.home.categoriesLabel} className="border-b border-border lg:hidden">
      <ul className="flex snap-x snap-mandatory scroll-px-5 gap-5 overflow-x-auto overscroll-x-contain px-5 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {categories.map((c) => (
          <li key={c.id} className="shrink-0 snap-start">
            <Link
              to={categoryCatalogHref(lang, c) as "/tours"}
              onClick={() => trackHeroCategoryClick(c.slug)}
              // The tour count is for screen readers only: «Горы, 17 туров».
              aria-label={
                c.tours_count > 0
                  ? `${c.name}, ${count(lang, c.tours_count, UNITS.tour)}`
                  : undefined
              }
              className="flex min-h-11 min-w-11 flex-col items-center justify-center gap-1.5 rounded-[10px] px-1 py-1 text-[#4A5568] transition-opacity duration-150 active:opacity-60"
            >
              <span className="neon-dot h-11 w-11">
                <CategoryIcon
                  name={c.icon}
                  className="h-[22px] w-[22px] shrink-0 [stroke-width:1.75]"
                />
              </span>
              <span className="whitespace-nowrap text-[12px] font-semibold leading-4">
                {c.name}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
