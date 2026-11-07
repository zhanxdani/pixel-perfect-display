import { Link } from "@tanstack/react-router";
import { ImageOff, Star } from "lucide-react";
import { TourCatalogCard } from "@/components/tours/TourCatalogCard";
import { count, formatDateIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { nameInitials } from "@/lib/utils";
import { trackTourCardClick } from "@/lib/analytics";
import { getImageUrl, getSrcSet, CARD_IMAGE_WIDTHS } from "@/lib/images";
import type { CatalogTour } from "@/lib/tours";
import type { Destination, FeaturedReview, HomeSectionKey, TourCardData } from "@/types/carousels";

/** The feed's card shape, adapted to what the existing catalog card reads. */
function toCatalogTour(c: TourCardData): CatalogTour {
  return {
    ...c,
    short_description: null,
    published_at: null,
    organizer_id: "",
    region_ids: [],
    category_ids: [],
    world: null,
    location_names: c.region_name ? [c.region_name] : [],
    cover_url: c.photos[0] ?? null,
    organizer: { display_name: c.organizer_display_name, slug: c.organizer_slug },
    promoted: c.is_promoted,
  };
}

export function FeedTourCard({
  tour,
  sectionKey,
  index,
}: {
  tour: TourCardData;
  sectionKey: HomeSectionKey;
  index: number;
}) {
  return (
    <TourCatalogCard
      tour={toCatalogTour(tour)}
      inCarousel
      sizes="(min-width: 1024px) 25vw, (min-width: 640px) 45vw, 82vw"
      onClick={() =>
        trackTourCardClick({
          tourId: tour.id,
          source: `carousel:${sectionKey}`,
          position: index + 1,
        })
      }
    />
  );
}

/** A destination in the home grid (two in a row on phones): its best tour's photo, 4:5. */
export function DestinationTile({ d }: { d: Destination }) {
  const lang = useLang();
  return (
    <Link
      to={routeTo(lang, "/tours")}
      search={{ q: d.name }}
      className="image-placeholder group relative block aspect-[4/5] overflow-hidden rounded-[16px] focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-primary"
    >
      {d.cover_url ? (
        <img
          src={getImageUrl(d.cover_url, { width: 400 })}
          srcSet={getSrcSet(d.cover_url, CARD_IMAGE_WIDTHS)}
          sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
          alt={`${d.name}, ${d.region_name}`}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex h-full items-center justify-center text-muted-foreground">
          <ImageOff className="h-6 w-6" />
        </div>
      )}
      {/* 60% and solid white text: WCAG AA (4.5:1) even over a white photo. */}
      <div className="absolute inset-x-0 bottom-0 bg-foreground/60 p-3 backdrop-blur-[2px] sm:px-5 sm:pb-5 sm:pt-4">
        <p className="text-[16px] font-bold leading-tight text-card sm:text-[20px]">{d.name}</p>
        <p className="mt-1 text-[13px] text-card sm:text-[14px]">
          {count(lang, d.tours_count, UNITS.tour)}
        </p>
      </div>
    </Link>
  );
}

export function FeaturedReviewCard({ r }: { r: FeaturedReview }) {
  const lang = useLang();
  const t = useT();
  const name = r.tourist_name ?? t.home.reviewAnonymous;
  return (
    <article className="flex h-full flex-col gap-4 rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
      <div
        className="flex gap-0.5"
        aria-label={t.home.liveFeed.rating.replace("{rating}", String(r.rating))}
      >
        {Array.from({ length: 5 }, (_, i) => (
          <Star
            key={i}
            className={i < r.rating ? "h-4 w-4 fill-rating text-rating" : "h-4 w-4 text-border"}
          />
        ))}
      </div>
      <p className="line-clamp-5 text-[15px] leading-relaxed text-foreground">{r.text}</p>
      <div className="mt-auto flex items-center gap-3 pt-2">
        {r.tourist_avatar_url ? (
          <img
            src={r.tourist_avatar_url}
            alt=""
            loading="lazy"
            className="h-10 w-10 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-[15px] font-semibold text-primary">
            {nameInitials(name)}
          </span>
        )}
        <div className="min-w-0">
          <p className="text-[14px] font-semibold text-foreground">{name}</p>
          <p className="text-[13px] text-muted-foreground">{formatDateIn(lang, r.created_at)}</p>
        </div>
      </div>
      <Link
        to={routeTo(lang, "/tours/$slug")}
        params={{ slug: r.tour_slug }}
        hash="reviews"
        className="truncate text-[14px] font-semibold text-primary hover:underline"
      >
        {r.tour_title}
      </Link>
    </article>
  );
}
