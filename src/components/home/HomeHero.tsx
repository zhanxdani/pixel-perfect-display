import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, MapPin, Pause, Play, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { HeroBackground } from "@/components/home/hero/HeroBackground";
import type { HeroBg } from "@/components/home/hero/heroMedia";
import { useHeroExit } from "@/components/home/hero/useHeroExit";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { localePath, routeTo, useLang, useT } from "@/i18n";
import { trackHeroVideoPause } from "@/lib/analytics";
import { DEFAULT_HERO, type HomeHeroData } from "@/lib/hero";
import { defaultHeroMedia } from "@/lib/livingHome";
import { cn } from "@/lib/utils";
import type { HeroData, HeroMedia } from "@/types/living";
import { keepWords } from "@/lib/typography";

/**
 * The home hero (docs/living-home.md): the admin's photo or video behind the
 * title and the search; it follows the admin panel live. The categories are
 * «stories» right under it on every screen (HeroCategoryStrip).
 *
 * Phones (below lg) get a compact hero: the title, the slogan and a search
 * pill at the bottom left. A computer: the title, the slogan and the search
 * in the middle, the place of the photo bottom left. Each layout's own
 * controls are display:none in the other, so keyboards and screen readers
 * meet every control once.
 */
export function HomeHero({ hero = DEFAULT_HERO, data }: { hero?: HomeHeroData; data: HeroData }) {
  const navigate = useNavigate();
  const lang = useLang();
  const t = useT();
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");

  const media = useMemo<HeroMedia>(() => data.media ?? defaultHeroMedia(lang), [data.media, lang]);

  /* ---- background and video ---- */
  const bg = useMemo<HeroBg>(() => ({ type: "media", media }), [media]);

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
  const videoWanted = !videoPaused && onScreen && pageVisible;

  const toggleVideo = () => {
    if (!videoPaused) trackHeroVideoPause();
    setVideoPaused(!videoPaused);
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
      className="hero-exit relative isolate flex min-h-[max(400px,min(460px,58svh))] flex-col overflow-hidden lg:h-[70vh] lg:max-h-[700px] lg:min-h-[480px]"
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
      </div>

      {/* The caption row: the place on the left; on the right the video's pause. */}
      <div className="container-page relative hidden h-14 lg:block">
        <PlaceCaption media={media} />
        {hasVideo ? (
          <VideoButton
            paused={videoPaused}
            onToggle={toggleVideo}
            className="absolute bottom-3 right-5 h-11 w-11"
          />
        ) : null}
      </div>
      {/* Phones: the video's pause, top right under the header. */}
      {hasVideo ? (
        <VideoButton
          paused={videoPaused}
          onToggle={toggleVideo}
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

/** Bottom left: the place in the photo, a link when the admin gave one. */
function PlaceCaption({ media }: { media: HeroMedia }) {
  const lang = useLang();
  const className =
    "animate-hero-caption-in absolute bottom-5 left-5 inline-flex max-w-[calc(100%-6rem)] items-center gap-1.5 text-[14px] text-card hover:underline";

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
