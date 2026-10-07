import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, MapPin, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HeroMood } from "@/config/heroMoods";
import { localePath, useLang, useT } from "@/i18n";
import { trackHeroMoodClick, trackHeroMoodSelect } from "@/lib/analytics";
import { DEFAULT_HERO, type HomeHeroData } from "@/lib/hero";
import { getImageUrl, getSrcSet } from "@/lib/images";

const WIDTHS = [800, 1600, 2400] as const;

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(m.matches);
    const on = () => setReduced(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return reduced;
}

/** Preloads the first photo of the hero (the one from the route's loader, or the built-in one). */
export function heroPreloadLink(
  hero: HomeHeroData | undefined,
): React.LinkHTMLAttributes<HTMLLinkElement> {
  const m = (hero ?? DEFAULT_HERO).moods[0]!;
  const srcSet = getSrcSet(m.imageUrl, WIDTHS);
  return {
    rel: "preload",
    as: "image",
    href: getImageUrl(m.imageUrl, { width: 1600 }),
    ...(srcSet ? { imageSrcSet: srcSet } : {}),
    imageSizes: "100vw",
    fetchPriority: "high",
  };
}

/**
 * The home hero: photos that change by themselves, the search, and a mood
 * button per photo. Its content comes from the admin panel (/admin/hero,
 * docs/home-hero.md), or the built-in moods while nothing is saved there.
 */
export function HomeHero({ hero = DEFAULT_HERO }: { hero?: HomeHeroData }) {
  const moods = hero.moods;
  const navigate = useNavigate();
  const lang = useLang();
  const t = useT();
  // A mood's texts in the page's language.
  const text = (m: HeroMood) => (lang === "en" ? m.en : m);
  const reduced = useReducedMotion();
  const [current, setActive] = useState(0);
  // The hero may get fewer slides after a refetch.
  const active = current % moods.length;
  const [loaded, setLoaded] = useState(false); // other photos mounted
  const [stopped, setStopped] = useState(false);
  const [paused, setPaused] = useState(false);
  const [cycle, setCycle] = useState(0); // restarts the progress bar
  const [showCta, setShowCta] = useState(false);
  const [query, setQuery] = useState("");
  const hoverTimer = useRef<number | undefined>(undefined);
  const sectionRef = useRef<HTMLElement>(null);

  // Load the other photos once the page is idle: after `load` (the first
  // photo is in), then an idle moment, so they never compete with it.
  useEffect(() => {
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    let idle: number | undefined;
    let timer: number | undefined;
    const whenIdle = () => {
      if (w.requestIdleCallback) idle = w.requestIdleCallback(() => setLoaded(true));
      else timer = window.setTimeout(() => setLoaded(true), 1500);
    };
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
    return () => {
      window.removeEventListener("load", whenIdle);
      if (idle !== undefined) w.cancelIdleCallback?.(idle);
      window.clearTimeout(timer);
    };
  }, []);

  // A hover that is still waiting must not fire after unmount.
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);

  // Pause when the tab is hidden or the hero is off screen.
  useEffect(() => {
    let hidden = document.hidden;
    let offscreen = false;
    const update = () => setPaused(hidden || offscreen);
    const onVis = () => {
      hidden = document.hidden;
      update();
    };
    document.addEventListener("visibilitychange", onVis);
    const io = new IntersectionObserver(([e]) => {
      offscreen = !e?.isIntersecting;
      update();
    });
    if (sectionRef.current) io.observe(sectionRef.current);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      io.disconnect();
    };
  }, []);

  const autoplay = !reduced && !stopped && !paused && moods.length > 1;
  useEffect(() => {
    if (!autoplay) return;
    const id = window.setTimeout(() => {
      setActive((a) => (a + 1) % moods.length);
      setCycle((c) => c + 1);
    }, hero.autoplayMs);
    return () => window.clearTimeout(id);
  }, [autoplay, active, cycle, moods.length, hero.autoplayMs]);

  const select = useCallback(
    (i: number, method: "hover" | "tap" | "focus") => {
      setStopped(true);
      setLoaded(true);
      setActive(i);
      trackHeroMoodSelect(moods[i]!.key, method);
    },
    [moods],
  );

  const go = (m: HeroMood) => {
    trackHeroMoodClick(m.key);
    const tours = localePath(lang, "/tours");
    void navigate({ href: m.catalogQuery ? `${tours}?${m.catalogQuery}` : tours });
  };

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    void navigate({ to: lang === "en" ? "/en/tours" : "/tours", search: q ? { q } : {} });
  };

  const fade = reduced ? "" : "transition-opacity duration-[900ms] ease-in-out";
  const mood = moods[active]!;

  return (
    <section
      ref={sectionRef}
      className="relative isolate flex h-[80svh] min-h-[560px] flex-col overflow-hidden lg:h-[88vh] lg:max-h-[860px] lg:min-h-[600px]"
    >
      {moods.map((m, i) =>
        i === 0 || loaded ? (
          <img
            key={m.key}
            src={getImageUrl(m.imageUrl, { width: 1600 })}
            srcSet={getSrcSet(m.imageUrl, WIDTHS)}
            sizes="100vw"
            alt={i === active ? text(m).imageAlt : ""}
            aria-hidden={i !== active}
            loading="eager"
            decoding="async"
            {...(i === 0 ? { fetchPriority: "high" as const } : {})}
            className={`absolute inset-0 -z-20 h-full w-full object-cover ${fade} ${
              i === active ? "opacity-100" : "opacity-0"
            } ${!reduced && i === active ? "animate-hero-zoom" : ""}`}
          />
        ) : null,
      )}
      <div className="hero-overlay absolute inset-0 -z-10" />

      <div className="container-page flex flex-1 flex-col items-center justify-center pt-20 text-center">
        <h1 className="h1-display max-w-3xl text-card">{hero.title[lang] || t.home.title}</h1>
        <p className="mt-4 max-w-xl text-[17px] text-card">
          {hero.subtitle[lang] || t.home.subtitle}
        </p>

        <form onSubmit={onSearch} role="search" className="mt-8 flex w-full max-w-xl gap-2">
          <label className="relative flex-1">
            <span className="sr-only">{t.catalog.search}</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setStopped(true)}
              placeholder={t.catalog.search}
              className="h-12 w-full rounded-[12px] bg-card pl-11 pr-4 text-[15px] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            />
          </label>
          <button
            type="submit"
            className="h-12 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            {t.home.cta}
          </button>
        </form>

        <div
          role="group"
          aria-label={t.home.moodsLabel}
          className={`mt-6 hidden w-full gap-3 lg:grid ${moods.length > 4 ? "max-w-5xl" : "max-w-4xl"}`}
          style={{ gridTemplateColumns: `repeat(${moods.length}, minmax(0, 1fr))` }}
          onMouseLeave={() => window.clearTimeout(hoverTimer.current)}
        >
          {moods.map((m, i) => {
            const on = i === active;
            return (
              <button
                key={m.key}
                type="button"
                aria-pressed={on}
                onMouseEnter={() => {
                  window.clearTimeout(hoverTimer.current);
                  hoverTimer.current = window.setTimeout(() => select(i, "hover"), 150);
                }}
                onFocus={() => select(i, "focus")}
                onClick={() => go(m)}
                className={`relative flex items-center gap-3 overflow-hidden rounded-[16px] border p-3 text-left transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card ${
                  on
                    ? "border-card bg-card text-foreground"
                    : "border-card/25 bg-card/12 text-card backdrop-blur-md hover:bg-card/20"
                }`}
              >
                <img
                  // Like the mood photos: only once the page is idle, so they never
                  // compete with the first photo. Lazy: the hidden row never loads.
                  src={loaded ? getImageUrl(m.imageUrl, { width: 80 }) : undefined}
                  alt=""
                  loading="lazy"
                  fetchPriority="low"
                  className="h-10 w-10 shrink-0 rounded-full bg-card/30 object-cover"
                />
                <span className="min-w-0">
                  <span className="block truncate text-[16px] font-semibold leading-tight">
                    {text(m).label}
                  </span>
                  <span
                    className={`block truncate text-[13px] ${on ? "text-muted-foreground" : "text-card/75"}`}
                  >
                    {text(m).subtitle}
                  </span>
                </span>
                {on && autoplay ? (
                  <span
                    key={`${active}-${cycle}`}
                    className="animate-hero-progress absolute bottom-0 left-0 h-[2px] w-full origin-left bg-primary"
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="mt-6 w-full lg:hidden">
          <div
            role="group"
            aria-label={t.home.moodsLabel}
            // Scrolling through the chips is an interaction too: autoplay stops.
            onScroll={() => setStopped(true)}
            className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] sm:justify-center"
          >
            {moods.map((m, i) => {
              const on = i === active;
              return (
                <button
                  key={m.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    if (on && showCta) go(m);
                    else {
                      select(i, "tap");
                      setShowCta(true);
                    }
                  }}
                  className={`flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-4 text-[14px] font-semibold transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card ${
                    on
                      ? "border-card bg-card text-foreground"
                      : "border-card/25 bg-card/12 text-card backdrop-blur-md"
                  }`}
                >
                  <img
                    src={loaded ? getImageUrl(m.imageUrl, { width: 64 }) : undefined}
                    alt=""
                    loading="lazy"
                    fetchPriority="low"
                    className="h-8 w-8 rounded-full bg-card/30 object-cover"
                  />
                  {text(m).label}
                </button>
              );
            })}
          </div>
          {showCta ? (
            <button
              type="button"
              onClick={() => go(mood)}
              className="mt-4 inline-flex h-11 items-center gap-2 rounded-[12px] bg-card px-5 text-[15px] font-semibold text-foreground"
            >
              {t.home.cta}: {text(mood).label}
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="container-page relative h-14">
        {moods.map((m, i) =>
          text(m).placeLabel ? (
            <Link
              key={m.key}
              to={
                (lang === "en"
                  ? `/en/tours?q=${encodeURIComponent(m.en.placeQuery)}`
                  : m.placeHref) as "/tours"
              }
              tabIndex={i === active ? 0 : -1}
              aria-hidden={i !== active}
              className={`absolute bottom-5 left-5 inline-flex items-center gap-1.5 text-[14px] text-card hover:underline ${fade} ${
                i === active ? "opacity-100" : "pointer-events-none opacity-0"
              }`}
            >
              <MapPin className="h-4 w-4" />
              {text(m).placeLabel}
            </Link>
          ) : null,
        )}
      </div>
    </section>
  );
}
