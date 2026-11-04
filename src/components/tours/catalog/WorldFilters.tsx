import { count, UNITS, useLang, useT } from "@/i18n";
import { listParam, toggleListParam, type CatalogSearch, type WorldNames } from "@/lib/catalog";
import { countryFlag, WORLD_CONTINENTS, type WorldContinent } from "@/lib/world";
import { cn } from "@/lib/utils";
import type { Facets, SetSearch } from "@/components/tours/catalog/CatalogFilters";

/*
 * The catalog's filters for «Вокруг света» (docs/world-tours.md), in place of
 * the region schematic: the parts of the world as tiles, the countries with
 * flags, the cities of the chosen countries; then what to do and what the
 * package includes. Each with how many tours it would show.
 */

/** Where each part of the world sits on the 3 × 2 schematic, roughly as on a map. */
const TILE: Record<WorldContinent, string> = {
  northAmerica: "col-start-1 row-start-1",
  europe: "col-start-2 row-start-1",
  asia: "col-start-3 row-start-1",
  southAmerica: "col-start-1 row-start-2",
  africa: "col-start-2 row-start-2",
  oceania: "col-start-3 row-start-2",
};

const chip =
  "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[13.5px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none";
const chipOff = "border-border bg-card text-[#4A5568] hover:border-primary/50";
const chipOn =
  "border-primary bg-primary text-primary-foreground shadow-[0_4px_12px_rgb(15_110_116/0.3)]";

export function ContinentMap({
  counts,
  selected,
  onToggle,
  size = "sm",
  className,
}: {
  counts: ReadonlyMap<string, number>;
  selected: readonly string[];
  onToggle: (c: WorldContinent) => void;
  size?: "sm" | "lg";
  className?: string;
}) {
  const lang = useLang();
  const t = useT().world;
  return (
    <div
      role="group"
      aria-label={t.catalog.continents}
      className={cn(
        "grid grid-cols-3 grid-rows-2 gap-1.5 rounded-[16px] border border-[#DCE6E3] bg-[#EAF1EF] p-1.5",
        className,
      )}
    >
      {WORLD_CONTINENTS.map((c) => {
        const n = counts.get(c) ?? 0;
        const on = selected.includes(c);
        return (
          <button
            key={c}
            type="button"
            aria-pressed={on}
            aria-label={`${t.continents[c]}, ${count(lang, n, UNITS.tour)}`}
            onClick={() => onToggle(c)}
            className={cn(
              "flex flex-col items-start justify-between gap-0.5 rounded-[12px] border text-left font-extrabold leading-tight transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:transition-none",
              size === "lg" ? "min-h-[72px] p-2.5 text-[13.5px]" : "min-h-[58px] p-2 text-[12px]",
              TILE[c],
              on
                ? "border-primary bg-primary text-primary-foreground shadow-[0_4px_12px_rgb(15_110_116/0.3)]"
                : n > 0
                  ? "border-primary/70 bg-card text-foreground hover:border-primary"
                  : "border-border bg-[#F7F6F2] text-muted-foreground hover:border-primary/50",
            )}
          >
            <span className="max-w-full">{t.continents[c]}</span>
            <span aria-hidden className="font-semibold">
              {n > 0 ? n : "—"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** «Куда»: parts of the world, countries, cities. */
export function WorldWhere({
  search,
  set,
  facets,
  names,
  size = "sm",
}: {
  search: CatalogSearch;
  set: SetSearch;
  facets: Facets;
  names: WorldNames;
  size?: "sm" | "lg";
}) {
  const t = useT().world.catalog;
  const continents = listParam(search.continent);
  const countries = listParam(search.country);
  const cities = listParam(search.city);
  // Countries of the chosen parts of the world (all when none), most tours first;
  // chosen ones stay even without tours.
  const shownCountries = [...names.countries.entries()]
    .filter(
      ([code, c]) =>
        countries.includes(code) ||
        ((continents.length === 0 || continents.includes(c.continent)) &&
          (facets.byCountry.get(code) ?? 0) > 0),
    )
    .sort(
      ([a, x], [b, y]) =>
        (facets.byCountry.get(b) ?? 0) - (facets.byCountry.get(a) ?? 0) ||
        x.name.localeCompare(y.name),
    );
  const shownCities = [...names.cities.entries()]
    .filter(
      ([slug, c]) =>
        cities.includes(slug) ||
        (countries.includes(c.country) && (facets.byCity.get(slug) ?? 0) > 0),
    )
    .sort(
      ([a, x], [b, y]) =>
        (facets.byCity.get(b) ?? 0) - (facets.byCity.get(a) ?? 0) || x.name.localeCompare(y.name),
    );
  return (
    <div className="flex flex-col gap-3" data-testid="world-where">
      <ContinentMap
        size={size}
        counts={facets.byContinent}
        selected={continents}
        onToggle={(c) => set({ continent: toggleListParam(search.continent, c) }, ["continent", c])}
      />
      <div role="group" aria-label={t.countries}>
        {shownCountries.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {shownCountries.map(([code, c]) => {
              const on = countries.includes(code);
              const n = facets.byCountry.get(code) ?? 0;
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    // Taking a country away takes its cities away too.
                    const patch: Parameters<SetSearch>[0] = {
                      country: toggleListParam(search.country, code),
                    };
                    if (on) {
                      const left = cities.filter((s) => names.cities.get(s)?.country !== code);
                      patch.city = left.length ? left.join(",") : undefined;
                    }
                    set(patch, ["country", code]);
                  }}
                  className={cn(chip, on ? chipOn : chipOff, !on && n === 0 && "opacity-60")}
                >
                  <span aria-hidden>{countryFlag(code)}</span>
                  {c.name}
                  <span className={on ? "opacity-80" : "text-muted-foreground"}>{n}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-[13px] text-muted-foreground">{t.noCountries}</p>
        )}
      </div>
      {shownCities.length > 0 ? (
        <div role="group" aria-label={t.cities} className="flex flex-wrap gap-2">
          {shownCities.map(([slug, c]) => {
            const on = cities.includes(slug);
            return (
              <button
                key={slug}
                type="button"
                aria-pressed={on}
                onClick={() => set({ city: toggleListParam(search.city, slug) }, ["city", slug])}
                className={cn(chip, "h-8 text-[13px]", on ? chipOn : chipOff)}
              >
                {c.name}
                <span className={on ? "opacity-80" : "text-muted-foreground"}>
                  {facets.byCity.get(slug) ?? 0}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/** «Чем заняться» and «Что входит», for the filter panel. */
export function WorldMore({
  search,
  set,
  facets,
  names,
  legend,
}: {
  search: CatalogSearch;
  set: SetSearch;
  facets: Facets;
  names: WorldNames;
  legend: string;
}) {
  const t = useT().world;
  const activities = listParam(search.activity);
  const shown = [...names.activities.entries()]
    .filter(([slug]) => activities.includes(slug) || (facets.byActivity.get(slug) ?? 0) > 0)
    .sort(
      ([a, x], [b, y]) =>
        (facets.byActivity.get(b) ?? 0) - (facets.byActivity.get(a) ?? 0) ||
        x.name.localeCompare(y.name),
    );
  const hasPackage =
    facets.withFlight > 0 || facets.allInclusive > 0 || search.flight || search.meals;
  return (
    <>
      {shown.length > 0 ? (
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className={legend}>{t.catalog.activities}</legend>
          <div className="flex flex-wrap gap-2">
            {shown.map(([slug, a]) => {
              const on = activities.includes(slug);
              return (
                <button
                  key={slug}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    set({ activity: toggleListParam(search.activity, slug) }, ["activity", slug])
                  }
                  className={cn(chip, on ? chipOn : chipOff)}
                >
                  {a.name}
                  <span className={on ? "opacity-80" : "text-muted-foreground"}>
                    {facets.byActivity.get(slug) ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      {hasPackage ? (
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className={legend}>{t.catalog.package}</legend>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={!!search.flight}
              onClick={() =>
                set({ flight: search.flight ? undefined : true }, [
                  "flight",
                  search.flight ? "any" : "1",
                ])
              }
              className={cn(chip, search.flight ? chipOn : chipOff)}
            >
              {t.withFlight}
              <span className={search.flight ? "opacity-80" : "text-muted-foreground"}>
                {facets.withFlight}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={search.meals === "ai"}
              onClick={() =>
                set({ meals: search.meals ? undefined : "ai" }, [
                  "meals",
                  search.meals ? "any" : "ai",
                ])
              }
              className={cn(chip, search.meals ? chipOn : chipOff)}
            >
              {t.allInclusive}
              <span className={search.meals ? "opacity-80" : "text-muted-foreground"}>
                {facets.allInclusive}
              </span>
            </button>
          </div>
        </fieldset>
      ) : null}
    </>
  );
}
