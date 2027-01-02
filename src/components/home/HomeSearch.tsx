import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { X } from "lucide-react";
import { useEffect, useReducer, useRef, useState, type FormEvent } from "react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { Bone } from "@/components/Skeletons";
import { count, formatDurationIn, formatNumberIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import type { Dict, SiteLang } from "@/i18n";
import { trackTourCardClick } from "@/lib/analytics";
import { CURRENCY_OF, formatMoney } from "@/lib/currency";
import { getImageUrl } from "@/lib/images";
import type { Found, SearchBook, SearchPart } from "@/lib/smartSearch";
import { catalogKey, fetchCatalogTours, type CatalogTour } from "@/lib/tours";
import { useSmartSearch } from "@/lib/useSmartSearch";
import { cn } from "@/lib/utils";

/*
 * The home page's search line (docs/search.md; styles: homeSearch.css). Hints
 * type themselves in the empty field; the compass on the button points from
 * Bishkek to the place asked for and says how many tours there are; the first
 * three and what was understood stand under the field. The button opens the
 * catalog with the text, an empty field looks for the hint it shows.
 */

/** Where each hint's place lies from Bishkek (t.home.search.hints); null — the needle stays. */
const HINT_BEARINGS = [159, 0, 98, null, 195, null] as const;
/** Milliseconds: a letter typed, a letter erased, a whole hint on screen. */
const TYPE_MS = 38;
const ERASE_MS = 14;
const HOLD_MS = 1900;
/** The compass's turn on a press, and how long to wait for the tours before the catalog opens anyway. */
const SPIN_MS = 450;
const WAIT_MS = 4000;
/** English and Kyrgyz: the server is asked when the typing stops for this long. */
const SETTLE_MS = 200;
/** Tours under the field; the rest are in the catalog. */
const ROWS = 3;
const SUGGESTIONS = 4;
/** Phones and tablets: the field goes up under the header, so the keyboard does not cover the results. */
const NARROW = "(max-width: 1023px)";

/** The needle's next angle: the short way to `to`, and a whole turn when it spins. */
const turnNeedle = (deg: number, { to, spin }: { to: number | null; spin: boolean }) =>
  deg + (to === null ? 0 : ((((to - deg) % 360) + 540) % 360) - 180) + (spin ? 360 : 0);

export function HomeSearch({
  still,
  reduced,
  className,
}: {
  /** The hints do not move: paused, off screen or a hidden tab. */
  still: boolean;
  reduced: boolean;
  className?: string;
}) {
  const navigate = useNavigate();
  const lang = useLang();
  const t = useT();
  const s = t.home.search;
  const formRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [text, setText] = useState("");
  // What was typed before the page came alive.
  useEffect(() => {
    const typed = inputRef.current?.value;
    if (!typed) return;
    setText(typed);
    setWanted(true);
  }, []);
  const [hintAt, setHintAt] = useState(0);
  /** The visitor is in the search: the field or its results have the focus. */
  const [inside, setInside] = useState(false);
  const [open, setOpen] = useState(false);
  /** The tours are asked for once the visitor comes near the field: the first load stays as light. */
  const [wanted, setWanted] = useState(false);
  /** A press being answered: show the results here, or go to the catalog. */
  const [press, setPress] = useState<{ to: "results" | "catalog"; id: number } | null>(null);
  /** The results came from a press: they arrive one after another. */
  const [fresh, setFresh] = useState(false);

  const query = text.trim();
  const tours = useQuery({
    queryKey: catalogKey(lang),
    queryFn: () => fetchCatalogTours(lang),
    enabled: wanted,
  });
  const { found, pending, book } = useSmartSearch(text, tours.data, {
    enabled: wanted,
    settle: SETTLE_MS,
  });
  const failed = tours.isError && !tours.data;
  const asked = !!found && !found.understood.empty;
  const total = asked && found.exact ? found.tours.length : 0;

  /* ---- the compass ---- */
  const bearing = query
    ? asked
      ? (found.understood.bearing ?? bearingOf(found.tours[0], book))
      : null
    : (HINT_BEARINGS[hintAt] ?? null);
  const [deg, turn] = useReducer(turnNeedle, HINT_BEARINGS[0]);
  useEffect(() => turn({ to: bearing, spin: false }), [bearing]);

  const goToCatalog = () =>
    void navigate({ to: routeTo(lang, "/tours"), search: query ? { q: query } : {} });

  /** The field right under the header (scroll-margin-top in homeSearch.css). */
  const raise = () => {
    if (window.matchMedia(NARROW).matches)
      formRef.current?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
  };

  /* ---- a press: the compass turns, then the answer ---- */
  const [spun, setSpun] = useState(0);
  useEffect(() => {
    if (!press) return;
    const timer = setTimeout(() => setSpun(press.id), reduced ? 0 : SPIN_MS);
    return () => clearTimeout(timer);
  }, [press, reduced]);
  useEffect(() => {
    if (!press || spun !== press.id) return;
    const finish = (toCatalog: boolean) => {
      setPress(null);
      if (toCatalog) return goToCatalog();
      setFresh(true);
      setOpen(true);
      raise();
    };
    if (failed) return finish(true);
    if (found) return finish(press.to === "catalog" && found.tours.length > 0);
    const timer = setTimeout(() => finish(true), WAIT_MS);
    return () => clearTimeout(timer);
    // The press is answered once, by whatever comes first; the functions only read the present.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [press, spun, found, failed]);

  const ask = (to: "results" | "catalog") => {
    setWanted(true);
    turn({ to: null, spin: !reduced });
    setPress({ to, id: spun + 1 });
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (press) return;
    // Phones: the keyboard goes, the results get the screen.
    if (window.matchMedia(NARROW).matches) inputRef.current?.blur();
    if (query) return ask("catalog");
    suggest(s.hints[hintAt] ?? s.hints[0]!);
  };
  /** A hint becomes the query and its results open here. */
  const suggest = (hint: string) => {
    // The suggestion itself goes: a keyboard stays in the search. Phones: no keyboard over the results.
    if (!window.matchMedia(NARROW).matches) inputRef.current?.focus({ preventScroll: true });
    setText(hint);
    setOpen(false);
    ask("results");
  };

  /** Also takes back a press that has not been answered yet. */
  const close = () => {
    setPress(null);
    setOpen(false);
    setFresh(false);
  };
  const busy = !!press;
  useEffect(() => {
    if (!open && !inside && !busy) return;
    const onDown = (e: PointerEvent) => {
      if (formRef.current?.contains(e.target as Node)) return;
      close();
      setInside(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, inside, busy]);

  const go =
    total > 0 ? t.catalog.showTours.replace("{tours}", count(lang, total, UNITS.tour)) : null;

  return (
    <form
      ref={formRef}
      role="search"
      autoComplete="off"
      onSubmit={onSubmit}
      onPointerEnter={() => setWanted(true)}
      onFocus={() => {
        setWanted(true);
        setInside(true);
      }}
      onBlur={(e) => {
        // null: the window lost the focus or a tap on nothing (the listener above closes that one).
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) {
          setInside(false);
          close();
        } else if (!e.relatedTarget && !open) setInside(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || (!open && !press)) return;
        // Not the browser's own «clear the field».
        e.preventDefault();
        inputRef.current?.focus({ preventScroll: true });
        close();
      }}
      data-on={inside || open || undefined}
      className={cn("home-search relative w-full max-w-xl text-left text-foreground", className)}
    >
      <div className="relative flex h-14 items-center rounded-full bg-card shadow-[0_8px_24px_oklch(0_0_0/0.18)] lg:h-[60px]">
        <label className="relative flex h-full min-w-0 flex-1 cursor-text items-center pl-5 pr-2 lg:pl-6">
          <input
            ref={inputRef}
            type="search"
            // Not empty for CSS: the hint over the field goes as soon as there is a letter.
            placeholder=" "
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setPress(null);
              setFresh(false);
              setOpen(true);
            }}
            onFocus={() => {
              setOpen(true);
              raise();
            }}
            onClick={() => setOpen(true)}
            aria-label={s.label}
            enterKeyHint="search"
            // 16px: iOS zooms into smaller fields.
            className="h-full w-full min-w-0 text-ellipsis bg-transparent p-0 text-[16px] font-semibold caret-primary outline-none"
          />
          <TypedHint
            key={lang}
            hints={s.hints}
            hidden={!!text}
            playing={!still && !reduced && !inside && !text}
            onHint={setHintAt}
          />
        </label>
        {text ? (
          <button
            type="button"
            aria-label={s.clear}
            title={s.clear}
            onClick={() => {
              setText("");
              setPress(null);
              setFresh(false);
              inputRef.current?.focus();
            }}
            className="flex h-11 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <X aria-hidden className="h-[18px] w-[18px]" />
          </button>
        ) : null}
        <button
          type="submit"
          aria-label={go ?? s.findTours}
          title={go ?? s.findTours}
          className="press mr-1.5 flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-primary px-2 text-[15px] font-bold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary lg:h-12 lg:px-2.5"
        >
          <Compass deg={deg} busy={busy} />
          <ButtonLabel total={total} lang={lang} find={s.find} reduced={reduced} />
        </button>
        <svg aria-hidden className="home-search-ring">
          <rect data-testid="search-ring" width="100%" height="100%" rx="28" pathLength="100" />
        </svg>
      </div>

      <span role="status" className="sr-only">
        {open && asked
          ? found.tours.length === 0
            ? s.nothing
            : found.exact
              ? count(lang, total, UNITS.tour)
              : s.closest
          : ""}
      </span>

      {open && !(query && failed) ? (
        <section
          aria-label={s.results}
          className="home-search-panel absolute inset-x-0 top-[calc(100%+10px)] rounded-[20px] bg-card p-3.5 shadow-[0_18px_50px_oklch(0_0_0/0.24)]"
        >
          {pending ? (
            <div aria-hidden className="space-y-3 p-1.5">
              {Array.from({ length: ROWS }, (_, i) => (
                <Bone key={i} className="h-[52px] rounded-[12px]" />
              ))}
            </div>
          ) : (
            <Results
              found={asked ? found : null}
              fresh={fresh}
              query={query}
              lang={lang}
              t={t}
              onSuggest={suggest}
            />
          )}
        </section>
      ) : null}
    </form>
  );
}

/** Where the first place of a tour lies: the needle's answer to «параплан». */
function bearingOf(tour: CatalogTour | undefined, book: SearchBook | null): number | null {
  const name = tour?.location_names[0];
  return book?.places.find((p) => p.name === name)?.bearing ?? null;
}

/* ---------------- The hints ---------------- */

/**
 * The hints in the empty field, typed and erased letter by letter; whole and
 * still while not playing. The letters go straight to the element: nothing
 * else renders again with them. The first one is whole in the server's page.
 */
function TypedHint({
  hints,
  hidden,
  playing,
  onHint,
}: {
  hints: readonly string[];
  hidden: boolean;
  playing: boolean;
  /** The hint being typed has changed. */
  onHint: (index: number) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const at = useRef(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const show = (letters: number) => {
      el.textContent = (hints[at.current] ?? "").slice(0, letters);
    };
    if (!playing) return show(Infinity);
    let timer = 0;
    const later = (ms: number, step: () => void) => {
      timer = window.setTimeout(step, ms);
    };
    const type = (n: number) => {
      const hint = hints[at.current] ?? "";
      show(n);
      if (n >= hint.length) later(HOLD_MS, () => erase(hint.length));
      else later(hint[n] === " " ? TYPE_MS + 60 : TYPE_MS, () => type(n + 1));
    };
    const erase = (n: number) => {
      show(n);
      if (n > 0) return later(ERASE_MS, () => erase(n - 1));
      at.current = (at.current + 1) % hints.length;
      onHint(at.current);
      type(0);
    };
    type(Infinity);
    return () => window.clearTimeout(timer);
  }, [hints, playing, onHint]);
  return (
    <span
      aria-hidden
      className={cn(
        "home-search-hint pointer-events-none absolute inset-y-0 left-5 right-1 flex items-center overflow-hidden whitespace-pre text-[16px] text-muted-foreground lg:left-6",
        hidden && "hidden",
      )}
    >
      <span ref={ref} data-testid="search-hint" suppressHydrationWarning>
        {hints[0]}
      </span>
      {playing ? <span className="home-search-caret" /> : null}
    </span>
  );
}

/* ---------------- The button ---------------- */

function Compass({ deg, busy }: { deg: number; busy: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 28 28" className="h-7 w-7 shrink-0">
      <circle cx="14" cy="14" r="11.6" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <g
        data-testid="compass-needle"
        data-busy={busy || undefined}
        className="home-search-needle"
        style={{ transform: `rotate(${deg}deg)` }}
      >
        <path d="M14 4.6 17.4 14H10.6z" fill="#f2b632" />
        <path d="M14 23.4 10.6 14h6.8z" fill="currentColor" />
      </g>
    </svg>
  );
}

/** «Найти», then «12 туров» — on phones only the number, and nothing before it. */
function ButtonLabel({
  total,
  lang,
  find,
  reduced,
}: {
  total: number;
  lang: SiteLang;
  find: string;
  reduced: boolean;
}) {
  const n = useCounted(total, reduced);
  return (
    <span aria-hidden className="home-search-label" data-shown={total > 0 || undefined}>
      <span className="overflow-hidden whitespace-nowrap tabular-nums">
        <span className="inline-block px-1.5 lg:hidden">
          {total > 0 ? formatNumberIn(lang, n) : ""}
        </span>
        <span className="hidden px-2 lg:inline-block">
          {total > 0 ? count(lang, n, UNITS.tour) : find}
        </span>
      </span>
    </span>
  );
}

/** The number on its way to `to` (320 ms). */
function useCounted(to: number, reduced: boolean) {
  const [shown, setShown] = useState(to);
  const last = useRef(to);
  useEffect(() => {
    const from = last.current;
    last.current = to;
    if (reduced || from === to || to === 0) return setShown(to);
    const start = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const k = Math.min(1, Math.max(0, (now - start) / 320));
      setShown(Math.max(1, Math.round(from + (to - from) * k)));
      if (k < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [to, reduced]);
  return shown;
}

/* ---------------- Under the field ---------------- */

function Results({
  found,
  fresh,
  query,
  lang,
  t,
  onSuggest,
}: {
  /** null: nothing to look for yet. */
  found: Found<CatalogTour> | null;
  fresh: boolean;
  query: string;
  lang: SiteLang;
  t: Dict;
  onSuggest: (hint: string) => void;
}) {
  const s = t.home.search;
  const said = found?.understood;
  const total = found?.tours.length ?? 0;
  return (
    <>
      {said?.parts.length ? (
        <p className="flex flex-wrap items-center gap-1.5 px-1.5 pb-2 text-[14px] text-muted-foreground">
          {said.layoutFixed ? s.layoutFixed : s.looking}
          {said.parts.map((part, i) => (
            <span key={i} className="rounded-[9px] bg-accent px-2.5 py-0.5 font-bold text-primary">
              {partLabel(part, lang, t)}
            </span>
          ))}
        </p>
      ) : null}
      {found && total > 0 ? (
        <>
          {!found.exact ? <p className="px-1.5 pb-1.5 text-[15px] font-bold">{s.closest}</p> : null}
          <ul data-fresh={fresh || undefined}>
            {found.tours.slice(0, ROWS).map((tour, i) => (
              <li key={tour.id} style={{ animationDelay: `${i * 55}ms` }}>
                <Link
                  to={routeTo(lang, "/tours/$slug")}
                  params={{ slug: tour.slug }}
                  onClick={() =>
                    trackTourCardClick({ tourId: tour.id, source: "home_search", position: i + 1 })
                  }
                  className="flex items-center gap-3 rounded-[14px] p-1.5 hover:bg-background focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
                >
                  {tour.photos[0] ? (
                    <img
                      src={getImageUrl(tour.photos[0], { width: 160 })}
                      alt=""
                      decoding="async"
                      className="h-[52px] w-[52px] shrink-0 rounded-[12px] bg-accent object-cover"
                    />
                  ) : (
                    <span className="h-[52px] w-[52px] shrink-0 rounded-[12px] bg-accent" />
                  )}
                  <span className="min-w-0">
                    <strong className="block truncate text-[15px] font-bold leading-5">
                      {tour.title}
                    </strong>
                    <span className="block text-[14px] text-muted-foreground">
                      {[
                        tour.duration_hours ? formatDurationIn(lang, tour.duration_hours) : null,
                        tour.price_kgs > 0 ? money(tour.price_kgs, lang, t) : t.catalog.free,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                      {tour.price_kgs > 0 ? (
                        <>
                          {" "}
                          <ApproxPrice som={tour.price_kgs} />
                        </>
                      ) : null}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {total > ROWS ? (
            <Link
              to={routeTo(lang, "/tours")}
              search={{ q: query }}
              className="mt-2 flex h-[46px] items-center justify-center rounded-[14px] bg-accent text-[15px] font-bold text-primary hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {s.showAll.replace("{tours}", count(lang, total, UNITS.tour))}
            </Link>
          ) : null}
        </>
      ) : (
        <>
          <p className="px-1.5 pb-2 text-[15px] font-bold">{found ? s.nothing : s.suggestions}</p>
          <ul className="flex flex-wrap gap-2 px-1.5 pb-1">
            {s.hints.slice(0, SUGGESTIONS).map((hint) => (
              <li key={hint}>
                <button
                  type="button"
                  onClick={() => onSuggest(hint)}
                  className="press min-h-11 rounded-[12px] border border-border bg-card px-3.5 text-left text-[15px] font-semibold hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {hint}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

const money = (n: number, lang: SiteLang, t: Dict) =>
  t.catalog.from.replace("{price}", formatNumberIn(lang, n));

/** The sum as it was asked for, in its own money: «500 $», «100 $–200 $». */
const askedSum = (
  { min, max, money }: NonNullable<Extract<SearchPart, { kind: "price" }>["asked"]>,
  lang: SiteLang,
) =>
  [min, max]
    .filter((n) => n > 0 && n !== Infinity)
    .map((n) => formatMoney(lang, CURRENCY_OF[money], n))
    .join("–");

/** «Сон-Куль», «Конные туры», «на 3 дня», «до 5 000 сом», «до 43 800 сом (500 $)». */
function partLabel(part: SearchPart, lang: SiteLang, t: Dict): string {
  const p = t.home.search.parts;
  switch (part.kind) {
    case "place":
      return part.place.name;
    case "near":
      return p.near;
    case "type":
      return part.types.map((k) => k.name).join(", ");
    case "price": {
      const som =
        part.max === Infinity
          ? p.priceFrom.replace("{price}", money(part.min, lang, t))
          : part.min > 0
            ? `${formatNumberIn(lang, part.min)}–${money(part.max, lang, t)}`
            : p.priceTo.replace("{price}", money(part.max, lang, t));
      return part.asked ? `${som} (${askedSum(part.asked, lang)})` : som;
    }
    case "hours": {
      const says = part.says;
      switch (says.as) {
        case "days":
          return p.lasts.replace("{time}", count(lang, says.n, UNITS.day));
        case "daysRange":
          return p.lasts.replace("{time}", `${says.n}–${count(lang, says.to, UNITS.day)}`);
        case "upToDays":
          return p.upToDays.replace("{time}", count(lang, says.n, UNITS.dayOf));
        case "fromDays":
          return p.fromDays.replace("{time}", count(lang, says.n, UNITS.dayOf));
        case "fromHours":
          return p.fromHours.replace("{time}", count(lang, says.n, UNITS.hourOf));
        case "upToHours":
          return p.upToHours.replace("{time}", count(lang, says.n, UNITS.hourOf));
        case "weeks":
          return says.n === 1 ? p.week : p.lasts.replace("{time}", count(lang, says.n, UNITS.week));
        case "weekend":
          return p.weekend;
      }
    }
  }
}
