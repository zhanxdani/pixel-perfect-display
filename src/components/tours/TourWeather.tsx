import { useQuery } from "@tanstack/react-query";
import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Snowflake,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { formatDate, useLang, useT, type SiteLang } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import type { PublicTour } from "@/lib/booking";
import { useTourDepartures } from "@/lib/departures";
import { bishkekMonth, MONTHS, tourSeasonMonths } from "@/lib/season";
import { useFlag } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";
import {
  bishkekDay,
  fetchLocationWeather,
  FORECAST_DAYS,
  formatTemp,
  type WeatherKind,
} from "@/lib/weather";
import { WORLD_CATEGORY_SLUG } from "@/lib/world";

const KIND_ICONS: Record<WeatherKind, LucideIcon> = {
  clear: Sun,
  fair: CloudSun,
  partly: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  rain: CloudRain,
  sleet: CloudSnow,
  snow: Snowflake,
  thunder: CloudLightning,
};

type Place = { id: string; name: string };
type WeatherInfo = { season_months: number[] | null; place: Place | null };

type LocationRow = {
  id: string;
  name_ru: string;
  name_en: string;
  names: Record<string, string> | null;
  lat: number | null;
};

/** The place's name in a language: the same rule as i18n_ref_name in the database. */
function placeName(l: LocationRow, lang: SiteLang): string {
  if (lang === "en") return l.name_en.trim() || l.name_ru;
  if (lang === "ky") return l.names?.["ky"]?.trim() || l.name_ru;
  return l.name_ru;
}

/**
 * The tour's own season and its first place with coordinates, in the order
 * the page lists its places (by name in the page's language).
 */
async function fetchWeatherInfo(tourId: string, lang: SiteLang): Promise<WeatherInfo> {
  const { data, error } = await supabase
    .from("tours")
    .select("season_months, tour_locations(locations(id, name_ru, name_en, names, lat))")
    .eq("id", tourId)
    .maybeSingle();
  if (error) throw error;
  const places = (data?.tour_locations ?? [])
    .map((tl) => tl.locations as LocationRow | null)
    .filter((l): l is LocationRow => !!l)
    .map((l) => ({ ...l, name: placeName(l, lang) }))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
  const first = places.find((l) => l.lat !== null);
  return {
    season_months: data?.season_months ?? null,
    place: first ? { id: first.id, name: first.name } : null,
  };
}

const DAY_MS = 86_400_000;

/**
 * «Погода и сезон» on the tour page (docs/weather.md), behind the flag
 * weather_widget: the forecast for the nearest open departure when it is
 * within 9 days, else the weather now at the tour's place; the 12 months
 * with the best season and this month marked; the credit «Погода: MET
 * Norway». A tour whose places have no coordinates shows the season only.
 * Not for trips abroad: the seasons are Kyrgyzstan's.
 */
export function TourWeather({ tour, className }: { tour: PublicTour; className?: string }) {
  const on = useFlag("weather_widget");
  const lang = useLang();
  const dict = useT();
  const t = dict.tourPage.weather;
  const abroad = (tour.categories ?? []).some((c) => c.slug === WORLD_CATEGORY_SLUG);
  const enabled = on && !abroad;
  const info = useQuery({
    queryKey: ["tour-weather", tour.id, lang],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: () => fetchWeatherInfo(tour.id, lang),
  });
  const placeId = info.data?.place?.id;
  const weather = useQuery({
    queryKey: ["weather-loc", placeId],
    enabled: enabled && !!placeId,
    staleTime: 15 * 60_000,
    queryFn: () => fetchLocationWeather(placeId!),
  });
  // The same query as the booking card: no request of its own.
  const departures = useTourDepartures(tour.id, enabled && tour.format === "group").data;
  if (!enabled || !info.data) return null;

  const today = bishkekDay(Date.now());
  const departure =
    (departures?.departures ?? [])
      .filter((d) => d.status === "open" && d.starts_on >= today)
      .map((d) => d.starts_on)
      .sort()[0] ?? null;
  const inWindow =
    !!departure && (Date.parse(departure) - Date.parse(today)) / DAY_MS < FORECAST_DAYS;
  const w = weather.data ?? null;
  const day = inWindow && w ? w.days.find((d) => d.date === departure) : undefined;
  const place = info.data.place;
  const season = tourSeasonMonths(
    info.data.season_months,
    (tour.categories ?? []).map((c) => c.slug),
  );
  const month = bishkekMonth();

  const dateText = (iso: string) =>
    formatDate(lang, new Date(`${iso}T12:00:00+06:00`), {
      day: "numeric",
      month: "long",
      timeZone: "Asia/Bishkek",
    });
  const kind = day?.kind ?? w?.kind;
  const Icon = kind ? KIND_ICONS[kind] : null;

  return (
    <section
      className={cn(
        "rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5",
        className,
      )}
      data-testid="tour-weather"
      aria-labelledby="tour-weather-title"
    >
      <h2 id="tour-weather-title" className="text-[16px] font-bold text-foreground">
        {t.title}
      </h2>

      {place && w && kind && Icon ? (
        <div className="mt-3 flex items-start gap-3" data-testid="tour-weather-now">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-primary/10 text-primary">
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-[14px] text-muted-foreground" data-testid="tour-weather-heading">
              {day
                ? t.on.replace("{date}", dateText(day.date))
                : t.now.replace("{place}", place.name)}
            </p>
            <p
              className="text-[18px] font-semibold text-foreground"
              data-testid="tour-weather-value"
            >
              {day ? `${formatTemp(day.min)}…${formatTemp(day.max)}°` : `${formatTemp(w.temp)}°`}
              <span className="text-[15px] font-normal text-muted-foreground">
                {" · "}
                {dict.ram.weather.kinds[kind]}
              </span>
            </p>
            {!day && departure ? (
              <p
                className="mt-0.5 text-[13px] text-muted-foreground"
                data-testid="tour-weather-later"
              >
                {t.later}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      <div className="mt-4">
        <p className="text-[14px] font-semibold text-foreground">
          {season.own ? t.season : t.seasonDefault}
        </p>
        <ol className="mt-2 grid grid-cols-12 gap-1" data-testid="tour-season">
          {MONTHS.map((m) => {
            const inSeason = season.months.includes(m);
            const now = m === month;
            const label = [
              t.monthsLong[m - 1],
              ...(inSeason ? [t.inSeason] : []),
              ...(now ? [t.thisMonth] : []),
            ].join(", ");
            return (
              <li
                key={m}
                data-month={m}
                data-season={inSeason ? "true" : "false"}
                {...(now ? { "aria-current": "date" as const } : {})}
                className="flex min-w-0 flex-col items-center gap-1"
              >
                <span className="sr-only">{label}</span>
                <span
                  aria-hidden
                  className={cn(
                    "h-2.5 w-full rounded-full",
                    inSeason ? "bg-primary" : "bg-secondary",
                    now && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-card",
                  )}
                />
                <span
                  aria-hidden
                  className={cn(
                    "truncate text-[10px] leading-none sm:text-[11px]",
                    now ? "font-bold text-foreground" : "text-muted-foreground",
                  )}
                >
                  {t.months[m - 1]}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {place && w ? (
        <p className="mt-3 text-[12px] text-muted-foreground" data-testid="tour-weather-credit">
          {dict.ram.weather.credit}
        </p>
      ) : null}
    </section>
  );
}
