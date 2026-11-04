import { Pause, Play } from "lucide-react";
import { type PointerEvent } from "react";
import { CategoryIcon } from "@/components/home/hero/CategoryIcon";
import { splitRows } from "@/components/home/hero/rows";
import { Marquee } from "@/components/marquee/Marquee";
import { count, UNITS, useLang, useT } from "@/i18n";
import { useFeatured } from "@/lib/featured";
import { cn } from "@/lib/utils";
import type { HeroCategory } from "@/types/living";

/*
 * Two rows of category chips under the hero's search (docs/living-home.md):
 * 1st, 3rd, 5th… categories on top moving left, 2nd, 4th… below moving
 * right. With fewer than 8 categories both rows show all of them (the lower
 * one reversed). The rows run from one edge of the screen to the other; the
 * one button that stops both floats at the end of the lower row, where the
 * page's content ends. The choice lasts the session.
 */

export function HeroCategoryRows({
  categories,
  selectedId,
  moving,
  userPaused,
  onTogglePause,
  onPick,
  onPreload,
}: {
  categories: readonly HeroCategory[];
  selectedId: string | null;
  /** false: stopped by the visitor or while a category is chosen. */
  moving: boolean;
  userPaused: boolean;
  onTogglePause: () => void;
  onPick: (c: HeroCategory) => void;
  /** The visitor is about to pick it: load its photo now. */
  onPreload: (c: HeroCategory) => void;
}) {
  const t = useT();
  if (categories.length === 0) return null;
  const { top, bottom, repeated } = splitRows(categories);

  const chip = (forceHidden: boolean) =>
    function renderChip(c: HeroCategory, { hidden }: { hidden: boolean }) {
      return (
        <CategoryChip
          category={c}
          selected={c.id === selectedId}
          hidden={hidden || forceHidden}
          onPick={onPick}
          onPreload={onPreload}
        />
      );
    };

  return (
    <div className="relative flex w-full flex-col gap-2">
      <Marquee
        items={top}
        getKey={(c) => c.id}
        renderItem={chip(false)}
        direction="left"
        speed={40}
        gap={8}
        ariaLabel={t.home.categoriesLabel}
        paused={!moving}
        onItemFocus={onPreload}
      />
      {/* The lower row repeats the upper one when there are few categories:
          keyboards and screen readers get each category once. */}
      <div aria-hidden={repeated || undefined}>
        <Marquee
          items={bottom}
          getKey={(c) => c.id}
          renderItem={chip(repeated)}
          direction="right"
          speed={32}
          gap={8}
          ariaLabel={t.home.categoriesMoreLabel}
          paused={!moving}
          onItemFocus={onPreload}
        />
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0">
        <div className="container-page flex justify-end">
          <button
            type="button"
            onClick={onTogglePause}
            aria-label={userPaused ? t.home.rowsPlayLabel : t.home.rowsPauseLabel}
            title={userPaused ? t.home.rowsPlay : t.home.rowsPause}
            // Solid, not glass: chips pass under it.
            className="pointer-events-auto relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-card/25 bg-foreground/90 text-card shadow-[0_4px_16px_oklch(0_0_0/0.3)] transition-colors duration-150 hover:bg-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card"
          >
            {userPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
        </div>
      </div>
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
            {c.tours_count}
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
