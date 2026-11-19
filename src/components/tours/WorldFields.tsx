import { ArrowDown, ArrowUp, Bus, Plane, Plus, ShieldCheck, X } from "lucide-react";
import { useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ActivityIcon } from "@/components/world/ActivityIcon";
import { useCabinetLang, useCabinetT } from "@/i18n/cabinet";
import {
  countryFlag,
  fold,
  MEAL_PLANS,
  useWorldReference,
  type MealPlan,
  type WorldCity,
  type WorldCountry,
  type WorldDraft,
  type WorldDraftCountry,
} from "@/lib/world";
import { cn } from "@/lib/utils";

/** Kyrgyzstan is not «abroad»: its places are chosen in «Места». */
const HOME_COUNTRY = "KG";
const MAX_COUNTRIES = 15;
const MAX_CITIES = 30;

const selectClass =
  "h-12 w-full appearance-none rounded-[12px] border border-input bg-card px-4 text-[16px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

/**
 * «Куда едем» of a «Вокруг света» tour (docs/world-tours.md): the route —
 * countries in order, each with its cities and nights; activities; what the
 * package includes. Typing a city in «Добавить страну или город» picks its
 * country too; a city that is not in the list is added as typed.
 */
export function WorldFields({
  value,
  onChange,
}: {
  value: WorldDraft;
  onChange: (v: WorldDraft) => void;
}) {
  const lang = useCabinetLang();
  const dict = useCabinetT();
  const t = dict.tourEditor.world;
  const ref = useWorldReference(lang);
  const countries = useMemo(
    () => (ref.data?.countries ?? []).filter((c) => c.code !== HOME_COUNTRY),
    [ref.data],
  );
  const byCode = useMemo(() => new Map(countries.map((c) => [c.code, c])), [countries]);
  const citiesOf = useMemo(() => {
    const m = new Map<string, WorldCity[]>();
    for (const c of ref.data?.cities ?? []) m.set(c.country, [...(m.get(c.country) ?? []), c]);
    return m;
  }, [ref.data]);

  const setCountries = (list: WorldDraftCountry[]) => onChange({ ...value, countries: list });
  const cityCount = value.countries.reduce((n, c) => n + c.cities.length, 0);

  /** Adds a country (at the end), or a city to its country (the country first if it is new). */
  const add = (code: string, city?: WorldCity) => {
    const i = value.countries.findIndex((c) => c.code === code);
    if (i === -1) {
      if (value.countries.length >= MAX_COUNTRIES) return;
      setCountries([
        ...value.countries,
        { code, cities: city ? [{ id: city.id, name: city.name, nights: "" }] : [] },
      ]);
      return;
    }
    if (!city) return;
    addCity(i, { id: city.id, name: city.name });
  };

  const addCity = (i: number, city: { id: string | null; name: string }) => {
    const c = value.countries[i];
    if (!c || cityCount >= MAX_CITIES) return;
    const name = city.name.trim().replace(/\s+/g, " ");
    if (!name) return;
    // A typed name that is in the list is that city.
    const known =
      city.id === null
        ? (citiesOf.get(c.code) ?? []).find((x) =>
            [x.name, x.name_en, ...x.synonyms].some((n) => fold(n) === fold(name)),
          )
        : undefined;
    const next = known ? { id: known.id, name: known.name } : { id: city.id, name };
    if (c.cities.some((x) => (next.id ? x.id === next.id : fold(x.name) === fold(next.name))))
      return;
    setCountries(
      value.countries.map((x, j) =>
        j === i ? { ...x, cities: [...x.cities, { ...next, nights: "" }] } : x,
      ),
    );
  };

  const move = (i: number, by: -1 | 1) => {
    const list = [...value.countries];
    const [item] = list.splice(i, 1);
    list.splice(i + by, 0, item!);
    setCountries(list);
  };

  const toggle = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

  return (
    <div className="flex flex-col gap-7" data-testid="world-fields">
      <p className="text-[14px] text-muted-foreground">{t.intro}</p>

      <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-1 p-0 text-[15px] font-semibold text-foreground">{t.route}</legend>
        {value.countries.length > 0 ? (
          <ol className="flex flex-col gap-3">
            {value.countries.map((c, i) => (
              <CountryBlock
                key={c.code}
                index={i}
                total={value.countries.length}
                draft={c}
                country={byCode.get(c.code)}
                cities={citiesOf.get(c.code) ?? []}
                canAddCity={cityCount < MAX_CITIES}
                onAddCity={(city) => addCity(i, city)}
                onChange={(next) =>
                  setCountries(value.countries.map((x, j) => (j === i ? next : x)))
                }
                onRemove={() => setCountries(value.countries.filter((_, j) => j !== i))}
                onMove={(by) => move(i, by)}
              />
            ))}
          </ol>
        ) : null}
        {value.countries.length < MAX_COUNTRIES ? (
          <PlacePicker
            countries={countries}
            cities={ref.data?.cities ?? []}
            byCode={byCode}
            chosen={value.countries.map((c) => c.code)}
            loading={ref.isPending}
            onPick={add}
          />
        ) : null}
        {ref.isError ? <p className="text-[14px] text-destructive">{t.loadError}</p> : null}
      </fieldset>

      <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-1 p-0 text-[15px] font-semibold text-foreground">
          {t.activities}
        </legend>
        <div className="flex flex-wrap gap-2">
          {(ref.data?.activities ?? []).map((a) => {
            const on = value.activities.includes(a.slug);
            return (
              <button
                key={a.slug}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => onChange({ ...value, activities: toggle(value.activities, a.slug) })}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary",
                )}
              >
                <ActivityIcon icon={a.icon} />
                {a.name}
              </button>
            );
          })}
          {value.custom_activities.map((name) => (
            <span
              key={name}
              className="inline-flex h-10 items-center gap-1 rounded-full border border-primary bg-secondary pl-3.5 pr-1 text-[14px] font-semibold text-primary"
            >
              {name}
              <button
                type="button"
                aria-label={t.removeActivity.replace("{name}", name)}
                onClick={() =>
                  onChange({
                    ...value,
                    custom_activities: value.custom_activities.filter((x) => x !== name),
                  })
                }
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-primary/10"
              >
                <X className="h-4 w-4" />
              </button>
            </span>
          ))}
        </div>
        {value.custom_activities.length < 10 ? (
          <OwnActivity
            onAdd={(name) => {
              const known = (ref.data?.activities ?? []).find((a) => fold(a.name) === fold(name));
              if (known) {
                if (!value.activities.includes(known.slug))
                  onChange({ ...value, activities: [...value.activities, known.slug] });
                return;
              }
              if (value.custom_activities.some((x) => fold(x) === fold(name))) return;
              onChange({ ...value, custom_activities: [...value.custom_activities, name] });
            }}
          />
        ) : null}
      </fieldset>

      <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-1 p-0 text-[15px] font-semibold text-foreground">{t.package}</legend>
        <div className="flex flex-wrap gap-2">
          <PackageToggle
            on={value.flight}
            icon={<Plane className="h-4 w-4" />}
            onClick={() => onChange({ ...value, flight: !value.flight })}
          >
            {t.flight}
          </PackageToggle>
          <PackageToggle
            on={value.transfer}
            icon={<Bus className="h-4 w-4" />}
            onClick={() => onChange({ ...value, transfer: !value.transfer })}
          >
            {t.transfer}
          </PackageToggle>
          <PackageToggle
            on={value.insurance}
            icon={<ShieldCheck className="h-4 w-4" />}
            onClick={() => onChange({ ...value, insurance: !value.insurance })}
          >
            {t.insurance}
          </PackageToggle>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">{t.hotel}</span>
            <select
              value={value.hotel_stars}
              onChange={(e) => onChange({ ...value, hotel_stars: e.target.value })}
              className={selectClass}
            >
              <option value="">{t.notSaid}</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={String(n)}>
                  {t.stars.replace("{n}", String(n))}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">{t.meals}</span>
            <select
              value={value.meals}
              onChange={(e) => onChange({ ...value, meals: e.target.value as MealPlan | "" })}
              className={selectClass}
            >
              <option value="">{t.notSaid}</option>
              {MEAL_PLANS.map((m) => (
                <option key={m} value={m}>
                  {dict.world.meals[m]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-[13px] text-muted-foreground">{t.packageHint}</p>
      </fieldset>
    </div>
  );
}

function CountryBlock({
  index,
  total,
  draft,
  country,
  cities,
  canAddCity,
  onAddCity,
  onChange,
  onRemove,
  onMove,
}: {
  index: number;
  total: number;
  draft: WorldDraftCountry;
  country: WorldCountry | undefined;
  cities: WorldCity[];
  canAddCity: boolean;
  onAddCity: (city: { id: string | null; name: string }) => void;
  onChange: (next: WorldDraftCountry) => void;
  onRemove: () => void;
  onMove: (by: -1 | 1) => void;
}) {
  const dict = useCabinetT();
  const t = dict.tourEditor.world;
  const name = country?.name ?? draft.code;
  const free = cities.filter((c) => !draft.cities.some((x) => x.id === c.id));
  const iconButton =
    "flex h-9 w-9 items-center justify-center rounded-[10px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground disabled:opacity-40";
  return (
    <li
      className="flex flex-col gap-3 rounded-[14px] border border-border bg-card p-3.5 sm:p-4"
      data-testid="world-country"
      data-code={draft.code}
    >
      <div className="flex items-center gap-2">
        <span aria-hidden className="text-[22px] leading-none">
          {countryFlag(draft.code)}
        </span>
        <span className="min-w-0 flex-1 truncate text-[16px] font-bold text-foreground">
          {index + 1}. {name}
        </span>
        <button
          type="button"
          aria-label={t.moveUp.replace("{name}", name)}
          disabled={index === 0}
          onClick={() => onMove(-1)}
          className={iconButton}
        >
          <ArrowUp className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={t.moveDown.replace("{name}", name)}
          disabled={index === total - 1}
          onClick={() => onMove(1)}
          className={iconButton}
        >
          <ArrowDown className="h-4 w-4" />
        </button>
        <button
          type="button"
          aria-label={t.removeCountry.replace("{name}", name)}
          onClick={onRemove}
          className={cn(iconButton, "hover:text-destructive")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {draft.cities.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {draft.cities.map((c, j) => (
            <li key={`${c.id ?? c.name}`} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-[15px] text-foreground">
                {c.name}
                {c.id ? null : (
                  <span className="ml-1.5 text-[12px] text-muted-foreground">{t.ownCity}</span>
                )}
              </span>
              <label className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <input
                  inputMode="numeric"
                  value={c.nights}
                  maxLength={2}
                  aria-label={t.nightsIn.replace("{city}", c.name)}
                  placeholder="—"
                  onChange={(e) =>
                    onChange({
                      ...draft,
                      cities: draft.cities.map((x, k) =>
                        k === j ? { ...x, nights: e.target.value.replace(/\D/g, "") } : x,
                      ),
                    })
                  }
                  className="h-10 w-14 rounded-[10px] border border-input bg-card text-center text-[16px] font-semibold text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
                />
                {t.nights}
              </label>
              <button
                type="button"
                aria-label={t.removeCity.replace("{name}", c.name)}
                onClick={() =>
                  onChange({ ...draft, cities: draft.cities.filter((_, k) => k !== j) })
                }
                className={cn(iconButton, "hover:text-destructive")}
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {canAddCity ? (
        <SuggestInput
          label={t.addCityIn.replace("{country}", name)}
          placeholder={t.addCity}
          options={(q) =>
            matchCities(free, q, 8).map((c) => ({ key: c.id, label: c.name, value: c }))
          }
          onPick={(c) => onAddCity({ id: c.id, name: c.name })}
          onEnter={(text) => onAddCity({ id: null, name: text })}
          enterHint={(text) => t.addOwnCity.replace("{name}", text)}
          openOnFocus
        />
      ) : null}
    </li>
  );
}

type PlaceOption =
  | { kind: "country"; country: WorldCountry }
  | { kind: "city"; city: WorldCity; country: WorldCountry };

/** «Добавить страну или город»: popular countries when empty; countries and cities as you type. */
function PlacePicker({
  countries,
  cities,
  byCode,
  chosen,
  loading,
  onPick,
}: {
  countries: WorldCountry[];
  cities: WorldCity[];
  byCode: Map<string, WorldCountry>;
  chosen: string[];
  loading: boolean;
  onPick: (code: string, city?: WorldCity) => void;
}) {
  const dict = useCabinetT();
  const t = dict.tourEditor.world;
  const popular = useMemo(
    () =>
      countries
        .filter((c) => c.popular !== null)
        .sort((a, b) => (a.popular ?? 0) - (b.popular ?? 0)),
    [countries],
  );
  const options = (q: string) => {
    const f = fold(q);
    if (!f) {
      return popular
        .filter((c) => !chosen.includes(c.code))
        .slice(0, 10)
        .map((c) => countryOption({ kind: "country", country: c }));
    }
    const list: PlaceOption[] = [
      ...matchCountries(countries, q, 6)
        .filter((c) => !chosen.includes(c.code))
        .map((c) => ({ kind: "country" as const, country: c })),
      ...matchCities(cities, q, 6)
        .map((city) => ({ kind: "city" as const, city, country: byCode.get(city.country)! }))
        .filter((o) => !!o.country),
    ];
    return list.map(countryOption);
  };
  return (
    <div className="flex flex-col gap-2">
      <SuggestInput
        label={t.addPlace}
        placeholder={loading ? dict.common.loading : t.addPlacePlaceholder}
        disabled={loading}
        options={options}
        onPick={(o) =>
          o.kind === "city" ? onPick(o.country.code, o.city) : onPick(o.country.code)
        }
        openOnFocus
        icon={<Plus className="h-4 w-4" />}
      />
      {chosen.length === 0 && popular.length > 0 ? (
        <div className="flex flex-wrap gap-2" aria-label={t.popular} role="group">
          {popular.slice(0, 8).map((c) => (
            <button
              key={c.code}
              type="button"
              onClick={() => onPick(c.code)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              <span aria-hidden>{countryFlag(c.code)}</span>
              {c.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function countryOption(o: PlaceOption): Suggestion<PlaceOption> {
  return o.kind === "country"
    ? {
        key: `c:${o.country.code}`,
        label: o.country.name,
        prefix: countryFlag(o.country.code),
        value: o,
      }
    : {
        key: `t:${o.city.id}`,
        label: o.city.name,
        hint: o.country.name,
        prefix: countryFlag(o.country.code),
        value: o,
      };
}

/** How well a name matches what is typed: 2 — starts with it, 1 — has it, 0 — no. */
function score(names: string[], q: string) {
  const f = fold(q);
  let best = 0;
  for (const n of names) {
    const v = fold(n);
    if (v.startsWith(f)) return 2;
    if (v.includes(f)) best = 1;
  }
  return best;
}

function matchCountries(list: WorldCountry[], q: string, limit: number) {
  return list
    .map((c) => ({ c, s: score([c.name, c.name_en, ...c.synonyms], q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || (a.c.popular ?? 99) - (b.c.popular ?? 99))
    .slice(0, limit)
    .map((x) => x.c);
}

function matchCities(list: WorldCity[], q: string, limit: number) {
  if (!fold(q)) {
    return [...list]
      .sort((a, b) => (a.popular ?? 99) - (b.popular ?? 99) || a.name.localeCompare(b.name, "ru"))
      .slice(0, limit);
  }
  return list
    .map((c) => ({ c, s: score([c.name, c.name_en, ...c.synonyms], q) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || (a.c.popular ?? 99) - (b.c.popular ?? 99))
    .slice(0, limit)
    .map((x) => x.c);
}

type Suggestion<V> = { key: string; label: string; hint?: string; prefix?: string; value: V };

/**
 * A text box with suggestions under it (a combobox): arrows and Enter pick
 * one; Enter with none highlighted calls onEnter with the text (an own city).
 */
function SuggestInput<V>({
  label,
  placeholder,
  options,
  onPick,
  onEnter,
  enterHint,
  openOnFocus = false,
  disabled = false,
  icon,
}: {
  label: string;
  placeholder: string;
  options: (query: string) => Suggestion<V>[];
  onPick: (v: V) => void;
  onEnter?: (text: string) => void;
  enterHint?: (text: string) => string;
  openOnFocus?: boolean;
  disabled?: boolean;
  icon?: ReactNode;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const list = open ? options(text) : [];
  const typed = text.trim();
  const own = !!onEnter && typed.length > 0;
  const count = list.length + (own ? 1 : 0);

  const pick = (i: number) => {
    if (i < list.length) onPick(list[i]!.value);
    else if (own) onEnter!(typed);
    setText("");
    setActive(-1);
    // Closed until the next letter: the list never covers the fields under it.
    setOpen(false);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => (count ? (a + 1) % count : -1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (count ? (a - 1 + count) % count : -1));
    } else if (e.key === "Enter") {
      // Never submits the tour form.
      e.preventDefault();
      if (active >= 0 && active < count) pick(active);
      else if (own) pick(list.length);
      else if (list.length === 1) pick(0);
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <div className="relative">
        {icon ? (
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground">
            {icon}
          </span>
        ) : null}
        <input
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={open && count > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
          value={text}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => openOnFocus && setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className={cn(
            "h-12 w-full rounded-[12px] border border-input bg-card pr-4 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 disabled:opacity-60",
            icon ? "pl-10" : "pl-4",
          )}
        />
      </div>
      {open && count > 0 ? (
        <ul
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className="absolute inset-x-0 top-[calc(100%+4px)] z-20 max-h-72 overflow-y-auto rounded-[12px] border border-border bg-card p-1 shadow-[var(--shadow-card-hover)]"
        >
          {list.map((o, i) => (
            <li
              key={o.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              // mousedown: before the input's blur closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(i);
              }}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-[8px] px-3 py-2.5 text-[15px] text-foreground",
                i === active ? "bg-secondary" : "hover:bg-secondary/60",
              )}
            >
              {o.prefix ? <span aria-hidden>{o.prefix}</span> : null}
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
              {o.hint ? <span className="text-[13px] text-muted-foreground">{o.hint}</span> : null}
            </li>
          ))}
          {own ? (
            <li
              id={`${id}-${list.length}`}
              role="option"
              aria-selected={active === list.length}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(list.length);
              }}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-[8px] px-3 py-2.5 text-[15px] font-semibold text-primary",
                active === list.length ? "bg-secondary" : "hover:bg-secondary/60",
              )}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {enterHint ? enterHint(typed) : typed}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}

/** «Своя активность»: a box and «Добавить»; Enter adds too. */
function OwnActivity({ onAdd }: { onAdd: (name: string) => void }) {
  const dict = useCabinetT();
  const t = dict.tourEditor.world;
  const id = useId();
  const [text, setText] = useState("");
  const add = () => {
    const name = text.trim().replace(/\s+/g, " ");
    if (!name) return;
    onAdd(name.slice(0, 40));
    setText("");
  };
  return (
    <div className="flex max-w-md gap-2">
      <label htmlFor={id} className="sr-only">
        {t.ownActivity}
      </label>
      <input
        id={id}
        value={text}
        maxLength={40}
        placeholder={t.ownActivity}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
        className="h-11 min-w-0 flex-1 rounded-[12px] border border-input bg-card px-4 text-[16px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
      />
      <button
        type="button"
        onClick={add}
        disabled={!text.trim()}
        className="inline-flex h-11 items-center gap-1.5 rounded-[12px] border border-primary px-4 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary disabled:opacity-50"
      >
        <Plus className="h-4 w-4" />
        {t.add}
      </button>
    </div>
  );
}

function PackageToggle({
  on,
  icon,
  onClick,
  children,
}: {
  on: boolean;
  icon: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150",
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      {icon}
      {children}
    </button>
  );
}
