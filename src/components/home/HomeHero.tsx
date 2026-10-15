import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, MapPin, Pause, Play, Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { HeroBackground } from "@/components/home/hero/HeroBackground";
import { preloadPhoto, type HeroBg } from "@/components/home/hero/heroMedia";
import { HeroCategoryRows } from "@/components/home/hero/HeroCategoryRows";
import { useRowsPaused } from "@/components/home/hero/rows";
import { useHeroExit } from "@/components/home/hero/useHeroExit";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { count, localePath, UNITS, useLang, useT } from "@/i18n";
import {
  trackHeroCategoryClick,
  trackHeroCategorySelect,
  trackHeroVideoPause,
} from "@/lib/analytics";
import { DEFAULT_HERO, type HomeHeroData } from "@/lib/hero";
import { defaultHeroMedia } from "@/lib/livingHome";
import type { HeroCategory, HeroData, HeroMedia } from "@/types/living";

/** A category's photo stays this long without any interaction, then the hero's own comes back. */
const CATEGORY_IDLE_MS = 15_000;

/**
 * The home hero (docs/living-home.md): the admin's photo or video behind the
 * title and the search, and two moving rows of categories. Tapping a category
 * shows its photo and a button to its tours; tapping it again, or the button,
 * opens the catalog. Everything follows the admin panel live.
 */
export function HomeHero({ hero = DEFAULT_HERO, data }: { hero?: HomeHeroData; data: HeroData }) {
  const navigate = useNavigate();
  const lang = useLang();
  const t = useT();
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");

  const media = useMemo<HeroMedia>(() => data.media ?? defaultHeroMedia(lang), [data.media, lang]);
  const categories = data.categories;

  /* ---- the chosen category ---- */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = categories.find((c) => c.id === selectedId) ?? null;
  // Hidden or without a photo now (a live change): back to the hero's own.
  useEffect(() => {
    if (selectedId && !selected?.photo_url) setSelectedId(null);
  }, [selectedId, selected?.photo_url]);

  const catalogHref = (c: HeroCategory) => `${localePath(lang, "/tours")}?${c.catalog_query}`;
  const goToCatalog = (c: HeroCategory) => {
    trackHeroCategoryClick(c.slug);
    void navigate({ href: catalogHref(c) });
  };

  const pick = (c: HeroCategory) => {
    if (!c.photo_url || c.id === selectedId) return goToCatalog(c);
    preloadPhoto(c.photo_url);
    setSelectedId(c.id);
    trackHeroCategorySelect({
      slug: c.slug,
      hasPhoto: !!c.photo_url,
      photoSource: c.photo_source,
    });
  };

  const preload = useCallback((c: HeroCategory) => {
    if (c.photo_url) preloadPhoto(c.photo_url);
  }, []);

  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;

  /** Back to the hero's own background; keyboard focus goes to the chip. */
  const unselect = useCallback((focusChip: boolean) => {
    const id = selectedRef.current;
    setSelectedId(null);
    if (id && focusChip) {
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLElement>(`[data-chip="${id}"]:not([tabindex="-1"])`)
          ?.focus({ preventScroll: true }),
      );
    }
  }, []);

  // Esc, or 15 s without touching the hero.
  useEffect(() => {
    if (!selectedId) return;
    const section = sectionRef.current;
    let timer = window.setTimeout(() => unselect(false), CATEGORY_IDLE_MS);
    const activity = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => unselect(false), CATEGORY_IDLE_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") unselect(true);
      else activity();
    };
    document.addEventListener("keydown", onKey);
    section?.addEventListener("pointerdown", activity);
    section?.addEventListener("pointermove", activity);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKey);
      section?.removeEventListener("pointerdown", activity);
      section?.removeEventListener("pointermove", activity);
    };
  }, [selectedId, unselect]);

  /* ---- background and video ---- */
  const bg = useMemo<HeroBg>(
    () =>
      selected?.photo_url
        ? {
            type: "photo",
            id: selected.id,
            url: selected.photo_url,
            alt: selected.photo_alt ?? selected.name,
            focalX: selected.photo_focal_x ?? 50,
            focalY: selected.photo_focal_y ?? 50,
          }
        : { type: "media", media },
    [selected, media],
  );

  const [hasVideo, setHasVideo] = useState(false);
  const [videoPaused, setVideoPaused] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [pageVisible, setPageVisible] = useState(true);
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const io = new IntersectionObserver(([e]) => setOnScreen(!!e?.isIntersecting));
    io.observe(section);
    const onVisibility = () => setPageVisible(document.visibilityState === "visible");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  const videoWanted = !videoPaused && !selected && onScreen && pageVisible;

  const toggleVideo = () => {
    if (!videoPaused) trackHeroVideoPause();
    setVideoPaused(!videoPaused);
  };

  /* ---- rows ---- */
  const [rowsPaused, setRowsPaused] = useRowsPaused();

  useHeroExit(sectionRef);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    void navigate({ to: lang === "en" ? "/en/tours" : "/tours", search: q ? { q } : {} });
  };

  return (
    <section
      ref={sectionRef}
      className="hero-exit relative isolate flex min-h-[max(560px,min(80svh,calc(100svh-var(--tabbar-offset))))] flex-col overflow-hidden lg:h-[88vh] lg:max-h-[860px] lg:min-h-[600px]"
    >
      <HeroBackground
        bg={bg}
        videoWanted={videoWanted}
        reduced={reduced}
        onVideoChange={setHasVideo}
      />
      <div className="hero-overlay absolute inset-0 -z-10" />

      <div className="hero-exit-content container-page flex flex-1 flex-col items-center justify-center pt-20 text-center">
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

        {/* The chosen category's button; its place is kept so nothing below jumps. */}
        <div className="mt-3 flex h-12 w-full max-w-xl items-center justify-center gap-2">
          {selected ? (
            <>
              <Link
                to={catalogHref(selected) as "/tours"}
                onClick={() => trackHeroCategoryClick(selected.slug)}
                className="animate-hero-caption-in inline-flex h-12 min-w-0 items-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
              >
                <span className="truncate">
                  {t.home.categoryCta.replace("{name}", selected.name)}
                </span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </Link>
              <button
                type="button"
                onClick={() => unselect(true)}
                aria-label={t.home.categoryClose}
                title={t.home.categoryClose}
                className="glass glass-dark animate-hero-caption-in relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card"
              >
                <X className="h-5 w-5" />
              </button>
            </>
          ) : null}
        </div>

        <div className="-mx-5 mt-3 w-[calc(100%+40px)] lg:mx-0 lg:w-full">
          <HeroCategoryRows
            categories={categories}
            selectedId={selectedId}
            moving={!rowsPaused && !selected}
            userPaused={rowsPaused}
            onTogglePause={() => setRowsPaused(!rowsPaused)}
            onPick={pick}
            onPreload={preload}
          />
        </div>
      </div>

      <div className="container-page relative h-14">
        <PlaceCaption media={media} selected={selected} catalogHref={catalogHref} />
        {hasVideo && !selected ? (
          <button
            type="button"
            onClick={toggleVideo}
            aria-label={videoPaused ? t.home.videoPlay : t.home.videoPause}
            title={videoPaused ? t.home.videoPlay : t.home.videoPause}
            className="glass glass-dark absolute bottom-3 right-5 flex h-11 w-11 items-center justify-center rounded-full text-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card"
          >
            {videoPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** Bottom left: the place in the photo, or «Горы · 24 тура» for a chosen category. */
function PlaceCaption({
  media,
  selected,
  catalogHref,
}: {
  media: HeroMedia;
  selected: HeroCategory | null;
  catalogHref: (c: HeroCategory) => string;
}) {
  const lang = useLang();
  const t = useT();
  const className =
    "animate-hero-caption-in absolute bottom-5 left-5 inline-flex max-w-[calc(100%-6rem)] items-center gap-1.5 text-[14px] text-card hover:underline";

  if (selected) {
    const label = t.home.categoryCaption
      .replace("{name}", selected.name)
      .replace("{count}", count(lang, selected.tours_count, UNITS.tour));
    return (
      <Link key={`c:${selected.id}`} to={catalogHref(selected) as "/tours"} className={className}>
        <MapPin className="h-4 w-4 shrink-0" />
        <span className="truncate">{label}</span>
      </Link>
    );
  }

  const label = media.place_label;
  if (!label) return null;
  const href = media.place_href;
  const content = (
    <>
      <MapPin className="h-4 w-4 shrink-0" />
      <span className="truncate">{label}</span>
    </>
  );
  if (href && /^https:\/\//i.test(href)) {
    return (
      <a
        key={`m:${media.id}`}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
      >
        {content}
      </a>
    );
  }
  if (!href) {
    return (
      <span key={`m:${media.id}`} className={className.replace(" hover:underline", "")}>
        {content}
      </span>
    );
  }
  return (
    <Link key={`m:${media.id}`} to={localePath(lang, href) as "/tours"} className={className}>
      {content}
    </Link>
  );
}
