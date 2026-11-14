import { Link } from "@tanstack/react-router";
import { Globe2 } from "lucide-react";
import { revealStep, useReveal } from "@/hooks/use-reveal";
import { count, routeTo, UNITS, useLang, useT } from "@/i18n";
import { getImageUrl, getSrcSet, CARD_IMAGE_WIDTHS } from "@/lib/images";
import { collectionSearch, useWorldCollections, type WorldCollection } from "@/lib/world";

/**
 * «Подборки за границей» on the home page (docs/world-tours.md): the
 * collections a moderator made in /admin/world that have tours, then a tile
 * for each country of the tours abroad that no shown collection names, as
 * photo tiles; a tile opens the catalog with «Вокруг света» and its rule.
 * Nothing when there are none.
 */
export function WorldCollectionsBlock({
  initial,
}: {
  initial?: WorldCollection[] | null | undefined;
}) {
  const lang = useLang();
  const t = useT().world.collections;
  const collections = useWorldCollections(lang, initial).data ?? [];
  const revealRef = useReveal<HTMLElement>();
  if (collections.length === 0) return null;
  return (
    <section
      ref={revealRef}
      aria-labelledby="home-collections-title"
      className="container-page py-6 md:py-10"
      data-testid="world-collections"
    >
      <h2
        id="home-collections-title"
        className="reveal-title h2-display text-foreground max-lg:text-[22px]"
      >
        {t.title}
      </h2>
      <p className="mt-1 max-w-2xl text-[15px] text-muted-foreground">{t.text}</p>
      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {collections.map((c, i) => (
          <li key={c.id} className="reveal-up" style={revealStep(i)}>
            <Link
              to={routeTo(lang, "/tours")}
              search={collectionSearch(c)}
              className="image-placeholder group relative block aspect-[4/5] overflow-hidden rounded-[16px] focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-primary"
            >
              {c.cover_url ? (
                <img
                  src={getImageUrl(c.cover_url, { width: 400 })}
                  srcSet={getSrcSet(c.cover_url, CARD_IMAGE_WIDTHS)}
                  sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              ) : (
                <div className="flex h-full items-center justify-center bg-secondary text-primary">
                  <Globe2 className="h-8 w-8" aria-hidden />
                </div>
              )}
              {c.emoji ? (
                <span
                  aria-hidden
                  className="absolute left-3 top-3 flex h-10 w-10 items-center justify-center rounded-full bg-card/90 text-[20px] shadow-sm"
                >
                  {c.emoji}
                </span>
              ) : null}
              {/* 60% and solid white text: WCAG AA (4.5:1) even over a white photo. */}
              <div className="absolute inset-x-0 bottom-0 bg-foreground/60 p-3 backdrop-blur-[2px] sm:px-5 sm:pb-5 sm:pt-4">
                <p className="text-[16px] font-bold leading-tight text-card sm:text-[20px]">
                  {c.name}
                </p>
                <p className="mt-1 text-[13px] text-card sm:text-[14px]">
                  {count(lang, c.tours_count, UNITS.tour)}
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
