/**
 * Weather from MET Norway's Locationforecast (docs/weather.md): «Погода
 * сейчас» for the ram's «Когда лучше ехать» (docs/kochkor-helper.md, «Погода»)
 * and the tour page's «Погода и сезон» (TourWeather). Free for commercial use
 * with the credit «MET Norway», a User-Agent naming the site, and caching;
 * read by the site's server (src/lib/weatherServer.ts) — the visitor's
 * address never goes to MET.
 */
import type { PlaceId } from "@/components/kochkor/kochkor";

/** Where each place of «Когда лучше ехать» is: latitude, longitude, height (m). */
export const PLACE_POINTS: Record<PlaceId, { lat: number; lon: number; altitude: number }> = {
  sonkul: { lat: 41.83, lon: 75.13, altitude: 3016 },
  issykkul: { lat: 42.65, lon: 77.08, altitude: 1610 },
  alaarcha: { lat: 42.56, lon: 74.48, altitude: 2150 },
  karakol: { lat: 42.49, lon: 78.39, altitude: 1770 },
  arslanbob: { lat: 41.33, lon: 72.94, altitude: 1600 },
  tashrabat: { lat: 40.82, lon: 75.29, altitude: 3200 },
  bishkek: { lat: 42.87, lon: 74.59, altitude: 800 },
};

export const WEATHER_KINDS = [
  "clear",
  "fair",
  "partly",
  "cloudy",
  "fog",
  "rain",
  "sleet",
  "snow",
  "thunder",
] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

export type PlaceWeather = {
  /** Now, °C, rounded. */
  temp: number;
  /** The next 24 hours. */
  min: number;
  max: number;
  kind: WeatherKind;
};

/** MET's symbol_code («partlycloudy_day», «lightrainshowers_night»…) → a kind. */
export function weatherKind(symbol: string): WeatherKind {
  const s = symbol.replace(/_(day|night|polartwilight)$/, "");
  if (s.includes("thunder")) return "thunder";
  if (s.includes("sleet")) return "sleet";
  if (s.includes("snow")) return "snow";
  if (s.includes("rain")) return "rain";
  if (s === "fog") return "fog";
  if (s === "cloudy") return "cloudy";
  if (s === "partlycloudy") return "partly";
  if (s === "fair") return "fair";
  return "clear";
}

/** One day of the forecast, in Bishkek's calendar. */
export type DayWeather = {
  /** yyyy-MM-dd */
  date: string;
  min: number;
  max: number;
  kind: WeatherKind;
};

/** /api/weather/loc/<id>: now, the next 24 hours and up to FORECAST_DAYS days. */
export type LocationWeather = PlaceWeather & { days: DayWeather[] };

/** How far MET's forecast reaches, in days from today: the tour page's window. */
export const FORECAST_DAYS = 9;

type MetSeries = {
  time: string;
  data: {
    instant?: { details?: { air_temperature?: number } };
    next_1_hours?: { summary?: { symbol_code?: string } };
    next_6_hours?: {
      summary?: { symbol_code?: string };
      details?: { air_temperature_min?: number; air_temperature_max?: number };
    };
  };
};

/** Bishkek is UTC+6 all year: no daylight saving since 2005. */
const BISHKEK_MS = 6 * 3600_000;
/** The day in Bishkek of a moment: yyyy-MM-dd. */
export const bishkekDay = (ms: number) => new Date(ms + BISHKEK_MS).toISOString().slice(0, 10);

/**
 * Locationforecast «compact» → the days in Bishkek's calendar, from today on,
 * at most FORECAST_DAYS. A day's range is every temperature MET gives in it
 * (the hourly ones and the six-hour minimum and maximum); its sky is the
 * symbol nearest to its noon. [] — not usable.
 */
export function parseMetDays(json: unknown, now: number = Date.now()): DayWeather[] {
  const series = (json as { properties?: { timeseries?: MetSeries[] } })?.properties?.timeseries;
  if (!Array.isArray(series)) return [];
  const today = bishkekDay(now);
  const days = new Map<string, { temps: number[]; symbol: string | null; off: number }>();
  for (const s of series) {
    const at = Date.parse(s.time);
    if (Number.isNaN(at)) continue;
    const date = bishkekDay(at);
    if (date < today) continue;
    const day = days.get(date) ?? { temps: [], symbol: null, off: Number.POSITIVE_INFINITY };
    const d = s.data;
    const temps = [
      d.instant?.details?.air_temperature,
      d.next_6_hours?.details?.air_temperature_min,
      d.next_6_hours?.details?.air_temperature_max,
    ].filter((v): v is number => typeof v === "number");
    day.temps.push(...temps);
    const symbol = d.next_1_hours?.summary?.symbol_code ?? d.next_6_hours?.summary?.symbol_code;
    // Hours from the day's noon; a six-hour symbol speaks of the middle of its six hours.
    const hour = ((at + BISHKEK_MS) % 86_400_000) / 3600_000;
    const off = Math.abs(hour + (d.next_1_hours ? 0.5 : 3) - 12);
    if (symbol && off < day.off) Object.assign(day, { symbol, off });
    days.set(date, day);
  }
  return [...days.entries()]
    .filter(([, d]) => d.temps.length > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(0, FORECAST_DAYS)
    .map(([date, d]) => ({
      date,
      min: Math.round(Math.min(...d.temps)),
      max: Math.round(Math.max(...d.temps)),
      kind: d.symbol ? weatherKind(d.symbol) : "clear",
    }));
}

/** Locationforecast «compact» → now, the next day's range, the sky. null: not usable. */
export function parseMet(json: unknown): PlaceWeather | null {
  const series = (json as { properties?: { timeseries?: MetSeries[] } })?.properties?.timeseries;
  const first = series?.[0];
  const temp = first?.data.instant?.details?.air_temperature;
  if (!series || !first || typeof temp !== "number") return null;
  const until = Date.parse(first.time) + 24 * 3600_000;
  const day = series
    .filter((s) => Date.parse(s.time) <= until)
    .map((s) => s.data.instant?.details?.air_temperature)
    .filter((v): v is number => typeof v === "number");
  const symbol =
    first.data.next_1_hours?.summary?.symbol_code ?? first.data.next_6_hours?.summary?.symbol_code;
  return {
    temp: Math.round(temp),
    min: Math.round(Math.min(...day)),
    max: Math.round(Math.max(...day)),
    kind: symbol ? weatherKind(symbol) : "clear",
  };
}

/** «+5», «−3», «0»: a real minus sign. */
export const formatTemp = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

/** The tour page's place (docs/weather.md): null — not known or not read. */
export async function fetchLocationWeather(locationId: string): Promise<LocationWeather | null> {
  try {
    const res = await fetch(`/api/weather/loc/${encodeURIComponent(locationId)}`);
    if (!res.ok) return null;
    return (await res.json()) as LocationWeather;
  } catch {
    return null;
  }
}

export async function fetchPlaceWeather(place: PlaceId): Promise<PlaceWeather | null> {
  try {
    const res = await fetch(`/api/weather/${place}`);
    if (!res.ok) return null;
    return (await res.json()) as PlaceWeather;
  } catch {
    return null;
  }
}
