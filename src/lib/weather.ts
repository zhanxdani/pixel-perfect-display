/**
 * «Погода сейчас» for the ram's «Когда лучше ехать» (docs/kochkor-helper.md,
 * «Погода»). Data: MET Norway's Locationforecast (free for commercial use with
 * the credit «MET Norway», a User-Agent naming the site, and caching), read by
 * the site's server (src/routes/api.weather.$place.ts) — the visitor's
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

type MetSeries = {
  time: string;
  data: {
    instant?: { details?: { air_temperature?: number } };
    next_1_hours?: { summary?: { symbol_code?: string } };
    next_6_hours?: { summary?: { symbol_code?: string } };
  };
};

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

export async function fetchPlaceWeather(place: PlaceId): Promise<PlaceWeather | null> {
  try {
    const res = await fetch(`/api/weather/${place}`);
    if (!res.ok) return null;
    return (await res.json()) as PlaceWeather;
  } catch {
    return null;
  }
}
