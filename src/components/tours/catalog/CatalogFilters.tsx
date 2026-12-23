import { Backpack, BedDouble, ChevronRight, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useEffect, useState, type KeyboardEvent } from "react";
import { RegionMap } from "@/components/tours/catalog/RegionMap";
import { WorldMore, WorldWhere } from "@/components/tours/catalog/WorldFilters";
import {
  NEIGHBOURS,
  regionTile,
  shortRegionName,
  type RegionTile,
} from "@/components/tours/catalog/regions";
import { count, formatNumberIn, localePath, refName, UNITS, useLang, useT } from "@/i18n";
import {
  activeFilters,
  catalogFacets,
  clearWorld,
  durationOf,
  listParam,
  toggleListParam,
  durationPatch,
  regionIds,
  toggleRegion,
  clearAll,
  DURATIONS,
  FILTER_PARAMS,
  type CatalogFilter,
  type CatalogSearch,
  type CatalogSearchPatch,
  type DurationId,
  type WorldNames,
} from "@/lib/catalog";
import { useFeatured } from "@/lib/featured";
import { useHotelsOn } from "@/lib/hotelsCategory";
import { useShopOpen } from "@/lib/shop";
import { countryFlag, isWorldCategory } from "@/lib/world";
import type { RegionRow } from "@/lib/organizer";
import type { CatalogCategory } from "@/lib/tours";
import { cn } from "@/lib/utils";

/*
 * The catalog's filters (docs/catalog.md): the tour-type chips over the list,
 * the panel (the region schematic, duration, price, format and reviews) —
 * a sidebar from 1024 px, a sheet on phones — the chips of what is chosen,
 * and hints when few tours are left.
 */

export type Facets = ReturnType<typeof catalogFacets>;
/** Changes the search; `track` names the filter (or the sort, or «all» for a reset) and value for analytics. */
export type SetSearch = (
  patch: CatalogSearchPatch,
  track?: [CatalogFilter | "sort" | "all", string],
) => void;

const chip =
  "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none";
const chipOff = "border-border bg-card text-[#4A5568] hover:border-primary/50";
const chipOn =
  "border-primary bg-primary text-primary-foreground shadow-[0_4px_12px_rgb(15_110_116/0.3)]";

/**
 * The tour types: «All» and every type that has tours, with counts under the
 * other filters. Text only: the category icons (CategoryIcon) would add ~40
 * small scripts to the page's start (docs/catalog.md, «Скорость»).
 */
export function TypeChips({
  categories,
  facets,
  selected,
  set,
}: {
  categories: readonly CatalogCategory[];
  facets: Facets;
  selected: string | undefined;
  set: SetSearch;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.catalog;
  const featured = useFeatured();
  const shopOpen = useShopOpen();
  const hotelsOn = useHotelsOn();
  const shown = categories.filter(
    (c) => (facets.allByCategory.get(c.id) ?? 0) > 0 || c.id === selected,
  );
  if (shown.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={t.typesLabel}
      className="-mx-5 flex gap-2 overflow-x-auto px-5 py-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 [&::-webkit-scrollbar]:hidden"
    >
      <button
        type="button"
        aria-pressed={!selected}
        onClick={() => set({ category: undefined, ...leaveWorld(selected) }, ["category", "all"])}
        className={cn(chip, !selected ? chipOn : chipOff)}
      >
        {t.allTypes}
      </button>
      {shown.map((c) => {
        const on = c.id === selected;
        const n = facets.byCategory.get(c.id) ?? 0;
        return (
          <button
            key={c.id}
            type="button"
            aria-pressed={on}
            onClick={() =>
              set(
                {
                  category: on ? undefined : c.id,
                  // Into «Вокруг света»: the regions of Kyrgyzstan give way to its
                  // countries; out of it: its filters go (docs/world-tours.md).
                  ...(!on && isWorldCategory(c) ? { region: undefined } : leaveWorld(selected)),
                },
                ["category", on ? "all" : c.slug],
              )
            }
            className={cn(
              chip,
              on ? chipOn : chipOff,
              !on && n === 0 && "opacity-60",
              // Marked by an admin or a moderator (docs/top-picks.md): gold; with a
              // «Топ-выбор» tour: orange. Chosen or not.
              featured.goldCategories.has(c.id)
                ? "gold-rim"
                : featured.topCategories.has(c.id) && "top-rim",
            )}
          >
            {refName(lang, c)}
            <span className={on ? "opacity-80" : "text-muted-foreground"}>{n}</span>
          </button>
        );
      })}
      {/* «Снаряжение» (docs/shop.md, «Снаряжение среди видов туров»): not a kind of
          tour but the shop, so a link after them rather than a filter. */}
      {shopOpen ? (
        <Link
          to={localePath(lang, "/shop") as "/shop"}
          data-testid="catalog-gear"
          className={cn(chip, chipOff, "gap-1.5 text-primary")}
        >
          <Backpack className="h-4 w-4" aria-hidden />
          {t.gearLink}
          <ChevronRight className="h-4 w-4 opacity-70" aria-hidden />
        </Link>
      ) : null}
      {/* «Отели» (docs/hotels-plan.md): the same, with the flag «hotels». */}
      {hotelsOn ? (
        <Link
          to={localePath(lang, "/hotels") as "/hotels"}
          data-testid="catalog-hotels"
          className={cn(chip, chipOff, "gap-1.5 text-primary")}
        >
          <BedDouble className="h-4 w-4" aria-hidden />
          {dict.hotels.guest.title}
          <ChevronRight className="h-4 w-4 opacity-70" aria-hidden />
        </Link>
      ) : null}
    </div>
  );
}

/** Leaving «Вокруг света» (the chosen type was it): its filters go. */
function leaveWorld(selected: string | undefined): CatalogSearchPatch {
  return selected ? clearWorld() : {};
}

/** The filter panel: the same in the desktop sidebar and the phone's sheet. */
export function FilterPanel({
  search,
  set,
  regions,
  facets,
  prices,
  world = null,
}: {
  search: CatalogSearch;
  set: SetSearch;
  regions: readonly RegionRow[];
  facets: Facets;
  prices: { min: number; max: number } | null;
  /** «Вокруг света» is chosen: its countries instead of the regions (docs/world-tours.md). */
  world?: WorldNames | null;
}) {
  const dict = useT();
  const t = dict.catalog;
  const duration = durationOf(search);
  const legend = "mb-2.5 p-0 text-[15px] font-extrabold text-foreground";
  return (
    <div className="flex flex-col gap-6">
      {world ? (
        <>
          <fieldset className="m-0 min-w-0 border-0 p-0">
            <legend className={legend}>{dict.world.catalog.where}</legend>
            <p className="mb-2.5 text-[12.5px] leading-snug text-muted-foreground">
              {dict.world.catalog.whereHint}
            </p>
            <WorldWhere search={search} set={set} facets={facets} names={world} />
          </fieldset>
          <WorldMore search={search} set={set} facets={facets} names={world} legend={legend} />
        </>
      ) : (
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className={legend}>{t.where}</legend>
          <p className="mb-2.5 text-[12.5px] leading-snug text-muted-foreground">{t.whereHint}</p>
          <RegionMap
            regions={regions}
            counts={facets.byRegion}
            selected={regionIds(search)}
            onToggle={(id) => {
              const r = regions.find((x) => x.id === id);
              set({ region: toggleRegion(search, id) }, ["region", r?.slug ?? id]);
            }}
          />
        </fieldset>
      )}

      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className={legend}>{t.duration}</legend>
        <div className="grid grid-cols-4 gap-1 rounded-[14px] bg-[#F2F1EC] p-1">
          {DURATIONS.map((d) => {
            const on = duration === d.id;
            return (
              <button
                key={d.id}
                type="button"
                aria-pressed={on}
                aria-label={t.durationChips[d.id]}
                onClick={() =>
                  set(durationPatch(on ? null : (d.id as DurationId)), [
                    "duration",
                    on ? "any" : d.id,
                  ])
                }
                className={cn(
                  "h-10 rounded-[10px] px-1 text-[13px] font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
                  on
                    ? "bg-primary text-primary-foreground shadow-[0_4px_12px_rgb(15_110_116/0.3)]"
                    : "text-[#4A5568] hover:bg-card",
                )}
              >
                {t.durations[d.id]}
              </button>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className={legend}>{t.price}</legend>
        <div className="grid grid-cols-2 gap-2.5">
          <PriceInput
            label={t.priceFrom}
            value={search.price_min}
            placeholder={prices?.min}
            onCommit={(v) => set({ price_min: v }, ["price", `min:${v ?? ""}`])}
          />
          <PriceInput
            label={t.priceTo}
            value={search.price_max}
            placeholder={prices?.max}
            onCommit={(v) => set({ price_max: v }, ["price", `max:${v ?? ""}`])}
          />
        </div>
      </fieldset>

      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className={legend}>{t.formatAndReviews}</legend>
        <div className="flex flex-wrap gap-2">
          {(["group", "individual"] as const).map((f) => {
            const on = search.format === f;
            return (
              <button
                key={f}
                type="button"
                aria-pressed={on}
                onClick={() => set({ format: on ? undefined : f }, ["format", on ? "any" : f])}
                className={cn(chip, on ? chipOn : chipOff)}
              >
                {f === "group" ? t.group : t.individual}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={search.min_rating === 4.5}
            onClick={() =>
              set({ min_rating: search.min_rating === 4.5 ? undefined : 4.5 }, ["rating", "4.5"])
            }
            className={cn(chip, search.min_rating === 4.5 ? chipOn : chipOff)}
          >
            {t.rating45}
          </button>
          <button
            type="button"
            aria-pressed={search.min_reviews === 1}
            onClick={() =>
              set({ min_reviews: search.min_reviews === 1 ? undefined : 1 }, ["reviews", "1"])
            }
            className={cn(chip, search.min_reviews === 1 ? chipOn : chipOff)}
          >
            {t.withReviews}
          </button>
        </div>
      </fieldset>
    </div>
  );
}

/** A price box: takes digits, applies on Enter or leaving the box. */
function PriceInput({
  label,
  value,
  placeholder,
  onCommit,
}: {
  label: string;
  value: number | undefined;
  placeholder: number | undefined;
  onCommit: (v: number | undefined) => void;
}) {
  const lang = useLang();
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => setText(value ? String(value) : ""), [value]);
  const commit = () => {
    const n = Number(text.replace(/\D/g, ""));
    const next = Number.isInteger(n) && n > 0 ? n : undefined;
    if (next !== value) onCommit(next);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") commit();
  };
  return (
    <label className="flex flex-col gap-0.5 rounded-[12px] border border-border bg-card px-3 py-2 focus-within:border-primary">
      <span className="text-[12px] text-muted-foreground">{label}</span>
      <input
        inputMode="numeric"
        value={text}
        placeholder={placeholder ? formatNumberIn(lang, placeholder) : ""}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
        className="w-full border-0 bg-transparent p-0 text-[16px] font-bold text-foreground outline-none placeholder:font-semibold placeholder:text-muted-foreground"
      />
    </label>
  );
}

type ChipItem = { key: string; label: string; remove: () => void };

/** What is chosen, as chips to take away one by one, and «Clear all». */
export function ActiveChips({
  search,
  set,
  regions,
  categories,
  names,
}: {
  search: CatalogSearch;
  set: SetSearch;
  regions: readonly RegionRow[];
  categories: readonly CatalogCategory[];
  /** Names of the catalog's countries, cities and activities. */
  names?: WorldNames | undefined;
}) {
  const items = useFilterLabels(search, set, regions, categories, names);
  const t = useT().catalog;
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={c.remove}
          aria-label={t.removeFilter.replace("{name}", c.label)}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary bg-secondary pl-3 pr-2 text-[13.5px] font-bold text-primary transition-colors duration-150 hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {c.label}
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      ))}
      {items.length > 1 ? (
        <button
          type="button"
          onClick={() => set(clearAll(), ["all", "reset"])}
          className="h-8 px-1 text-[13.5px] font-semibold text-[#4A5568] underline underline-offset-2 hover:text-foreground"
        >
          {t.resetAll}
        </button>
      ) : null}
    </div>
  );
}

/** A chip per chosen value (one per region), with its label and how to take it away. */
function useFilterLabels(
  s: CatalogSearch,
  set: SetSearch,
  regions: readonly RegionRow[],
  categories: readonly CatalogCategory[],
  names: WorldNames | undefined,
): ChipItem[] {
  const lang = useLang();
  const dict = useT();
  const t = dict.catalog;
  const items: ChipItem[] = [];
  for (const id of regionIds(s)) {
    const r = regions.find((x) => x.id === id);
    if (!r) continue;
    items.push({
      key: `region:${id}`,
      label: refName(lang, r),
      remove: () => set({ region: toggleRegion(s, id) }, ["region", r.slug ?? id]),
    });
  }
  if (s.category) {
    const c = categories.find((x) => x.id === s.category);
    if (c)
      items.push({
        key: "category",
        label: refName(lang, c),
        remove: () => set({ category: undefined, ...clearWorld() }, ["category", "all"]),
      });
  }
  // Trips abroad (docs/world-tours.md): a chip per part of the world, country, city, activity.
  for (const c of listParam(s.continent)) {
    const name = (dict.world.continents as Record<string, string>)[c];
    if (name)
      items.push({
        key: `continent:${c}`,
        label: name,
        remove: () => set({ continent: toggleListParam(s.continent, c) }, ["continent", c]),
      });
  }
  for (const code of listParam(s.country)) {
    const c = names?.countries.get(code);
    items.push({
      key: `country:${code}`,
      label: `${countryFlag(code)} ${c?.name ?? code}`,
      remove: () => set({ country: toggleListParam(s.country, code) }, ["country", code]),
    });
  }
  for (const slug of listParam(s.city)) {
    const c = names?.cities.get(slug);
    if (c)
      items.push({
        key: `city:${slug}`,
        label: c.name,
        remove: () => set({ city: toggleListParam(s.city, slug) }, ["city", slug]),
      });
  }
  for (const slug of listParam(s.activity)) {
    const a = names?.activities.get(slug);
    if (a)
      items.push({
        key: `activity:${slug}`,
        label: a.name,
        remove: () => set({ activity: toggleListParam(s.activity, slug) }, ["activity", slug]),
      });
  }
  if (s.flight)
    items.push({
      key: "flight",
      label: dict.world.withFlight,
      remove: () => set({ flight: undefined }, ["flight", "any"]),
    });
  if (s.meals)
    items.push({
      key: "meals",
      label: dict.world.allInclusive,
      remove: () => set({ meals: undefined }, ["meals", "any"]),
    });
  const d = filterLabel("duration", s, t, lang);
  if (d)
    items.push({
      key: "duration",
      label: d,
      remove: () => set(durationPatch(null), ["duration", "any"]),
    });
  const p = filterLabel("price", s, t, lang);
  if (p)
    items.push({
      key: "price",
      label: p,
      remove: () => set({ price_min: undefined, price_max: undefined }, ["price", "any"]),
    });
  if (s.format)
    items.push({
      key: "format",
      label: s.format === "group" ? t.group : t.individual,
      remove: () => set({ format: undefined }, ["format", "any"]),
    });
  const rating = filterLabel("rating", s, t, lang);
  if (rating)
    items.push({
      key: "rating",
      label: rating,
      remove: () => set({ min_rating: undefined }, ["rating", "any"]),
    });
  const reviews = filterLabel("reviews", s, t, lang);
  if (reviews)
    items.push({
      key: "reviews",
      label: reviews,
      remove: () => set({ min_reviews: undefined }, ["reviews", "any"]),
    });
  if (s.promoted)
    items.push({
      key: "promoted",
      label: t.promoted,
      remove: () => set({ promoted: undefined }, ["promoted", "any"]),
    });
  return items;
}

type CatalogTexts = ReturnType<typeof useT>["catalog"];

/** A filter's name for chips and hints («Один день», «до 3 000 сом», «С отзывами»). */
function filterLabel(
  f: CatalogFilter,
  s: CatalogSearch,
  t: CatalogTexts,
  lang: ReturnType<typeof useLang>,
): string | null {
  if (f === "duration") {
    const d = durationOf(s);
    if (d) return t.durationChips[d];
    const parts = [
      s.min_hours ? t.hoursFrom.replace("{n}", String(s.min_hours)) : "",
      s.max_hours ? t.hoursTo.replace("{n}", String(s.max_hours)) : "",
    ].filter(Boolean);
    return parts.length ? parts.join(" ") : null;
  }
  if (f === "price") {
    const from = s.price_min ? formatNumberIn(lang, s.price_min) : "";
    const to = s.price_max ? formatNumberIn(lang, s.price_max) : "";
    if (from && to) return t.priceChipRange.replace("{from}", from).replace("{to}", to);
    if (from) return t.priceChipFrom.replace("{from}", from);
    if (to) return t.priceChipTo.replace("{to}", to);
    return null;
  }
  if (f === "rating")
    return s.min_rating
      ? t.ratingChip.replace("{n}", String(s.min_rating).replace(".", lang === "en" ? "." : ","))
      : null;
  if (f === "reviews")
    return s.min_reviews
      ? s.min_reviews === 1
        ? t.withReviews
        : t.reviewsChip.replace("{n}", String(s.min_reviews))
      : null;
  return null;
}

/** A filter of trips abroad, named for a hint: «Турция, Грузия», «С перелётом». */
function worldFilterName(
  f: CatalogFilter,
  s: CatalogSearch,
  dict: ReturnType<typeof useT>,
  names: WorldNames | undefined,
): string | null {
  const continents = dict.world.continents as Record<string, string>;
  if (f === "continent")
    return listParam(s.continent)
      .map((c) => continents[c] ?? c)
      .join(", ");
  if (f === "country")
    return listParam(s.country)
      .map((c) => names?.countries.get(c)?.name ?? c)
      .join(", ");
  if (f === "city")
    return listParam(s.city)
      .map((c) => names?.cities.get(c)?.name ?? c)
      .join(", ");
  if (f === "activity")
    return listParam(s.activity)
      .map((c) => names?.activities.get(c)?.name ?? c)
      .join(", ");
  if (f === "flight") return dict.world.withFlight;
  if (f === "meals") return dict.world.allInclusive;
  return null;
}

type Hint = { key: string; text: string; apply: () => void; gain: number };

/**
 * Few tours left (three or fewer, filters on): up to three ways to get more —
 * dropping one filter («Без «Один день» — ещё 2 тура») or adding a
 * neighbouring region that has tours («Рядом: Иссык-Кульская область — 1 тур»).
 */
export function FewResultsHints({
  search,
  set,
  regions,
  categories,
  facets,
  names,
}: {
  search: CatalogSearch;
  set: SetSearch;
  regions: readonly RegionRow[];
  categories: readonly CatalogCategory[];
  facets: Facets;
  names?: WorldNames | undefined;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.catalog;
  const active = activeFilters(search).filter((f) => f !== "q");
  if (active.length === 0 || facets.total > 3) return null;

  const hints: Hint[] = [];
  for (const f of active) {
    const gain = facets.hidden.get(f) ?? 0;
    if (gain <= 0) continue;
    const name =
      f === "region"
        ? regionIds(search)
            .map((id) => regions.find((r) => r.id === id))
            .filter((r): r is RegionRow => !!r)
            .map((r) => shortRegionName(refName(lang, r)))
            .join(", ")
        : f === "category"
          ? (() => {
              const c = categories.find((x) => x.id === search.category);
              return c ? refName(lang, c) : "";
            })()
          : f === "format"
            ? search.format === "group"
              ? t.group
              : t.individual
            : f === "promoted"
              ? t.promoted
              : (worldFilterName(f, search, dict, names) ?? filterLabel(f, search, t, lang) ?? "");
    if (!name) continue;
    hints.push({
      key: `drop:${f}`,
      gain,
      text: t.relaxWithout
        .replace("{name}", name)
        .replace("{tours}", count(lang, gain, UNITS.tour)),
      apply: () =>
        set(Object.fromEntries(FILTER_PARAMS[f].map((k) => [k, undefined])) as CatalogSearchPatch, [
          f,
          "drop",
        ]),
    });
  }

  // Neighbours of the chosen regions that have tours with the other filters.
  const chosen = regionIds(search);
  if (chosen.length > 0) {
    const tiles = new Map<RegionTile, RegionRow>();
    for (const r of regions) {
      const tile = regionTile(r);
      if (tile && !tiles.has(tile)) tiles.set(tile, r);
    }
    const seen = new Set<string>();
    for (const id of chosen) {
      const r = regions.find((x) => x.id === id);
      const tile = r ? regionTile(r) : null;
      if (!tile) continue;
      for (const nTile of NEIGHBOURS[tile]) {
        const nr = tiles.get(nTile);
        if (!nr || chosen.includes(nr.id) || seen.has(nr.id)) continue;
        seen.add(nr.id);
        const gain = facets.byRegion.get(nr.id) ?? 0;
        if (gain <= 0) continue;
        hints.push({
          key: `near:${nr.id}`,
          gain,
          text: t.nearby
            .replace("{region}", refName(lang, nr))
            .replace("{tours}", count(lang, gain, UNITS.tour)),
          apply: () => set({ region: toggleRegion(search, nr.id) }, ["region", nr.slug ?? nr.id]),
        });
      }
    }
  }

  const best = hints.sort((a, b) => b.gain - a.gain).slice(0, 3);
  if (best.length === 0) return null;
  return (
    <div className="rounded-[16px] border border-dashed border-[#C9C6BE] bg-card p-4 md:p-5">
      <p className="text-[15px] font-bold text-foreground">{t.few}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {best.map((h) => (
          <button
            key={h.key}
            type="button"
            onClick={h.apply}
            className="inline-flex min-h-10 items-center rounded-[12px] border border-border bg-card px-3.5 py-2 text-left text-[14px] font-semibold text-foreground transition-colors duration-150 hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {h.text}
          </button>
        ))}
      </div>
    </div>
  );
}
