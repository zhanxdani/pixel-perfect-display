import { Link } from "@tanstack/react-router";
import { MapPin, Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { HomeSearch } from "@/components/home/HomeSearch";
import { HeroBackground } from "@/components/home/hero/HeroBackground";
import type { HeroBg } from "@/components/home/hero/heroMedia";
import { useHeroExit } from "@/components/home/hero/useHeroExit";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { localePath, useLang, useT } from "@/i18n";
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
 * Phones (below lg) get a compact hero: the title, the slogan and the search
 * at the bottom left. A computer: the title, the slogan and the search in the
 * middle, the place of the photo bottom left. One round button stops all that
 * moves here: the video and the search's hints (docs/search.md); each layout
 * has its own, display:none in the other, so keyboards and screen readers
 * meet it once.
 */
export function HomeHero({ hero = DEFAULT_HERO, data }: { hero?: HomeHeroData; data: HeroData }) {
  const lang = useLang();
  const t = useT();
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);

  const media = useMemo<HeroMedia>(() => data.media ?? defaultHeroMedia(lang), [data.media, lang]);

  /* ---- background and video ---- */
  const bg = useMemo<HeroBg>(() => ({ type: "media", media }), [media]);

  const [hasVideo, setHasVideo] = useState(false);
  const [paused, setPaused] = useState(false);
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
  const moving = !paused && onScreen && pageVisible;

  const togglePause = () => {
    if (hasVideo && !paused) trackHeroVideoPause();
    setPaused(!paused);
  };

  // Reduced motion: neither the hints nor a video move, nothing to stop.
  const canPause = !reduced;

  useHeroExit(sectionRef);

  const subtitle = hero.subtitle[lang] || t.home.subtitle;
  // Phones: the slogan breaks after its first sentence.
  const cut = subtitle.indexOf(". ");

  return (
    <section
      ref={sectionRef}
      className="hero-exit relative isolate flex min-h-[max(400px,min(460px,58svh))] flex-col has-[.home-search[data-on]]:z-10 lg:h-[70vh] lg:max-h-[700px] lg:min-h-[480px]"
    >
      {/* The picture is cut at the hero's edge here: the search's results go over it. */}
      <div className="absolute inset-0 -z-10 overflow-hidden">
        <HeroBackground
          bg={bg}
          videoWanted={moving}
          reduced={reduced}
          onVideoChange={setHasVideo}
        />
        <div className="hero-overlay absolute inset-0 -z-10" />
      </div>

      <div className="container-page flex flex-1 flex-col items-start justify-end pb-6 pt-20 text-left lg:items-center lg:justify-center lg:pb-0 lg:text-center">
        <div className="hero-exit-content flex flex-col lg:items-center">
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
        </div>

        {/* z-10: its results lie over the caption row below. */}
        <HomeSearch still={!moving} reduced={reduced} className="z-10 mt-5 lg:mt-8" />
      </div>

      {/* The caption row: the place on the left; on the right the pause. */}
      <div className="container-page relative hidden h-14 lg:block">
        <PlaceCaption media={media} />
        {canPause ? (
          <PauseButton
            paused={paused}
            hasVideo={hasVideo}
            onToggle={togglePause}
            className="absolute bottom-3 right-5 h-11 w-11"
          />
        ) : null}
      </div>
      {/* Phones: the pause, top right under the header. */}
      {canPause ? (
        <PauseButton
          paused={paused}
          hasVideo={hasVideo}
          onToggle={togglePause}
          className="absolute right-5 top-20 h-10 w-10 md:top-24 lg:hidden"
        />
      ) : null}
    </section>
  );
}

/** Stops and starts what moves in the hero: the search's hints, and the video when there is one. */
function PauseButton({
  paused,
  hasVideo,
  onToggle,
  className,
}: {
  paused: boolean;
  hasVideo: boolean;
  onToggle: () => void;
  /** Where it stands and its size. */
  className: string;
}) {
  const t = useT();
  const s = t.home.search;
  const label = hasVideo
    ? paused
      ? t.home.videoPlay
      : t.home.videoPause
    : paused
      ? s.playHints
      : s.pauseHints;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      title={label}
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
