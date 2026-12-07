import { Link } from "@tanstack/react-router";
import { Home, Star } from "lucide-react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { count, formatNumberIn, formatRatingIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import type { HomeCard as HomeCardData } from "@/lib/homes";
import { cn } from "@/lib/utils";

/*
 * A home of «Дом кочевника» in a list (docs/nomad-homes.md, «Гостям»): the
 * photo with its kind, the title, where, «до 4 гостей», the price per night
 * for the whole home and the rating.
 */

/** «★ 4,8 (12)», or «Новый» while nobody rated the home. */
export function HomeRating({
  rating,
  reviews,
  className,
}: {
  rating: number | null | undefined;
  reviews: number | null | undefined;
  className?: string;
}) {
  const lang = useLang();
  const t = useT().homes;
  const n = Number(reviews ?? 0);
  if (n <= 0) {
    return (
      <span data-testid="home-rating" className={className}>
        {t.noReviews}
      </span>
    );
  }
  const value = formatRatingIn(lang, Number(rating ?? 0));
  return (
    <span
      data-testid="home-rating"
      className={cn("inline-flex items-center gap-1", className)}
      aria-label={t.ratingAria.replace("{rating}", value)}
    >
      <Star className="h-[1em] w-[1em] shrink-0 fill-rating text-rating" aria-hidden />
      <span className="font-semibold text-foreground">{value}</span>
      <span>({n})</span>
    </span>
  );
}

/** The kind («Юрта») and «Пример» over the photo. */
export function HomeBadges({
  home,
  className,
}: {
  home: Pick<HomeCardData, "kind" | "is_sample">;
  className?: string;
}) {
  const t = useT().homes;
  const badge =
    "inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-semibold leading-none";
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)}>
      <span className={cn(badge, "bg-card text-foreground shadow-[var(--shadow-card)]")}>
        {t.kinds[home.kind]}
      </span>
      {home.is_sample ? (
        <span className={cn(badge, "bg-foreground text-background")} data-testid="home-sample">
          {t.sample}
        </span>
      ) : null}
    </span>
  );
}

export function NomadHomeCard({ home, eager = false }: { home: HomeCardData; eager?: boolean }) {
  const lang = useLang();
  const t = useT().homes;
  const where = [home.place, home.region].filter(Boolean).join(" · ");
  return (
    <Link
      to={routeTo(lang, "/nomad-homes/$slug")}
      params={{ slug: home.slug }}
      data-testid="home-card"
      className="group flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]"
    >
      <div className="image-placeholder relative aspect-[4/3] overflow-hidden">
        {home.photo ? (
          <img
            src={home.photo}
            alt={home.title}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-secondary text-primary">
            <Home className="h-10 w-10" aria-hidden />
          </span>
        )}
        <HomeBadges home={home} className="absolute left-2.5 top-2.5" />
      </div>
      <div className="flex flex-1 flex-col p-3.5 sm:p-4">
        <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-foreground sm:text-[16px]">
          {home.title}
        </h3>
        {where ? <p className="mt-1 truncate text-[13px] text-muted-foreground">{where}</p> : null}
        <p className="mt-1.5 text-[16px] font-bold text-foreground sm:text-[17px]">
          {t.perNight.replace("{price}", formatNumberIn(lang, home.price_night))}
          <ApproxPrice som={home.price_night} className="ml-1.5 text-[13px] font-normal" />
        </p>
        <p className="mt-auto flex min-w-0 items-center gap-1 truncate pt-2 text-[13px] text-muted-foreground">
          <HomeRating rating={home.rating_avg} reviews={home.rating_count} className="shrink-0" />
          <span className="truncate">
            · {t.upTo.replace("{guests}", count(lang, home.max_guests, UNITS.guestUpTo))}
          </span>
        </p>
      </div>
    </Link>
  );
}

/** Two cards in a row on a phone, up to four on a wide screen. */
export function NomadHomeGrid({ homes }: { homes: HomeCardData[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
      {homes.map((h, i) => (
        <li key={h.id} className="min-w-0">
          <NomadHomeCard home={h} eager={i < 4} />
        </li>
      ))}
    </ul>
  );
}
