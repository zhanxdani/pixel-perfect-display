import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, MapPin, Pause, Play, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { HeroBackground } from "@/components/home/hero/HeroBackground";
import { preloadPhoto, type HeroBg } from "@/components/home/hero/heroMedia";
import { HeroCategoryRows } from "@/components/home/hero/HeroCategoryRows";
import { categoryCatalogHref, useRowsPaused } from "@/components/home/hero/rows";
import { useHeroExit } from "@/components/home/hero/useHeroExit";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { count, localePath, routeTo, UNITS, useLang, useT } from "@/i18n";
import {
  trackHeroCategoryClick,
  trackHeroCategorySelect,
  trackHeroVideoPause,
} from "@/lib/analytics";
import { DEFAULT_HERO, type HomeHeroData } from "@/lib/hero";
import { defaultHeroMedia } from "@/lib/livingHome";
import { cn } from "@/lib/utils";
import type { HeroCategory, HeroData, HeroMedia } from "@/types/living";
import { keepWords } from "@/lib/typography";

/** A category's photo stays this long without any interaction, then the hero's own comes back. */
const CATEGORY_IDLE_MS = 15_000;

/**
 * The home hero (docs/living-home.md): the admin's photo or video behind the
 * title and the search, and two moving rows of categories. Tapping a category
 * shows its photo and a button to its tours; tapping it again, or the button,
 * opens the catalog. Everything follows the admin panel live.
 *
 * Phones (below lg) get a compact hero: the title, the slogan and a search
 * pill at the bottom left, nothing else; the categories are a strip of icons
 * under it (HeroCategoryStrip). Each layout's own controls are display:none
 * in the other, so keyboards and screen readers meet every control once.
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

  const catalogHref = (c: HeroCategory) => categoryCatalogHref(lang, c);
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
  // One pause for everything that moves by itself: the video and the category
  // rows (two look-alike buttons side by side were a puzzle). Kept for the session.
  const [paused, setPaused] = useRowsPaused();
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
  const videoWanted = !paused && !selected && onScreen && pageVisible;

  const togglePause = () => {
    if (!paused && hasVideo) trackHeroVideoPause();
    setPaused(!paused);
  };

  useHeroExit(sectionRef);

  const subtitle = hero.subtitle[lang] || t.home.subtitle;
  // Phones: the slogan breaks after its first sentence.
  const cut = subtitle.indexOf(". ");
  const searchTitleId = useId();

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    void navigate({ to: routeTo(lang, "/tours"), search: q ? { q } : {} });
  };

  return (
    <section
      ref={sectionRef}
      className="hero-exit relative isolate flex min-h-[max(400px,min(460px,58svh))] flex-col overflow-hidden lg:h-[88vh] lg:max-h-[860px] lg:min-h-[600px]"
    >
      <HeroBackground
        bg={bg}
        videoWanted={videoWanted}
        reduced={reduced}
        onVideoChange={setHasVideo}
      />
      <div className="hero-overlay absolute inset-0 -z-10" />

      <div className="hero-exit-content container-page flex flex-1 flex-col items-start justify-end pb-6 pt-20 text-left lg:items-center lg:justify-center lg:pb-0 lg:text-center">
        <h1 className="h1-display max-w-3xl text-card">
          {keepWords(hero.title[lang] || t.home.title)}
        </h1>
        <p className="mt-3 max-w-xl text-[15px] text-card/90 lg:mt-4 lg:text-[17px] lg:text-card">
          {cut < 0 ? (
            subtitle
          ) : (
            <>
              {subtitle.slice(0, cut + 1)}
              <br className="lg:hidden" /> {subtitle.slice(cut + 2)}
            </>
          )}
        </p>

        {/* Phones: one pill, «Куда поедем?» over the hint, and a round button. */}
        <form
          onSubmit={onSearch}
          role="search"
          className="mt-5 flex h-14 w-full max-w-xl items-center rounded-full bg-card pr-[7px] shadow-[0_8px_24px_oklch(0_0_0/0.18)] has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-card lg:hidden"
        >
          <label className="flex h-full min-w-0 flex-1 cursor-text items-center gap-3 pl-5 pr-3">
            <Search aria-hidden className="h-5 w-5 shrink-0 text-foreground" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span
                id={searchTitleId}
                className="text-[15px] font-semibold leading-5 text-foreground"
              >
                {t.home.searchTitle}
              </span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.home.searchHint}
                aria-labelledby={searchTitleId}
                enterKeyHint="search"
                // 16px: iOS zooms into smaller fields.
                className="h-5 w-full min-w-0 text-ellipsis bg-transparent p-0 text-[16px] leading-5 text-foreground placeholder:text-[13px] placeholder:text-muted-foreground focus-visible:outline-none"
              />
            </span>
          </label>
          <button
            type="submit"
            aria-label={t.home.cta}
            title={t.home.cta}
            className="press flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
        </form>

        <form
          onSubmit={onSearch}
          role="search"
          className="mt-8 hidden w-full max-w-xl gap-2 lg:flex"
        >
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
        <div className="mt-3 hidden h-12 w-full max-w-xl items-center justify-center gap-2 lg:flex">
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

        {/* Edge to edge: the chips come in from behind the screen's edges. */}
        <div className="mt-3 hidden w-screen max-w-none lg:block">
          <HeroCategoryRows
            categories={categories}
            selectedId={selectedId}
            moving={!paused && !selected}
            onPick={pick}
            onPreload={preload}
          />
        </div>
      </div>

      {/* The caption row: the place on the left; on the right the one pause button
          for the video and the rows. Under the rows, never over a chip. */}
      <div className="container-page relative hidden h-14 lg:block">
        <PlaceCaption media={media} selected={selected} catalogHref={catalogHref} />
        {categories.length > 0 || hasVideo ? (
          <button
            type="button"
            onClick={togglePause}
            aria-label={
              hasVideo
                ? paused
                  ? t.home.motionPlay
                  : t.home.motionPause
                : paused
                  ? t.home.rowsPlayLabel
                  : t.home.rowsPauseLabel
            }
            title={paused ? t.home.rowsPlay : t.home.rowsPause}
            className="press absolute bottom-3 right-5 flex h-11 w-11 items-center justify-center rounded-full border border-card/25 bg-foreground/90 text-card shadow-[0_4px_16px_oklch(0_0_0/0.3)] hover:bg-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card"
          >
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          </button>
        ) : null}
      </div>
      {/* Phones have no rows: the video's own pause, top right under the header. */}
      {hasVideo && !selected ? (
        <VideoButton
          paused={paused}
          onToggle={togglePause}
          className="absolute right-5 top-20 h-10 w-10 md:top-24 lg:hidden"
        />
      ) : null}
    </section>
  );
}

function VideoButton({
  paused,
  onToggle,
  className,
}: {
  paused: boolean;
  onToggle: () => void;
  /** Where it stands and its size. */
  className: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={paused ? t.home.videoPlay : t.home.videoPause}
      title={paused ? t.home.videoPlay : t.home.videoPause}
      className={cn(
        "glass glass-dark press flex items-center justify-center rounded-full text-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-card",
        className,
      )}
    >
      {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
    </button>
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
