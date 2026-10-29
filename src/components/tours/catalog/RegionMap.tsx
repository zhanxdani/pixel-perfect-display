import { count, refName, UNITS, useLang, useT } from "@/i18n";
import type { RegionRow } from "@/lib/organizer";
import { cn } from "@/lib/utils";
import {
  CITY_PILLS,
  regionTile,
  TILE_BOXES,
  type RegionTile,
} from "@/components/tours/catalog/regions";

/**
 * The region schematic (docs/catalog.md, «Схема регионов»): a tile per
 * region with how many tours it would show with the other filters; a tap
 * adds the region to the filter or takes it away (several at once). Regions
 * without tours stay muted but can be chosen. A tile shows the region's short
 * name from the dictionary (catalog.regionTiles); the button is named in full,
 * «Чуйская область, 3 тура», with aria-pressed.
 */
export function RegionMap({
  regions,
  counts,
  selected,
  onToggle,
  size = "sm",
  className,
}: {
  regions: readonly RegionRow[];
  /** Tours per region id with the other filters. */
  counts: ReadonlyMap<string, number>;
  selected: readonly string[];
  onToggle: (regionId: string) => void;
  /** "sm": the filter panel; "lg": the phone's region view. */
  size?: "sm" | "lg";
  className?: string;
}) {
  const lang = useLang();
  const t = useT().catalog;
  const byTile = new Map<RegionTile, RegionRow>();
  const others: RegionRow[] = [];
  for (const r of regions) {
    const tile = regionTile(r);
    if (tile && !byTile.has(tile)) byTile.set(tile, r);
    else others.push(r);
  }

  const label = (r: RegionRow) => {
    const n = counts.get(r.id) ?? 0;
    return `${refName(lang, r)}, ${count(lang, n, UNITS.tour)}`;
  };
  const tone = (r: RegionRow) => {
    const on = selected.includes(r.id);
    const n = counts.get(r.id) ?? 0;
    return on
      ? "border-primary bg-primary text-primary-foreground shadow-[0_4px_12px_rgb(15_110_116/0.3)]"
      : n > 0
        ? "border-primary/70 bg-card text-foreground hover:border-primary"
        : "border-border bg-[#F7F6F2] text-muted-foreground hover:border-primary/50";
  };
  const text = size === "lg" ? "px-2 py-1.5 text-[13px]" : "px-1.5 py-1 text-[11.5px]";

  return (
    <div className={className}>
      <div
        role="group"
        aria-label={t.regionMap}
        className={cn(
          "relative w-full rounded-[16px] border border-[#DCE6E3] bg-[#EAF1EF]",
          // Taller than the drawing's 350 × 204: room for a name, a count and a city pill.
          size === "lg" ? "aspect-[350/250]" : "aspect-[350/240]",
        )}
      >
        {(Object.keys(TILE_BOXES) as (keyof typeof TILE_BOXES)[]).map((tile) => {
          const r = byTile.get(tile);
          const b = TILE_BOXES[tile];
          const n = r ? (counts.get(r.id) ?? 0) : 0;
          if (!r) {
            // No such region in the reference data: drawn, not chosen.
            return (
              <span
                key={tile}
                aria-hidden
                className={cn(
                  "absolute rounded-[12px] border border-border bg-[#F7F6F2] font-extrabold text-muted-foreground",
                  text,
                )}
                style={b}
              >
                {t.regionTiles[tile]}
              </span>
            );
          }
          return (
            <button
              key={tile}
              type="button"
              aria-pressed={selected.includes(r.id)}
              aria-label={label(r)}
              onClick={() => onToggle(r.id)}
              className={cn(
                "absolute flex flex-col items-start gap-0.5 rounded-[12px] border text-left font-extrabold leading-tight transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                text,
                tone(r),
              )}
              style={b}
            >
              <span className="max-w-full truncate">{t.regionTiles[tile]}</span>
              <span aria-hidden className="font-semibold">
                {n > 0 ? n : "—"}
              </span>
            </button>
          );
        })}
        {(["bishkek", "osh_city"] as const).map((city) => {
          const r = byTile.get(city);
          if (!r) return null;
          const on = selected.includes(r.id);
          const n = counts.get(r.id) ?? 0;
          return (
            <button
              key={city}
              type="button"
              aria-pressed={on}
              aria-label={label(r)}
              onClick={() => onToggle(r.id)}
              className={cn(
                "absolute z-[1] inline-flex items-center gap-1 whitespace-nowrap rounded-full border font-extrabold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                size === "lg" ? "h-6 px-2 text-[12px]" : "h-5 px-1.5 text-[11px]",
                on
                  ? "border-primary-foreground bg-primary text-primary-foreground"
                  : "border-primary bg-card text-primary",
              )}
              style={CITY_PILLS[city]}
            >
              {t.regionTiles[city]}
              <span aria-hidden className="font-semibold">
                {n > 0 ? n : "—"}
              </span>
            </button>
          );
        })}
      </div>
      {others.length > 0 ? (
        <div className="mt-3">
          <p className="text-[12.5px] font-semibold text-muted-foreground">{t.otherRegions}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {others.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={selected.includes(r.id)}
                aria-label={label(r)}
                onClick={() => onToggle(r.id)}
                className={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  tone(r),
                )}
              >
                {refName(lang, r)}
                <span aria-hidden className="font-semibold">
                  {counts.get(r.id) ?? 0}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
