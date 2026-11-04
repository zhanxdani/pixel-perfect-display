import { Link } from "@tanstack/react-router";
import { LayoutGrid } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CategoryIcon } from "@/components/home/hero/CategoryIcon";
import { categoryCatalogHref } from "@/components/home/hero/rows";
import { count, localePath, UNITS, useLang, useT } from "@/i18n";
import { trackHeroCategoryClick } from "@/lib/analytics";
import { useFeatured } from "@/lib/featured";
import { getImageUrl } from "@/lib/images";
import { isSeen, markSeen, newStories, readSeen, type SeenStories } from "@/lib/storySeen";
import type { HeroCategory } from "@/types/living";

/** Photos loaded right away: the items on a phone's first screen («Все» and four more). */
const EAGER_ITEMS = 5;

/**
 * Phones and tablets only (docs/living-home.md, «Mobile»): the hero's
 * categories as «stories» in one row right under it, in the same order,
 * after «Все» (the whole catalog). Each is its photo in a teal gradient ring
 * (.story-ring in styles.css) with the category's icon in a small badge, its
 * name and how many tours it has. A category the visitor opened gets a grey
 * ring for 30 days, until a tour is published in it (src/lib/storySeen.ts);
 * a golden one (src/lib/featured.ts, docs/top-picks.md) a gold ring always; one
 * with a «Топ-выбор» tour an orange ring and «ТОП-ВЫБОР» (gold wins the ring);
 * up to three with a tour from the last 14 days get «Новое». It swipes
 * sideways and stands still; every item opens the catalog filtered by it.
 * Nothing while there are no categories.
 */
export function HeroCategoryStrip({
  categories,
  toursTotal,
}: {
  categories: readonly HeroCategory[];
  /** All visible tours (get_hero_data's tours_total); missing — no number under «Все». */
  toursTotal?: number | undefined;
}) {
  const lang = useLang();
  const t = useT().home;
  // What the visitor opened, read after hydration: the server and the first
  // render draw every ring unseen and no «Новое» (it depends on the clock too).
  const [seen, setSeen] = useState<{ map: SeenStories; now: number } | null>(null);
  useEffect(() => setSeen({ map: readSeen(), now: Date.now() }), []);
  const featured = useFeatured();
  if (categories.length === 0) return null;

  const fresh = seen ? newStories(categories, seen.map, seen.now) : new Set<string>();
  const open = (id: string) => {
    const map = markSeen(id);
    if (map) setSeen({ map, now: Date.now() });
  };

  return (
    <nav aria-label={t.categoriesLabel} className="border-b border-border lg:hidden">
      {/* Below 390 px a little tighter, so the fifth item still peeks in from the edge. */}
      <ul className="flex snap-x snap-proximity scroll-px-4 items-start gap-2 overflow-x-auto overscroll-x-contain px-4 pb-[14px] pt-4 [scrollbar-width:none] min-[390px]:gap-3 [&::-webkit-scrollbar]:hidden">
        <li className="shrink-0 snap-start">
          <Link
            to={localePath(lang, "/tours") as "/tours"}
            onClick={() => trackHeroCategoryClick("all")}
            aria-label={
              typeof toursTotal === "number"
                ? `${t.storyAll}, ${count(lang, toursTotal, UNITS.tour)}`
                : t.storyAll
            }
            className={ITEM}
          >
            <span className="story-ring" data-all="">
              <span className="story-photo">
                <LayoutGrid aria-hidden className="h-6 w-6 [stroke-width:1.75]" />
              </span>
            </span>
            <span aria-hidden className={NAME}>
              {t.storyAll}
            </span>
            <span aria-hidden className={COUNT}>
              {typeof toursTotal === "number" ? count(lang, toursTotal, UNITS.tour) : ""}
            </span>
          </Link>
        </li>
        {categories.map((c, i) => (
          <StoryItem
            key={c.id}
            category={c}
            eager={i + 1 < EAGER_ITEMS}
            seen={seen ? isSeen(seen.map, c.id, c.latest_published_at, seen.now) : false}
            fresh={fresh.has(c.id)}
            gold={featured.goldCategories.has(c.id)}
            top={featured.topCategories.has(c.id)}
            onOpen={() => open(c.id)}
          />
        ))}
      </ul>
    </nav>
  );
}

/* At least 76 px (72 below 390 px), wider for a long name; the keyboard ring goes round all of it. */
const ITEM = "flex min-w-[72px] flex-col items-center rounded-[14px] min-[390px]:min-w-[76px]";
const NAME = "mt-1.5 whitespace-nowrap text-[12px] font-bold leading-4 text-foreground";
const COUNT = "h-[14px] whitespace-nowrap text-[11px] leading-[14px] text-muted-foreground";

function StoryItem({
  category: c,
  eager,
  seen,
  fresh,
  gold,
  top,
  onOpen,
}: {
  category: HeroCategory;
  eager: boolean;
  seen: boolean;
  fresh: boolean;
  /** Marked gold by an admin or a moderator: a gold ring, opened or not. */
  gold: boolean;
  /** Has a «Топ-выбор» tour: an orange ring (unless gold) and «ТОП-ВЫБОР» instead of «Новое». */
  top: boolean;
  onOpen: () => void;
}) {
  const lang = useLang();
  const t = useT().home;
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // A photo that failed before the page hydrated fires no onError: check it once.
  useEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, []);
  const photo = c.photo_url && !failed ? c.photo_url : null;
  const tours = c.tours_count > 0 ? count(lang, c.tours_count, UNITS.tour) : t.storySoon;

  return (
    <li className="shrink-0 snap-start">
      <Link
        to={categoryCatalogHref(lang, c) as "/tours"}
        onClick={() => {
          onOpen();
          trackHeroCategoryClick(c.slug);
        }}
        // «Горы, 17 туров», «…, есть Топ-выбор», «…, есть новые туры»; the seen state is not read out.
        aria-label={[c.name, tours, top ? t.storyTopSr : fresh ? t.storyNewSr : null]
          .filter(Boolean)
          .join(", ")}
        className={ITEM}
      >
        <span
          className="story-ring"
          data-seen={seen ? "" : undefined}
          data-top={top ? "" : undefined}
          data-gold={gold ? "" : undefined}
        >
          <span className="story-photo">
            {photo ? (
              <img
                ref={img}
                src={getImageUrl(photo, { width: 160 })}
                alt=""
                width={62}
                height={62}
                loading={eager ? "eager" : "lazy"}
                // Not the page's main image: after the hero's, and React adds no
                // <link rel=preload> for it (it does for every other non-lazy image).
                fetchPriority="low"
                decoding="async"
                onError={() => setFailed(true)}
                className="h-full w-full object-cover"
                style={{
                  objectPosition: `${c.photo_focal_x ?? 50}% ${c.photo_focal_y ?? 50}%`,
                }}
              />
            ) : (
              <CategoryIcon name={c.icon} className="h-[26px] w-[26px] [stroke-width:1.75]" />
            )}
          </span>
          {photo ? (
            <span className="story-badge" data-top={fresh || top ? "" : undefined}>
              <CategoryIcon name={c.icon} className="h-[13px] w-[13px] [stroke-width:2]" />
            </span>
          ) : null}
          {top ? (
            <span className="story-new" data-top="">
              {t.storyTop}
            </span>
          ) : fresh ? (
            <span className="story-new">{t.storyNew}</span>
          ) : null}
        </span>
        <span aria-hidden className={NAME}>
          {c.name}
        </span>
        <span aria-hidden className={COUNT}>
          {tours}
        </span>
      </Link>
    </li>
  );
}
