import { Link } from "@tanstack/react-router";
import { BedDouble, Star } from "lucide-react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { count, formatNumberIn, formatRatingIn, routeTo, UNITS, useLang, useT } from "@/i18n";
import { nightsBetween } from "@/lib/hotelDates";
import {
  hotelPlace,
  type HotelCard as Hotel,
  type HotelsList,
  type HotelsSearch,
} from "@/lib/hotels";
import { cn } from "@/lib/utils";

/** «★ 4,8 (12)»; «Новое место» while nobody has rated it. */
export function HotelRating({ hotel: h, className }: { hotel: Hotel; className?: string }) {
  const lang = useLang();
  const t = useT().hotels.guest;
  if (!h.rating_count) return <span className={className}>{t.newPlace}</span>;
  const value = formatRatingIn(lang, Number(h.rating_avg));
  return (
    <span
      role="img"
      aria-label={t.ratingAria.replace("{rating}", value)}
      className={cn("inline-flex items-center gap-1", className)}
    >
      <Star className="h-[1em] w-[1em] shrink-0 fill-rating text-rating" aria-hidden />
      <span className="font-semibold text-foreground">{value}</span>
      <span>({h.rating_count})</span>
    </span>
  );
}

export function SampleBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-full bg-foreground px-2.5 text-[12px] font-semibold text-background",
        className,
      )}
    >
      {useT().hotels.guest.sample}
    </span>
  );
}

/**
 * A property in a list: with dates — the price of the whole stay and what is
 * taken for it, without them — «от 1 200 сом за ночь». The dates and the guests
 * travel to its page.
 */
export function HotelCard({
  hotel: h,
  search,
  eager = false,
}: {
  hotel: HotelsList["items"][number];
  search: HotelsSearch;
  eager?: boolean;
}) {
  const lang = useLang();
  const dict = useT().hotels;
  const t = dict.guest;
  const n = (v: number) => formatNumberIn(lang, v);
  const offer = search.in && search.out ? h.offer : null;
  const { in: from, out: to, guests } = search;
  return (
    <Link
      to={routeTo(lang, "/hotels/$slug")}
      params={{ slug: h.slug }}
      search={{ ...(from && to ? { in: from, out: to } : {}), ...(guests ? { guests } : {}) }}
      data-testid="hotel-result"
      className="group flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]"
    >
      <div className="image-placeholder relative aspect-[4/3] overflow-hidden">
        {h.photo ? (
          <img
            src={h.photo}
            alt={h.title}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-secondary text-primary">
            <BedDouble className="h-10 w-10" aria-hidden />
          </span>
        )}
        {h.is_sample ? <SampleBadge className="absolute left-2.5 top-2.5" /> : null}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <p className="flex flex-wrap items-center justify-between gap-x-3 text-[13px] text-muted-foreground">
          <span>{dict.kinds[h.kind]}</span>
          <HotelRating hotel={h} />
        </p>
        <h3 className="mt-1 line-clamp-2 text-[17px] font-semibold leading-snug text-foreground [overflow-wrap:anywhere]">
          {h.title}
        </h3>
        <p className="mt-1 text-[14px] text-muted-foreground [overflow-wrap:anywhere]">
          {hotelPlace(h)}
        </p>
        <div className="mt-auto pt-3">
          {offer ? (
            <>
              <p className="text-[18px] font-bold text-foreground">
                {t.som.replace("{price}", n(offer.total))}
                <ApproxPrice som={offer.total} className="ml-1.5 text-[13px] font-normal" />
              </p>
              <p className="text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
                {t.stay
                  .replace("{nights}", count(lang, nightsOf(search), UNITS.night))
                  .replace(
                    "{places}",
                    t.places
                      .replace("{n}", String(offer.quantity))
                      .replace("{unit}", offer.unit_title),
                  )}
              </p>
            </>
          ) : h.price_from !== null ? (
            <p className="text-[17px] font-bold text-foreground">
              {(h.price_basis === "person" ? t.fromPerson : t.fromUnit).replace(
                "{price}",
                n(h.price_from),
              )}
              <ApproxPrice som={h.price_from} className="ml-1.5 text-[13px] font-normal" />
            </p>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

const nightsOf = (s: HotelsSearch) => nightsBetween(s.in ?? "", s.out ?? "") ?? 0;
