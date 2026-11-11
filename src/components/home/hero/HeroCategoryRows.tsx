import { type PointerEvent } from "react";
import { CategoryIcon } from "@/components/home/hero/CategoryIcon";
import { splitRows } from "@/components/home/hero/rows";
import { Marquee } from "@/components/marquee/Marquee";
import { count, formatNumberIn, UNITS, useLang, useT } from "@/i18n";
import { useFeatured } from "@/lib/featured";
import { cn } from "@/lib/utils";
import type { HeroCategory } from "@/types/living";

/*
 * The category chips under the hero's search (docs/living-home.md): the
 * most viewed first (get_hero_data orders by views_30d), standing still in
 * one row, or two from 8 categories (1st, 3rd, 5th… on top, 2nd, 4th… below).
 * Each row scrolls sideways by wheel, touchpad, finger or drag (Marquee's
 * still list) from one edge of the screen to the other.
 */

export function HeroCategoryRows({
  categories,
  selectedId,
  onPick,
  onPreload,
}: {
  categories: readonly HeroCategory[];
  selectedId: string | null;
  onPick: (c: HeroCategory) => void;
  /** The visitor is about to pick it: load its photo now. */
  onPreload: (c: HeroCategory) => void;
}) {
  const t = useT();
  if (categories.length === 0) return null;
  const { top, bottom } = splitRows(categories);

  const chip = (c: HeroCategory, { hidden }: { hidden: boolean }) => (
    <CategoryChip
      category={c}
      selected={c.id === selectedId}
      hidden={hidden}
      onPick={onPick}
      onPreload={onPreload}
    />
  );

  return (
    <div className="relative flex w-full flex-col gap-2">
      <Marquee
        items={top}
        getKey={(c) => c.id}
        renderItem={chip}
        gap={8}
        ariaLabel={t.home.categoriesLabel}
        still
        onItemFocus={onPreload}
      />
      {bottom.length > 0 ? (
        <Marquee
          items={bottom}
          getKey={(c) => c.id}
          renderItem={chip}
          gap={8}
          ariaLabel={t.home.categoriesMoreLabel}
          still
          onItemFocus={onPreload}
        />
      ) : null}
    </div>
  );
}

function CategoryChip({
  category: c,
  selected,
  hidden,
  onPick,
  onPreload,
}: {
  category: HeroCategory;
  selected: boolean;
  hidden: boolean;
  onPick: (c: HeroCategory) => void;
  onPreload: (c: HeroCategory) => void;
}) {
  const lang = useLang();
  const t = useT();
  const featured = useFeatured();
  const gold = featured.goldCategories.has(c.id);
  const top = featured.topCategories.has(c.id);
  const onPointerEnter = (e: PointerEvent) => e.pointerType === "mouse" && onPreload(c);
  const onPointerDown = (e: PointerEvent) => e.pointerType !== "mouse" && onPreload(c);
  return (
    <button
      type="button"
      data-chip={c.id}
      // Marked by an admin or a moderator (docs/top-picks.md): a gold rim, else an orange
      // one for a category with a «Топ-выбор» tour, instead of the teal one.
      data-gold={gold ? "" : undefined}
      data-top={top && !gold ? "" : undefined}
      tabIndex={hidden ? -1 : undefined}
      aria-pressed={selected}
      onClick={() => onPick(c)}
      onPointerEnter={onPointerEnter}
      onPointerDown={onPointerDown}
      className={cn(
        "relative flex h-12 items-center gap-2 whitespace-nowrap rounded-full pl-2 pr-4 text-[15px] font-semibold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card",
        selected
          ? "border border-primary bg-primary text-primary-foreground"
          : "glass glass-dark neon-chip text-card",
        selected && gold && "gold-rim",
        selected && top && !gold && "top-rim",
      )}
    >
      {/* The icon in a small solid teal circle (on the solid teal chosen chip: a lighter one). */}
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
          selected ? "bg-card/20 text-primary-foreground" : "neon-icon",
        )}
      >
        <CategoryIcon name={c.icon} className="h-[18px] w-[18px] shrink-0" />
      </span>
      <span>{c.name}</span>
      {c.tours_count > 0 ? (
        <>
          <span
            aria-hidden
            className={cn(
              "rounded-full px-2 py-0.5 text-[12px] font-semibold tabular-nums",
              selected ? "bg-card/20 text-primary-foreground" : "bg-card/15 text-card",
            )}
          >
            {formatNumberIn(lang, c.tours_count)}
          </span>
          <span className="sr-only">, {count(lang, c.tours_count, UNITS.tour)}</span>
        </>
      ) : (
        // No tours yet: say so, as the phone strip does, instead of looking like a full category.
        <span
          className={cn(
            "text-[12px] font-medium",
            selected ? "text-primary-foreground/80" : "text-card/70",
          )}
        >
          {t.home.storySoon}
        </span>
      )}
    </button>
  );
}
