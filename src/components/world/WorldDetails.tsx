import { Link } from "@tanstack/react-router";
import { BedDouble, Bus, Plane, ShieldCheck, Smartphone, Utensils } from "lucide-react";
import type { ReactNode } from "react";
import { ActivityIcon } from "@/components/world/ActivityIcon";
import { count, routeTo, UNITS, useLang, useT } from "@/i18n";
import {
  countryFlag,
  routeByCountry,
  totalNights,
  useEsimOffers,
  type EsimOffer,
  type TourWorld,
} from "@/lib/world";
import { cn } from "@/lib/utils";

/*
 * A trip abroad on the tour page (docs/world-tours.md): the route by country
 * with cities and nights, what to do, what the package includes, and an eSIM
 * for the route's countries from the /esim catalogue.
 */

/** «🇹🇷 🇬🇪 Турция, Грузия» over the title. */
export function WorldPlaceLine({ world, className }: { world: TourWorld; className?: string }) {
  const route = routeByCountry(world.stops);
  if (route.length === 0) return null;
  return (
    <p
      className={cn(
        "flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-muted-foreground",
        className,
      )}
      data-testid="world-place"
    >
      {route.map((c, i) => (
        <span key={`${c.country}-${i}`} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="text-[18px] leading-none">
            {countryFlag(c.country)}
          </span>
          {c.country_name}
        </span>
      ))}
    </p>
  );
}

/** «Маршрут», «Чем заняться», «Что входит в пакет». */
export function WorldDetails({ world }: { world: TourWorld }) {
  const lang = useLang();
  const t = useT().world;
  const route = routeByCountry(world.stops);
  const nights = totalNights(world);
  const pkg: { key: string; icon: ReactNode; text: string }[] = [];
  if (world.flight)
    pkg.push({ key: "flight", icon: <Plane className="h-4 w-4" />, text: t.flight });
  if (world.hotel_stars)
    pkg.push({
      key: "hotel",
      icon: <BedDouble className="h-4 w-4" />,
      text: t.hotel.replace("{n}", String(world.hotel_stars)),
    });
  if (world.meals)
    pkg.push({ key: "meals", icon: <Utensils className="h-4 w-4" />, text: t.meals[world.meals] });
  if (world.transfer)
    pkg.push({ key: "transfer", icon: <Bus className="h-4 w-4" />, text: t.transfer });
  if (world.insurance)
    pkg.push({ key: "insurance", icon: <ShieldCheck className="h-4 w-4" />, text: t.insurance });

  return (
    <div className="flex flex-col gap-8" data-testid="world-details">
      {route.length > 0 ? (
        <section aria-labelledby="world-route">
          <h2 id="world-route" className="h2-display text-foreground">
            {t.route}
          </h2>
          <ol className="mt-5 flex flex-col gap-4">
            {route.map((c, i) => (
              <li
                key={`${c.country}-${i}`}
                className="rounded-[16px] border border-border bg-card p-4 sm:p-5"
              >
                <p className="flex items-center gap-2 text-[17px] font-bold text-foreground">
                  <span aria-hidden className="text-[22px] leading-none">
                    {countryFlag(c.country)}
                  </span>
                  {c.country_name}
                </p>
                {c.cities.length > 0 ? (
                  <ol className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-2 text-[15px] text-foreground">
                    {c.cities.map((city, j) => (
                      <li
                        key={`${city.slug ?? city.name}-${j}`}
                        className="inline-flex items-center gap-1.5"
                      >
                        {j > 0 ? (
                          <span aria-hidden className="text-muted-foreground">
                            →
                          </span>
                        ) : null}
                        <span className="font-semibold">{city.name}</span>
                        {city.nights !== null && city.nights > 0 ? (
                          <span className="rounded-full bg-secondary px-2 py-0.5 text-[13px] font-semibold text-primary">
                            {count(lang, city.nights, UNITS.night)}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-2 text-[14px] text-muted-foreground">{t.countryOnly}</p>
                )}
              </li>
            ))}
          </ol>
          {nights ? (
            <p className="mt-3 text-[15px] font-semibold text-muted-foreground">
              {t.totalNights.replace("{nights}", count(lang, nights, UNITS.night))}
            </p>
          ) : null}
        </section>
      ) : null}

      {world.activities.length > 0 ? (
        <section aria-labelledby="world-activities">
          <h2 id="world-activities" className="h3-display text-foreground">
            {t.activities}
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {world.activities.map((a) => (
              <li
                key={a.slug ?? a.name}
                className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-[14px] font-semibold text-foreground"
              >
                <ActivityIcon icon={a.icon} className="text-primary" />
                {a.name}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {pkg.length > 0 ? (
        <section aria-labelledby="world-package">
          <h2 id="world-package" className="h3-display text-foreground">
            {t.package}
          </h2>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {pkg.map((p) => (
              <li
                key={p.key}
                className="flex items-center gap-2 rounded-[12px] bg-secondary px-3 py-2.5 text-[15px] font-semibold text-foreground"
              >
                <span className="text-primary">{p.icon}</span>
                {p.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/**
 * «Интернет в поездке»: an eSIM for each of the route's countries that the
 * /esim catalogue has, with its lowest price; a link opens that country
 * there. Nothing while eSIM sales are off or none fits.
 */
export function EsimSuggestion({
  world,
  compact = false,
}: {
  world: TourWorld | null | undefined;
  /** After a request is sent (the booking card): one line and a link. */
  compact?: boolean;
}) {
  const lang = useLang();
  const t = useT().world.esim;
  const offers = useEsimOffers(world?.stops ?? []);
  if (offers.length === 0) return null;
  const price = (o: EsimOffer) => `$${o.from_usd.toFixed(2)}`;
  if (compact) {
    const first = offers[0]!;
    return (
      <p className="flex gap-2 text-[14px] text-foreground" data-testid="esim-after-booking">
        <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <span>
          {t.afterBooking.replace("{country}", first.name).replace("{price}", price(first))}{" "}
          <Link
            to={routeTo(lang, "/esim")}
            search={{ to: first.code }}
            className="font-semibold text-primary hover:underline"
          >
            {t.afterBookingLink}
          </Link>
        </span>
      </p>
    );
  }
  return (
    <section
      aria-labelledby="world-esim"
      className="rounded-[16px] border border-primary/30 bg-secondary/60 p-4 sm:p-5"
      data-testid="esim-suggestion"
    >
      <h2 id="world-esim" className="flex items-center gap-2 text-[17px] font-bold text-foreground">
        <Smartphone className="h-5 w-5 text-primary" aria-hidden />
        {t.title}
      </h2>
      <p className="mt-1.5 text-[15px] text-muted-foreground">
        {offers.length === 1
          ? t.text.replace("{country}", offers[0]!.name).replace("{price}", price(offers[0]!))
          : t.textMany}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {offers.map((o) => (
          <Link
            key={o.code}
            to={routeTo(lang, "/esim")}
            search={{ to: o.code }}
            className="inline-flex min-h-11 items-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            <span aria-hidden>{countryFlag(o.code)}</span>
            {t.buy.replace("{country}", o.name)}
            <span className="font-normal opacity-90">{t.from.replace("{price}", price(o))}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
