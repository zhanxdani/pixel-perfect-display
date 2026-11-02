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
 */
const BANNER_MIN_WIDTH = 900;
const BANNER_RATIO_MIN = 1.5;
const BANNER_RATIO_MAX = 3;

function isBanner(src: string, width: number, height: number) {
  if (/\.svg(\?|#|$)/i.test(src) || !width || !height) return false;
  const ratio = width / height;
  return width >= BANNER_MIN_WIDTH && ratio >= BANNER_RATIO_MIN && ratio <= BANNER_RATIO_MAX;
}

export function PartnerPicture({
  src,
  alt,
  lazy = true,
  draggable = true,
  logoClassName = "p-5 md:p-6",
}: {
  src: string;
  alt: string;
  lazy?: boolean;
  draggable?: boolean;
  /** Room around a logo. */
  logoClassName?: string;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const [fit, setFit] = useState<"cover" | "contain" | null>(null);
  const measure = (img: HTMLImageElement) =>
    setFit(isBanner(src, img.naturalWidth, img.naturalHeight) ? "cover" : "contain");

  // Already loaded when the component mounts: onLoad will not fire.
  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth) measure(img);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading={lazy ? "lazy" : "eager"}
      decoding="async"
      draggable={draggable}
      onLoad={(e) => measure(e.currentTarget)}
      className={cn(
        fit === "cover"
          ? "h-full w-full object-cover"
          : cn("max-h-full max-w-full object-contain", logoClassName),
      )}
    />
  );
}
