import { Link } from "@tanstack/react-router";
import { Clock, Flame, MapPin, Plane, Sparkles, Star, ThumbsUp, Users } from "lucide-react";
import { BattleTourPoints } from "@/components/battle/BattleTourPoints";
import { CardFriendsLine } from "@/components/social/SocialBits";
import { CardPhotos } from "@/components/tours/CardPhotos";
import { formatDurationIn, formatNumberIn, formatRatingIn, routeTo, useLang, useT } from "@/i18n";
import { useFeatured } from "@/lib/featured";
import type { CatalogTour } from "@/lib/tours";
import { cn } from "@/lib/utils";
import { ApproxPrice } from "@/components/ApproxPrice";
import { keepWords } from "@/lib/typography";
import { countryFlag, routeByCountry, type TourWorld } from "@/lib/world";

/**
 * Where a trip abroad goes, for the card (docs/world-tours.md): its flags,
 * the countries (two, then «+N») and the first cities — «Турция · Стамбул,
 * Каппадокия». null for a tour without a route.
 */
function worldPlace(w: TourWorld | null | undefined, more: string) {
  const route = routeByCountry(w?.stops ?? []);
  if (route.length === 0) return null;
  const names = route.slice(0, 2).map((c) => c.country_name);
  if (route.length > 2) names.push(more.replace("{n}", String(route.length - 2)));
  const cities = route.flatMap((c) => c.cities.map((x) => x.name)).slice(0, 3);
  return {
    flags: route
      .slice(0, 3)
      .map((c) => countryFlag(c.country))
      .join(""),
    text: [names.join(", "), cities.join(", ")].filter(Boolean).join(" · "),
  };
}

/**
 * How the card looks on a phone (below 640 px; from 640 px it is always the
 * usual card). "row": photo on the left, text on the right — the catalog's
 * list, four or five tours on a screen; "tile": two in a row, no description
 * or organizer (docs/catalog.md, «Карточка»).
 */
export type PhoneCardLayout = "card" | "row" | "tile";

export function TourCatalogCard({
  tour,
  onClick,
  inCarousel = false,
  sizes = "(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw",
  imagePriority = "lazy",
  phone = "card",
}: {
  tour: CatalogTour;
  onClick?: () => void;
  /** Inside a horizontal carousel: photo swiping is off on touch devices. */
  inCarousel?: boolean;
  sizes?: string;
  /** How the first photo loads: cards on screen at once — "eager", the largest one — "high". */
  imagePriority?: "high" | "eager" | "lazy";
  phone?: PhoneCardLayout;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.catalog;
  const featured = useFeatured();
  const topPick = featured.topTours.has(tour.id);
  // 👍 of the tour (docs/top-picks.md, «👍 и Популярное»).
  const likes = featured.likes.get(tour.id) ?? 0;
  const abroad = worldPlace(tour.world, dict.world.moreCountries);
  const place = abroad?.text ?? tour.location_names.join(", ");
  const row = phone === "row";
  const small = phone !== "card";
  return (
    <Link
      to={routeTo(lang, "/tours/$slug")}
      params={{ slug: tour.slug }}
      onClick={onClick}
      className={cn(
        "group flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]",
        row && "max-sm:flex-row max-sm:gap-3 max-sm:rounded-[14px] max-sm:p-2.5",
        phone === "tile" && "max-sm:rounded-[14px]",
      )}
    >
      <div
        className={cn(
          "image-placeholder relative aspect-[4/3] overflow-hidden",
          row && "max-sm:aspect-square max-sm:w-[104px] max-sm:shrink-0 max-sm:rounded-[10px]",
        )}
      >
        <CardPhotos
          tourId={tour.id}
          photos={tour.photos.length ? tour.photos : tour.cover_url ? [tour.cover_url] : []}
          alt={[tour.title, abroad?.text ?? tour.location_names[0]].filter(Boolean).join(", ")}
          sizes={sizes}
          inCarousel={inCarousel}
          priority={imagePriority}
        />
        <BattleTourPoints tour={tour} raised={tour.photos.length > 1} small={small} />
        <div
          className={cn(
            "pointer-events-none absolute left-3 top-3 flex flex-wrap gap-1.5",
            small && "max-sm:left-1.5 max-sm:top-1.5",
          )}
        >
          {topPick ? (
            // «Топ-выбор» from /admin/featured (docs/top-picks.md): #16191C on #F97316, 6.4:1.
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full bg-[#F97316] px-2.5 py-1 text-[12px] font-bold text-[#16191C] shadow-sm",
                small && "max-sm:px-1.5",
              )}
            >
              <Flame className="h-3.5 w-3.5" aria-hidden />
              <span className={cn(small && "max-sm:sr-only")}>{t.topPick}</span>
            </span>
          ) : null}
          {tour.world?.flight ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full bg-card/90 px-2.5 py-1 text-[12px] font-semibold text-foreground backdrop-blur",
                small && "max-sm:px-1.5",
              )}
            >
              <Plane className="h-3.5 w-3.5" aria-hidden />
              <span className={cn(small && "max-sm:sr-only")}>{dict.world.withFlight}</span>
            </span>
          ) : null}
          {tour.promoted ? (
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[12px] font-semibold text-primary-foreground shadow-sm",
                small && "max-sm:px-1.5",
              )}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className={cn(small && "max-sm:sr-only")}>{t.promoted}</span>
            </span>
          ) : null}
          <span
            className={cn(
              "rounded-full bg-card/90 px-2.5 py-1 text-[12px] font-semibold text-foreground backdrop-blur",
              small && "max-sm:hidden",
            )}
          >
            {tour.format === "individual" ? t.individual : t.group}
          </span>
        </div>
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col gap-2 p-5",
          row && "max-sm:gap-1 max-sm:p-0 max-sm:py-0.5",
          phone === "tile" && "max-sm:gap-1 max-sm:p-3",
        )}
      >
        {place ? (
          <p
            className={cn(
              "flex items-center gap-1.5 truncate text-[13px] text-muted-foreground",
              small && "max-sm:gap-1 max-sm:text-[12px]",
            )}
          >
            {abroad ? (
              <span aria-hidden className="shrink-0 text-[14px] leading-none">
                {abroad.flags}
              </span>
            ) : (
              <MapPin className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">{place}</span>
          </p>
        ) : null}
        <h3
          className={cn(
            "line-clamp-2 wrap-anywhere text-[17px] font-bold leading-snug text-foreground group-hover:text-primary",
            row && "max-sm:text-[15px] max-sm:leading-tight",
            phone === "tile" && "max-sm:text-[14px]",
          )}
        >
          {keepWords(tour.title)}
        </h3>
        {tour.short_description ? (
          <p
            className={cn(
              "line-clamp-2 text-[14px] text-muted-foreground",
              small && "max-sm:hidden",
            )}
          >
            {tour.short_description}
          </p>
        ) : null}
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-muted-foreground",
            small && "max-sm:gap-x-3 max-sm:text-[12.5px]",
          )}
        >
          {tour.duration_hours ? (
            <span className="inline-flex items-center gap-1.5">
              <Clock className={cn("h-4 w-4", small && "max-sm:h-3.5 max-sm:w-3.5")} />
              {formatDurationIn(lang, tour.duration_hours)}
            </span>
          ) : null}
          {tour.total_reviews > 0 ? (
            <span className="inline-flex items-center gap-1">
              <Star
                className={cn(
                  "h-4 w-4 fill-rating text-rating",
                  small && "max-sm:h-3.5 max-sm:w-3.5",
                )}
              />
              {formatRatingIn(lang, tour.average_rating)}
              <span>({formatNumberIn(lang, tour.total_reviews)})</span>
            </span>
          ) : row ? (
            <span className="font-semibold text-primary sm:hidden">{t.newTour}</span>
          ) : null}
          {likes > 0 ? (
            <span
              className="inline-flex items-center gap-1"
              aria-label={dict.likes.count.replace("{n}", formatNumberIn(lang, likes))}
              data-testid="card-likes"
            >
              <ThumbsUp
                className={cn("h-4 w-4", small && "max-sm:h-3.5 max-sm:w-3.5")}
                aria-hidden
              />
              <span aria-hidden>{formatNumberIn(lang, likes)}</span>
            </span>
          ) : null}
          {row ? (
            // On a phone row the format badge is not on the photo: it is here.
            <span className="inline-flex items-center gap-1 sm:hidden">
              <Users className="h-3.5 w-3.5" />
              {tour.format === "individual"
                ? t.individual
                : tour.max_participants
                  ? t.groupUpTo.replace("{n}", String(tour.max_participants))
                  : t.group}
            </span>
          ) : null}
        </div>
        <div
          className={cn(
            // A narrow card puts the organizer under the price rather than wrapping it.
            "mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-1 pt-2",
            small && "max-sm:pt-0.5",
          )}
        >
          {/* The estimate in another currency (src/lib/currency.ts) moves to its own
              line when the card is too narrow for it. */}
          <p className="flex flex-wrap items-baseline gap-x-1.5">
            <span className="whitespace-nowrap">
              <span
                className={cn(
                  "text-[20px] font-bold text-foreground",
                  small && "max-sm:text-[16px]",
                )}
              >
                {tour.price_kgs > 0
                  ? t.from.replace("{price}", formatNumberIn(lang, tour.price_kgs))
                  : t.free}
              </span>
              {tour.price_kgs > 0 ? (
                <>
                  {" "}
                  <span
                    className={cn("text-[13px] text-muted-foreground", small && "max-sm:hidden")}
                  >
                    {t.perPerson}
                  </span>
                  {small ? (
                    <span className="text-[12px] text-muted-foreground sm:hidden">
                      {t.perPersonShort}
                    </span>
                  ) : null}
                </>
              ) : null}
            </span>
            <ApproxPrice som={tour.price_kgs} className="text-[13px]" />
          </p>
          {tour.organizer ? (
            <span
              className={cn(
                "min-w-0 max-w-full truncate text-[13px] font-semibold text-primary",
                small && "max-sm:hidden",
              )}
            >
              {tour.organizer.display_name}
            </span>
          ) : null}
        </div>
        {/* Friends who want it too (docs/social.md): signed in, with friends. */}
        <CardFriendsLine tourId={tour.id} className={cn(small && "max-sm:text-[12px]")} />
      </div>
    </Link>
  );
}
