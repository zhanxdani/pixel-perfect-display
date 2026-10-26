import { MapPin } from "lucide-react";
import { FocalFrame } from "@/components/admin/home/FocalFrame";
import ru from "@/i18n/ru";
import { useHomeHero } from "@/lib/hero";
import { cn } from "@/lib/utils";
import type { HeroMediaKind } from "@/types/living";

const t = ru.admin.home;

/** What the preview shows: the saved background or the one being edited. */
export type PreviewMedia = {
  kind: HeroMediaKind;
  /** The photo, or the video's poster. */
  image: string | null;
  video: string | null;
  mobileImage: string | null;
  mobileVideo: string | null;
  alt: string;
  place: string;
  focalX: number;
  focalY: number;
};

/**
 * The home hero as visitors see it — on a computer and on a phone, with the
 * darkening overlay, the title and the place label. With `onFocal` a click on
 * either frame moves the focal point.
 */
export function HeroFrames({
  media,
  onFocal,
}: {
  media: PreviewMedia;
  onFocal?: ((x: number, y: number) => void) | undefined;
}) {
  const hero = useHomeHero(undefined).data;
  const title = hero?.title.ru || ru.home.title;
  const subtitle = hero?.subtitle.ru || ru.home.subtitle;
  const focalLabel = (device: string) =>
    `${t.previewLabel.replace("{device}", device)}. ${t.focal}: ${media.focalX}% × ${media.focalY}%. ${t.focalHint}`;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid items-end gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,170px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,200px)]">
        <figure className="flex min-w-0 flex-col gap-2">
          <div className="overflow-hidden rounded-[12px] border border-border bg-card shadow-[var(--shadow-card)]">
            <div aria-hidden className="flex h-6 items-center gap-1.5 border-b border-border px-3">
              <span className="h-2 w-2 rounded-full bg-muted-foreground/30" />
              <span className="h-2 w-2 rounded-full bg-muted-foreground/30" />
              <span className="h-2 w-2 rounded-full bg-muted-foreground/30" />
            </div>
            <FocalFrame
              image={media.image}
              video={media.kind === "video" ? media.video : null}
              alt={media.alt}
              focalX={media.focalX}
              focalY={media.focalY}
              onFocal={onFocal}
              label={focalLabel(t.desktop)}
              className="@container aspect-[16/9]"
            >
              <Overlay title={title} subtitle={subtitle} place={media.place} size="desktop" />
            </FocalFrame>
          </div>
          <figcaption className="text-[13px] text-muted-foreground">{t.desktop}</figcaption>
        </figure>

        <figure className="mx-auto flex w-[160px] flex-col gap-2 sm:w-full">
          <div className="rounded-[26px] border-[5px] border-foreground/85 bg-foreground/85 shadow-[var(--shadow-card)]">
            <FocalFrame
              image={media.mobileImage ?? media.image}
              video={
                media.kind !== "video"
                  ? null
                  : (media.mobileVideo ?? (media.mobileImage ? null : media.video))
              }
              alt={media.alt}
              focalX={media.focalX}
              focalY={media.focalY}
              onFocal={onFocal}
              label={focalLabel(t.phone)}
              className="@container aspect-[9/19.5] rounded-[21px]"
            >
              <Overlay title={title} subtitle={subtitle} place={media.place} size="phone" />
            </FocalFrame>
          </div>
          <figcaption className="text-[13px] text-muted-foreground">{t.phone}</figcaption>
        </figure>
      </div>
      {onFocal ? <p className="text-[13px] text-muted-foreground">{t.focalHint}</p> : null}
    </div>
  );
}

/**
 * The hero's texts at the frame's scale (container units): on a computer the
 * title is about 3.4% of the page width, on a phone about 8%.
 */
function Overlay({
  title,
  subtitle,
  place,
  size,
}: {
  title: string;
  subtitle: string;
  place: string;
  size: "desktop" | "phone";
}) {
  const phone = size === "phone";
  return (
    <>
      <div className="hero-overlay pointer-events-none absolute inset-0" />
      <div
        className={cn(
          "pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center text-card",
          phone ? "px-[6cqw]" : "px-[12cqw]",
        )}
      >
        <p
          className={cn(
            "font-bold leading-tight",
            phone ? "text-[max(10px,8.2cqw)]" : "text-[max(12px,3.6cqw)]",
          )}
        >
          {title}
        </p>
        <p
          className={cn(
            "mt-[2cqw] max-w-[85%] leading-snug",
            phone ? "text-[max(7px,4.4cqw)]" : "text-[max(8px,1.4cqw)]",
          )}
        >
          {subtitle}
        </p>
      </div>
      {place ? (
        <span
          className={cn(
            "pointer-events-none absolute bottom-[3cqw] left-[3cqw] inline-flex max-w-[85%] items-center gap-1 rounded-full bg-foreground/40 px-2 py-0.5 font-medium text-card",
            phone ? "text-[max(7px,4cqw)]" : "text-[max(8px,1.2cqw)]",
          )}
        >
          <MapPin className="h-[1.2em] w-[1.2em] shrink-0" />
          <span className="truncate">{place}</span>
        </span>
      ) : null}
    </>
  );
}
