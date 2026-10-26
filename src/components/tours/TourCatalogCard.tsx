import { Link } from "@tanstack/react-router";
import { Clock, MapPin, Sparkles, Star } from "lucide-react";
import { CardPhotos } from "@/components/tours/CardPhotos";
import { formatDurationIn, formatNumberIn, formatRatingIn, routeTo, useLang, useT } from "@/i18n";
import type { CatalogTour } from "@/lib/tours";

export function TourCatalogCard({
  tour,
  onClick,
  inCarousel = false,
  sizes = "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw",
  imagePriority = "lazy",
}: {
  tour: CatalogTour;
  onClick?: () => void;
  /** Inside a horizontal carousel: photo swiping is off on touch devices. */
  inCarousel?: boolean;
  sizes?: string;
  /** How the first photo loads: cards on screen at once — "eager", the largest one — "high". */
  imagePriority?: "high" | "eager" | "lazy";
}) {
  const lang = useLang();
  const t = useT().catalog;
  return (
    <Link
      to={routeTo(lang, "/tours/$slug")}
      params={{ slug: tour.slug }}
      onClick={onClick}
      className="group flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]"
    >
      <div className="relative aspect-[4/3] overflow-hidden bg-muted">
        <CardPhotos
          tourId={tour.id}
          photos={tour.photos.length ? tour.photos : tour.cover_url ? [tour.cover_url] : []}
          alt={[tour.title, tour.location_names[0]].filter(Boolean).join(", ")}
          sizes={sizes}
          inCarousel={inCarousel}
          priority={imagePriority}
        />
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5">
          {tour.promoted ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[12px] font-semibold text-primary-foreground shadow-sm">
              <Sparkles className="h-3.5 w-3.5" />
              {t.promoted}
            </span>
          ) : null}
          <span className="rounded-full bg-card/90 px-2.5 py-1 text-[12px] font-semibold text-foreground backdrop-blur">
            {tour.format === "individual" ? t.individual : t.group}
          </span>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-5">
        {tour.location_names.length > 0 ? (
          <p className="flex items-center gap-1.5 truncate text-[13px] text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{tour.location_names.join(", ")}</span>
          </p>
        ) : null}
        <h3 className="line-clamp-2 text-[17px] font-bold leading-snug text-foreground group-hover:text-primary">
          {tour.title}
        </h3>
        {tour.short_description ? (
          <p className="line-clamp-2 text-[14px] text-muted-foreground">{tour.short_description}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-muted-foreground">
          {tour.duration_hours ? (
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4" />
              {formatDurationIn(lang, tour.duration_hours)}
            </span>
          ) : null}
          {tour.total_reviews > 0 ? (
            <span className="inline-flex items-center gap-1">
              <Star className="h-4 w-4 fill-rating text-rating" />
              {formatRatingIn(lang, tour.average_rating)}
              <span>({tour.total_reviews})</span>
            </span>
          ) : null}
        </div>
        <div className="mt-auto flex items-end justify-between gap-3 pt-2">
          <p>
            <span className="text-[20px] font-bold text-foreground">
              {t.from.replace("{price}", formatNumberIn(lang, tour.price_kgs))}
            </span>{" "}
            <span className="text-[13px] text-muted-foreground">{t.perPerson}</span>
          </p>
          {tour.organizer ? (
            <span className="truncate text-[13px] font-semibold text-primary">
              {tour.organizer.display_name}
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
