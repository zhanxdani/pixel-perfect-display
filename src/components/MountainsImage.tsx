import mountains960 from "@/assets/hero-kyrgyzstan-960.webp";
import mountains1920 from "@/assets/hero-kyrgyzstan-1920.webp";
import mountainsJpg from "@/assets/hero-kyrgyzstan.jpg";

/**
 * The mountain lake photo, in WebP sized for the screen (960px phones,
 * 1920px desktops) with the original JPEG as a fallback.
 */
export function MountainsImage({
  alt,
  className,
  priority = false,
  sizes = "100vw",
}: {
  alt: string;
  className?: string;
  /** Above the fold: load eagerly and early. */
  priority?: boolean;
  sizes?: string;
}) {
  return (
    <picture>
      <source
        type="image/webp"
        srcSet={`${mountains960} 960w, ${mountains1920} 1920w`}
        sizes={sizes}
      />
      <img
        src={mountainsJpg}
        alt={alt}
        width={1920}
        height={1200}
        decoding="async"
        loading={priority ? "eager" : "lazy"}
        {...(priority ? { fetchPriority: "high" as const } : {})}
        className={className}
      />
    </picture>
  );
}
