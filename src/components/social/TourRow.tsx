import { Link } from "@tanstack/react-router";
import { ImageOff } from "lucide-react";
import type { ReactNode } from "react";
import { routeTo, useLang } from "@/i18n";
import { getImageUrl } from "@/lib/images";
import type { SocialTour } from "@/lib/social";
import { cn } from "@/lib/utils";

/**
 * A tour in a profile section, the feed or a trip list (docs/social.md): the
 * account's card look — photo, title, a line of facts, and whatever the
 * screen adds (badges, the visibility chip, actions).
 */
export function TourRow({
  tour,
  meta,
  children,
  aside,
  muted = false,
  className,
}: {
  tour: SocialTour;
  /** Under the title: «Нарынская обл. · сентябрь 2026». */
  meta?: ReactNode;
  /** Badges and actions under the facts. */
  children?: ReactNode;
  /** On the right: the visibility chip. */
  aside?: ReactNode;
  /** A hidden tour, shown to its owner. */
  muted?: boolean;
  className?: string;
}) {
  const lang = useLang();
  return (
    <article
      data-testid="social-tour-row"
      className={cn(
        "flex gap-3 rounded-[16px] border border-border bg-card p-3 shadow-[var(--shadow-card)] sm:gap-4 sm:p-4",
        className,
      )}
    >
      <Link
        to={routeTo(lang, "/tours/$slug")}
        params={{ slug: tour.slug }}
        className={cn(
          "h-[72px] w-[72px] shrink-0 overflow-hidden rounded-[12px] bg-muted sm:h-20 sm:w-20",
          muted && "opacity-50",
        )}
        tabIndex={-1}
        aria-hidden
      >
        {tour.cover_url ? (
          <img
            src={getImageUrl(tour.cover_url, { width: 160 })}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-muted-foreground">
            <ImageOff className="h-5 w-5" />
          </span>
        )}
      </Link>
      <div className={cn("flex min-w-0 flex-1 flex-col gap-1", muted && "opacity-60")}>
        <Link
          to={routeTo(lang, "/tours/$slug")}
          params={{ slug: tour.slug }}
          className="line-clamp-2 text-[15px] font-bold leading-snug text-foreground hover:text-primary sm:text-[16px]"
        >
          {tour.title}
        </Link>
        {meta ? <p className="text-[13px] text-muted-foreground">{meta}</p> : null}
        {children ? <div className="mt-1 flex flex-wrap items-center gap-2">{children}</div> : null}
      </div>
      {aside ? <div className="flex shrink-0 flex-col items-end gap-2">{aside}</div> : null}
    </article>
  );
}
