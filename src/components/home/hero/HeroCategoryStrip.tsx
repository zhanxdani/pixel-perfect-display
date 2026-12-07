import { Link } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, LayoutGrid } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { CategoryIcon } from "@/components/home/hero/CategoryIcon";
import { kochkorAvoid } from "@/components/kochkor/avoid";
import { categoryCatalogHref } from "@/components/home/hero/rows";
import { count, localePath, UNITS, useLang, useT } from "@/i18n";
import { trackHeroCategoryClick } from "@/lib/analytics";
import { useFeatured } from "@/lib/featured";
import { useHomesOn } from "@/lib/homes";
import { isHomesCategory } from "@/lib/homesCategory";
import { useShopOpen } from "@/lib/shop";
import { isShopCategory } from "@/lib/shopCategory";
import { useSiteFlags } from "@/lib/siteFlags";
import { getImageUrl } from "@/lib/images";
import { isSeen, markSeen, newStories, readSeen, type SeenStories } from "@/lib/storySeen";
import { cn } from "@/lib/utils";
import type { HeroCategory } from "@/types/living";

/** Photos loaded right away: the items on a phone's first screen («Все» and four more). */
const EAGER_ITEMS = 5;
/** A computer (lg): the row is centred and sized to fit (docs/living-home.md, «Сторис»). */
const DESKTOP = "(min-width: 1024px)";
/** How small the computer's row may get before it scrolls instead: 84 px rings down to 66. */
const MIN_SCALE = 0.78;

/**
 * The hero's categories as «stories» in one row right under it
 * (docs/living-home.md, «Сторис»), in the same order, after «Все» (the
 * whole catalog). Phones and tablets: 72 px rings from the left edge, the row
 * swipes sideways. A computer (lg): 84 px rings, the row centred, so a new
 * category widens it from the middle (and grows into its place); when the
 * row does not fit, everything shrinks together down to 66 px rings, and
 * only then does the row scroll, with ‹ › and faded edges. Each is its photo in a teal gradient ring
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
  categories: all,
  toursTotal,
}: {
  categories: readonly HeroCategory[];
  /** All visible tours (get_hero_data's tours_total); missing — no number under «Все». */
  toursTotal?: number | undefined;
}) {
  // «Снаряжение» is the shop's tile (src/lib/shopCategory.ts): gone while the shop is closed;
  // «Дом кочевника» is the homes' one (docs/nomad-homes.md): gone while that section is.
  const shopOpen = useShopOpen();
  const homesOn = useHomesOn();
  const categories = all.filter(
    (c) => (shopOpen || !isShopCategory(c)) && (homesOn || !isHomesCategory(c)),
  );
  const lang = useLang();
  const t = useT().home;
  // What the visitor opened, read after hydration: the server and the first
  // render draw every ring unseen and no «Новое» (it depends on the clock too).
  const [seen, setSeen] = useState<{ map: SeenStories; now: number } | null>(null);
  useEffect(() => setSeen({ map: readSeen(), now: Date.now() }), []);
  const featured = useFeatured();
  const fit = useFitRow(categories.length);
  // Categories that arrive while the page is open (the admin's live change) grow in:
  // marked from the very render they appear in, and for a second after it.
  const known = useRef<Set<string> | null>(null);
  const [growing, setGrowing] = useState<ReadonlySet<string>>(() => new Set());
  const entering = new Set(growing);
  if (known.current) for (const c of categories) if (!known.current.has(c.id)) entering.add(c.id);
  useEffect(() => {
    const ids = categories.map((c) => c.id);
    const before = known.current;
    known.current = new Set(ids);
    const added = before ? ids.filter((id) => !before.has(id)) : [];
    if (added.length === 0) return;
    setGrowing(new Set(added));
    const timer = window.setTimeout(() => setGrowing(new Set()), 1000);
    return () => window.clearTimeout(timer);
  }, [categories]);
  if (categories.length === 0) return null;

  const fresh = seen ? newStories(categories, seen.map, seen.now) : new Set<string>();
  const open = (id: string) => {
    const map = markSeen(id);
    if (map) setSeen({ map, now: Date.now() });
  };

  return (
    <nav
      // On a phone the ram helper's button steps aside while the strip is on screen.
      ref={kochkorAvoid}
      aria-label={t.categoriesLabel}
      className="relative border-b border-border lg:border-b-0 lg:px-4 lg:pt-7"
      style={{ "--story-scale": fit.scale } as CSSProperties}
    >
      <div
        ref={fit.box}
        onScroll={fit.onScroll}
        data-testid="story-strip"
        data-overflow={fit.overflow ? "" : undefined}
        className={cn(
          "snap-x snap-proximity scroll-px-4 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:snap-none",
          fit.overflow &&
            "lg:[mask-image:linear-gradient(to_right,transparent,black_56px,black_calc(100%-56px),transparent)]",
        )}
      >
        {/* Below 390 px a little tighter, so the fifth item still peeks in from the edge.
            A computer: w-max and mx-auto centre the row while it fits. */}
        <ul
          ref={fit.list}
          className="flex w-max items-start gap-2 px-4 pb-[14px] pt-4 min-[390px]:gap-3 lg:mx-auto lg:gap-[calc(22px*var(--story-scale))] lg:px-12 lg:pt-2 lg:[--story-ring:calc(84px*var(--story-scale))]"
        >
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
                  <LayoutGrid aria-hidden className={cn("h-6 w-6 [stroke-width:1.75]", ICON_LG)} />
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
              entering={entering.has(c.id)}
              eager={i + 1 < EAGER_ITEMS}
              seen={seen ? isSeen(seen.map, c.id, c.latest_published_at, seen.now) : false}
              fresh={fresh.has(c.id)}
              gold={featured.goldCategories.has(c.id)}
              top={featured.topCategories.has(c.id)}
              onOpen={() => open(c.id)}
            />
          ))}
        </ul>
      </div>
      {fit.overflow ? (
        <>
          <ScrollButton side="left" disabled={!fit.canLeft} onClick={() => fit.scrollBy(-1)} />
          <ScrollButton side="right" disabled={!fit.canRight} onClick={() => fit.scrollBy(1)} />
        </>
      ) : null}
    </nav>
  );
}

/**
 * The computer's row: the scale (1 → MIN_SCALE) at which it fits its box,
 * and whether it still overflows (then it scrolls, with arrows). Every size of
 * the row is a multiple of --story-scale, so its width at scale 1 is its
 * width now divided by the scale.
 */
function useFitRow(count: number) {
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const scaleRef = useRef(1);
  const [scale, setScale] = useState(1);
  const [state, setState] = useState({ overflow: false, canLeft: false, canRight: false });

  const edges = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const overflow = window.matchMedia(DESKTOP).matches && el.scrollWidth > el.clientWidth + 1;
    const next = {
      overflow,
      canLeft: overflow && el.scrollLeft > 1,
      canRight: overflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 1,
    };
    setState((s) =>
      s.overflow === next.overflow && s.canLeft === next.canLeft && s.canRight === next.canRight
        ? s
        : next,
    );
  }, []);

  useEffect(() => {
    const el = box.current;
    const row = list.current;
    if (!el || !row) return;
    const mq = window.matchMedia(DESKTOP);
    const measure = () => {
      let next = 1;
      if (mq.matches) {
        const natural = row.scrollWidth / scaleRef.current;
        next = Math.max(MIN_SCALE, Math.min(1, Math.floor((el.clientWidth / natural) * 100) / 100));
      }
      scaleRef.current = next;
      setScale(next);
      requestAnimationFrame(edges);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(row);
    mq.addEventListener("change", measure);
    return () => {
      ro.disconnect();
      mq.removeEventListener("change", measure);
    };
  }, [count, edges]);

  const scrollBy = (dir: -1 | 1) => {
    const el = box.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: "smooth" });
  };

  return { box, list, scale, ...state, onScroll: edges, scrollBy };
}

function ScrollButton({
  side,
  disabled,
  onClick,
}: {
  side: "left" | "right";
  disabled: boolean;
  onClick: () => void;
}) {
  const t = useT().carousel;
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={side === "left" ? t.prev : t.next}
      // The list's items stay reachable by Tab: the arrows only help the mouse.
      tabIndex={-1}
      className={cn(
        "absolute top-[calc(28px+42px*var(--story-scale))] hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-[0_6px_16px_-8px_rgba(16,24,40,0.45)] transition-opacity duration-150 hover:bg-secondary disabled:pointer-events-none disabled:opacity-0 lg:flex",
        side === "left" ? "left-2" : "right-2",
      )}
    >
      <Icon className="h-5 w-5" />
    </button>
  );
}

/* At least 76 px (72 below 390 px), wider for a long name; the keyboard ring goes round all of it.
   A computer: 96 px at the full 84 px ring, scaled with it. */
const ITEM =
  "flex min-w-[72px] flex-col items-center rounded-[14px] min-[390px]:min-w-[76px] lg:min-w-[calc(96px*var(--story-scale))]";
const NAME =
  "mt-1.5 whitespace-nowrap text-[12px] font-bold leading-4 text-foreground lg:mt-2 lg:text-[calc(14px*var(--story-scale))] lg:leading-[1.3]";
const COUNT =
  "h-[14px] whitespace-nowrap text-[11px] leading-[14px] text-muted-foreground lg:h-auto lg:text-[calc(12.5px*var(--story-scale))] lg:leading-[1.3]";
/** The icons in a ring grow with it on a computer. */
const ICON_LG = "lg:h-[calc(30px*var(--story-scale))] lg:w-[calc(30px*var(--story-scale))]";

function StoryItem({
  category: c,
  entering,
  eager,
  seen,
  fresh,
  gold,
  top,
  onOpen,
}: {
  category: HeroCategory;
  /** Added while the page is open: grows into its place. */
  entering: boolean;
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
  // Rent off on the whole site: the tile does not promise it (docs/shop.md, «Прокат выключен»).
  const rentOn = useSiteFlags().shop_rent;
  const [failed, setFailed] = useState(false);
  const img = useRef<HTMLImageElement>(null);
  // A photo that failed before the page hydrated fires no onError: check it once.
  useEffect(() => {
    const el = img.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, []);
  const photo = c.photo_url && !failed ? c.photo_url : null;
  // «Снаряжение» leads to the shop, «Дом кочевника» to the homes, not to the catalog
  // (docs/shop.md, docs/nomad-homes.md).
  const shop = isShopCategory(c);
  const homes = isHomesCategory(c);
  const tours = shop
    ? rentOn
      ? t.storyShop
      : t.storyShopNoRent
    : homes
      ? t.storyHomes
      : c.tours_count > 0
        ? count(lang, c.tours_count, UNITS.tour)
        : t.storySoon;
  const href = shop
    ? localePath(lang, "/shop")
    : homes
      ? localePath(lang, "/nomad-homes")
      : categoryCatalogHref(lang, c);

  return (
    <li className={cn("shrink-0 snap-start", entering && "story-enter")}>
      <Link
        to={href as "/tours"}
        data-shop={shop ? "" : undefined}
        data-homes={homes ? "" : undefined}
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
                width={84}
                height={84}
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
              <CategoryIcon
                name={c.icon}
                className={cn("h-[26px] w-[26px] [stroke-width:1.75]", ICON_LG)}
              />
            )}
          </span>
          {photo ? (
            <span className="story-badge" data-top={fresh || top ? "" : undefined}>
              <CategoryIcon
                name={c.icon}
                className="h-[13px] w-[13px] [stroke-width:2] lg:h-[calc(15px*var(--story-scale))] lg:w-[calc(15px*var(--story-scale))]"
              />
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
