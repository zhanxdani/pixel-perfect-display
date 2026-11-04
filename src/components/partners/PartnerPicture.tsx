import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * A partner's picture in a 2:1 frame (docs/partners.md, «Лента под Hero»).
 * A banner fills the frame: a raster picture at least 900 px wide with a
 * width-to-height ratio between 1.5 and 3 (uploads are resized to 1600 px).
 * Anything else is a logo — an SVG, a small file, a square mark, a wide
 * wordmark — and sits in the middle with room around it. The picture is
 * measured once it has loaded; one that loaded before hydration (the server
 * rendered the page, or the browser had it cached) is measured right away.
 *
 * While it loads, its place shimmers (image-placeholder, styles.css) instead
 * of standing empty; the picture fades in only once it is measured, so a
 * banner never shows first as a small logo in the middle (a page rendered on
 * the server, its scripts still loading) and then jumps to fill the frame.
 * Without scripts a <noscript> copy shows it as a logo. One that does not load
 * leaves the partner's name. The frame needs `relative` and `overflow-hidden`.
 */
const BANNER_MIN_WIDTH = 900;
const BANNER_RATIO_MIN = 1.5;
const BANNER_RATIO_MAX = 3;

function isBanner(src: string, width: number, height: number) {
  if (/\.svg(\?|#|$)/i.test(src) || !width || !height) return false;
  const ratio = width / height;
  return width >= BANNER_MIN_WIDTH && ratio >= BANNER_RATIO_MIN && ratio <= BANNER_RATIO_MAX;
}

/** «loading»: hidden over the shimmer until loaded and measured; «shown»; «failed». */
type State = "loading" | "shown" | "failed";

export function PartnerPicture({
  src,
  alt,
  name,
  lazy = true,
  lowPriority = false,
  draggable = true,
  logoClassName = "p-5 md:p-6",
  onSettled,
}: {
  src: string;
  alt: string;
  /** Shown in the frame when the picture does not load (alt is empty on the row's repeats). */
  name?: string;
  lazy?: boolean;
  /** Loads after the page's other pictures (the home's first screen comes first). */
  lowPriority?: boolean;
  draggable?: boolean;
  /** Room around a logo. */
  logoClassName?: string;
  /** The picture has loaded or failed (PartnersRow waits for its pictures before moving). */
  onSettled?: (src: string) => void;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [fit, setFit] = useState<"cover" | "contain" | null>(null);
  const [state, setState] = useState<State>("loading");
  const loaded = (img: HTMLImageElement) => {
    setFit(isBanner(src, img.naturalWidth, img.naturalHeight) ? "cover" : "contain");
    setState("shown");
    onSettled?.(src);
  };
  const failed = () => {
    setState("failed");
    onSettled?.(src);
  };

  // Loaded (or broken) before the component mounted: onLoad / onError will not fire.
  useEffect(() => {
    const img = ref.current;
    if (!img?.complete) return;
    if (img.naturalWidth) loaded(img);
    else failed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  return (
    <>
      {state === "loading" ? (
        <span aria-hidden className="image-placeholder absolute inset-0 overflow-hidden" />
      ) : null}
      {state === "failed" && name ? (
        <span
          aria-hidden={!alt}
          className="relative px-4 text-center text-[16px] font-bold leading-snug text-foreground"
        >
          {name}
        </span>
      ) : null}
      <img
        ref={ref}
        src={src}
        alt={alt}
        loading={lazy ? "lazy" : "eager"}
        {...(lowPriority ? { fetchPriority: "low" as const } : {})}
        decoding="async"
        draggable={draggable}
        onLoad={(e) => loaded(e.currentTarget)}
        onError={failed}
        className={cn(
          // relative: above the shimmer, which is positioned too.
          "relative transition-opacity duration-300 motion-reduce:transition-none",
          state === "loading" && "opacity-0",
          state === "failed" && "hidden",
          fit === "cover"
            ? "h-full w-full object-cover"
            : cn("max-h-full max-w-full object-contain", logoClassName),
        )}
      />
      {/* Without scripts nothing measures the picture (the one above stays hidden): a logo. */}
      <noscript>
        <img
          src={src}
          alt={alt}
          className={cn(
            "absolute inset-0 m-auto max-h-full max-w-full object-contain",
            logoClassName,
          )}
        />
      </noscript>
    </>
  );
}
