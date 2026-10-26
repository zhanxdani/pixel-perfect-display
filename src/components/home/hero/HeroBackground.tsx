import { useCallback, useEffect, useRef, useState } from "react";
import {
  HERO_WIDTHS,
  heroBgKey,
  mediaImage,
  PHONE_QUERY,
  type HeroBg,
} from "@/components/home/hero/heroMedia";
import { usePageIdle } from "@/hooks/use-page-idle";
import { getImageUrl, getSrcSet } from "@/lib/images";
import { cn } from "@/lib/utils";
import type { HeroMedia } from "@/types/living";

/*
 * The hero's background (docs/living-home.md): the admin's photo or video, or
 * — while a visitor has a category chosen — that category's photo. A new
 * background fades in over the old one (600 ms) once its picture has loaded;
 * nothing changes by itself.
 */

type Layer = { id: number; bg: HeroBg; ready: boolean };

export function HeroBackground({
  bg,
  videoWanted,
  reduced,
  onVideoChange,
}: {
  bg: HeroBg;
  /** Play the video: not paused by the visitor, the hero on screen, the tab visible. */
  videoWanted: boolean;
  reduced: boolean;
  /** Whether a video is there (the pause button shows only then). */
  onVideoChange: (hasVideo: boolean) => void;
}) {
  const key = heroBgKey(bg);
  const nextId = useRef(1);
  // The first layer is on screen from the server's HTML: it never fades in.
  const [layers, setLayers] = useState<Layer[]>(() => [{ id: 0, bg, ready: true }]);

  useEffect(() => {
    setLayers((ls) => {
      const top = ls[ls.length - 1]!;
      if (heroBgKey(top.bg) === key)
        return top.bg === bg ? ls : [...ls.slice(0, -1), { ...top, bg }];
      // Under the new layer: the last one that was showing.
      const below = ls.filter((l) => l.ready).slice(-1);
      return [...below, { id: nextId.current++, bg, ready: false }];
    });
  }, [key, bg]);

  const dropBelow = useCallback(
    (id: number) => setLayers((ls) => (ls.length > 1 ? ls.filter((l) => l.id >= id) : ls)),
    [],
  );

  const markReady = useCallback(
    (id: number) => {
      setLayers((ls) => ls.map((l) => (l.id === id && !l.ready ? { ...l, ready: true } : l)));
      if (reduced) dropBelow(id);
    },
    [reduced, dropBelow],
  );

  return (
    <div className="hero-exit-media absolute inset-0 -z-20 overflow-hidden bg-foreground">
      {layers.map((l, i) => {
        const top = i === layers.length - 1;
        return (
          <div
            key={l.id}
            aria-hidden={!top || undefined}
            className={cn(
              "absolute inset-0",
              !l.ready && "opacity-0",
              l.ready && l.id !== 0 && !reduced && "animate-hero-fade-in",
            )}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget && top) dropBelow(l.id);
            }}
          >
            <BgLayer
              bg={l.bg}
              priority={l.id === 0}
              videoWanted={top && videoWanted}
              reduced={reduced}
              onReady={() => markReady(l.id)}
              onVideoChange={top ? onVideoChange : undefined}
            />
          </div>
        );
      })}
    </div>
  );
}

function BgLayer({
  bg,
  priority,
  videoWanted,
  reduced,
  onReady,
  onVideoChange,
}: {
  bg: HeroBg;
  priority: boolean;
  videoWanted: boolean;
  reduced: boolean;
  onReady: () => void;
  onVideoChange: ((hasVideo: boolean) => void) | undefined;
}) {
  if (bg.type === "photo") {
    return (
      <Picture
        main={bg.url}
        mobile={null}
        alt={bg.alt}
        focalX={bg.focalX}
        focalY={bg.focalY}
        priority={false}
        onReady={onReady}
      />
    );
  }
  return (
    <MediaLayer
      media={bg.media}
      priority={priority}
      videoWanted={videoWanted}
      reduced={reduced}
      onReady={onReady}
      onVideoChange={onVideoChange}
    />
  );
}

/**
 * The admin's photo, or the video over its poster. The video waits until the
 * poster (the LCP picture) is on screen, and reuses the very file the browser
 * chose for it as its own poster: nothing is loaded twice, and the video
 * never competes with the poster for the first paint.
 */
function MediaLayer({
  media: m,
  priority,
  videoWanted,
  reduced,
  onReady,
  onVideoChange,
}: {
  media: HeroMedia;
  priority: boolean;
  videoWanted: boolean;
  reduced: boolean;
  onReady: () => void;
  onVideoChange: ((hasVideo: boolean) => void) | undefined;
}) {
  const [shown, setShown] = useState<string | null>(null);
  const isVideo = m.kind === "video" && !!m.video_mp4_url;
  return (
    <>
      <Picture
        main={mediaImage(m)}
        mobile={m.mobile_image_url}
        alt={m.alt ?? ""}
        focalX={m.focal_x}
        focalY={m.focal_y}
        priority={priority}
        onReady={(src) => {
          setShown(src ?? "");
          onReady();
        }}
      />
      {isVideo && shown !== null ? (
        <HeroVideo
          media={m}
          poster={shown || undefined}
          wanted={videoWanted}
          reduced={reduced}
          onVideoChange={onVideoChange}
        />
      ) : (
        <NoVideo onVideoChange={onVideoChange} />
      )}
    </>
  );
}

function NoVideo({ onVideoChange }: { onVideoChange: ((v: boolean) => void) | undefined }) {
  useEffect(() => onVideoChange?.(false), [onVideoChange]);
  return null;
}

/** A photo at the screen's width; on phones the phone photo when there is one. */
function Picture({
  main,
  mobile,
  alt,
  focalX,
  focalY,
  priority,
  onReady,
}: {
  main: string | null;
  mobile: string | null;
  alt: string;
  focalX: number;
  focalY: number;
  priority: boolean;
  /** The picture is in (or failed); `src` is the file the browser chose. */
  onReady: (src?: string) => void;
}) {
  const ready = useRef(onReady);
  ready.current = onReady;
  // Cached pictures may have loaded before React attached onLoad.
  const imgRef = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth) ready.current(img.currentSrc);
  }, []);
  useEffect(() => {
    if (!main) ready.current();
  }, [main]);
  if (!main) return null;
  return (
    <picture>
      {mobile ? (
        <source
          media={PHONE_QUERY}
          srcSet={getSrcSet(mobile, HERO_WIDTHS) ?? mobile}
          sizes="100vw"
        />
      ) : null}
      <img
        ref={imgRef}
        src={getImageUrl(main, { width: 1600 })}
        srcSet={getSrcSet(main, HERO_WIDTHS)}
        sizes="100vw"
        alt={alt}
        loading="eager"
        decoding="async"
        fetchPriority={priority ? "high" : "auto"}
        onLoad={(e) => ready.current(e.currentTarget.currentSrc)}
        onError={() => ready.current()}
        className="absolute inset-0 h-full w-full object-cover"
        style={{ objectPosition: `${focalX}% ${focalY}%` }}
      />
    </picture>
  );
}

type NetworkInformation = EventTarget & { saveData?: boolean; effectiveType?: string };
const SLOW_NETWORKS = ["slow-2g", "2g", "3g"];

/**
 * Whether this browser should get the video at all: not with reduced motion,
 * Save-Data or a 3G-or-slower connection, nor on a phone that has its own
 * photo but no video of its own. `phone`: play the phone video.
 */
function useVideoAllowed(reduced: boolean, hasPhonePhoto: boolean, hasPhoneVideo: boolean) {
  const [allowed, setAllowed] = useState(false);
  const [phone, setPhone] = useState(false);
  // Not before the page has loaded and is idle: the poster carries the first paint.
  const idle = usePageIdle();
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: NetworkInformation }).connection;
    const phone = window.matchMedia(PHONE_QUERY);
    const update = () => {
      const slow =
        !!connection?.saveData || SLOW_NETWORKS.includes(connection?.effectiveType ?? "");
      setAllowed(!reduced && !slow && !(hasPhonePhoto && !hasPhoneVideo && phone.matches));
      setPhone(hasPhoneVideo && phone.matches);
    };
    update();
    phone.addEventListener("change", update);
    connection?.addEventListener("change", update);
    return () => {
      phone.removeEventListener("change", update);
      connection?.removeEventListener("change", update);
    };
  }, [reduced, hasPhonePhoto, hasPhoneVideo]);
  return { allowed: allowed && idle, phone };
}

/**
 * The background video over its poster. Muted, looped, inline; it fades in
 * once it plays, so a black first frame never shows. Not rendered at all (no
 * request) where useVideoAllowed says no: the poster stays. Phones play the
 * vertical video when there is one.
 */
function HeroVideo({
  media,
  poster,
  wanted,
  reduced,
  onVideoChange,
}: {
  media: HeroMedia;
  /** The poster picture as the browser loaded it. */
  poster: string | undefined;
  wanted: boolean;
  reduced: boolean;
  onVideoChange: ((hasVideo: boolean) => void) | undefined;
}) {
  const { allowed, phone } = useVideoAllowed(
    reduced,
    !!media.mobile_image_url,
    !!media.mobile_video_mp4_url,
  );
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    onVideoChange?.(allowed);
  }, [allowed, onVideoChange]);
  useEffect(() => () => onVideoChange?.(false), [onVideoChange]);
  // The other file starts hidden again, until it plays.
  useEffect(() => setPlaying(false), [phone]);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (wanted) {
      video.muted = true;
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [wanted, allowed, phone]);

  if (!allowed) return null;
  return (
    <video
      // A new element when the screen crosses the phone size: other files.
      key={phone ? "phone" : "main"}
      ref={ref}
      muted
      autoPlay
      loop
      playsInline
      preload="metadata"
      poster={poster}
      aria-hidden
      tabIndex={-1}
      onPlaying={() => setPlaying(true)}
      // 1px shorter than the poster: equal in size, the video's first frame
      // would replace the poster as the LCP element seconds later.
      className={cn(
        "absolute inset-x-0 top-0 h-[calc(100%-1px)] w-full object-cover transition-opacity duration-300",
        playing ? "opacity-100" : "opacity-0",
      )}
      // The focal point is the main video's; the phone video is framed for phones.
      style={{ objectPosition: phone ? "50% 50%" : `${media.focal_x}% ${media.focal_y}%` }}
    >
      {phone ? (
        <source src={media.mobile_video_mp4_url ?? undefined} type="video/mp4" />
      ) : (
        <>
          {media.video_webm_url ? <source src={media.video_webm_url} type="video/webm" /> : null}
          <source src={media.video_mp4_url ?? undefined} type="video/mp4" />
        </>
      )}
    </video>
  );
}
