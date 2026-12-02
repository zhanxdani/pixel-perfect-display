/**
 * The server's side of the weather (docs/weather.md): one read of MET
 * Norway's Locationforecast per point every half hour, shared by
 * /api/weather/<place> (the ram) and /api/weather/loc/<id> (the tour page).
 *
 * MET's terms: a User-Agent naming the site, no more than one read of a point
 * per its update (kept here, in the server process), the credit «MET Norway»
 * on the page, coordinates of at most 4 decimals. WEATHER_API_URL: the e2e
 * stand's stand-in (e2e/support/transitpay-mock.mjs).
 */
import { supabase } from "@/integrations/supabase/client";
import { serverCached } from "@/lib/serverCache";
import { parseMet, parseMetDays, type LocationWeather } from "@/lib/weather";

const MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const KEEP_MS = 30 * 60 * 1000;
/** Points kept at once: the ram's seven and the tour pages' places. */
const MAX_POINTS = 256;
const kept = new Map<string, { at: number; value: LocationWeather }>();

export type WeatherPoint = { lat: number; lon: number; altitude: number | null };

/** MET asks for at most 4 decimals: the same place is one point of its cache, and of ours. */
const pointKey = (p: WeatherPoint) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)},${p.altitude ?? ""}`;

function keep(key: string, value: LocationWeather) {
  kept.delete(key);
  kept.set(key, { at: Date.now(), value });
  while (kept.size > MAX_POINTS) {
    const oldest = kept.keys().next().value;
    if (oldest === undefined) break;
    kept.delete(oldest);
  }
}

/**
 * The forecast of a point: from the last half hour's read, else read now.
 * A failed read serves the older value marked stale; none at all — null.
 */
export async function metForecast(
  p: WeatherPoint,
): Promise<{ value: LocationWeather; stale: boolean } | null> {
  const key = pointKey(p);
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return { value: hit.value, stale: false };
  const query = new URLSearchParams({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4) });
  if (p.altitude !== null) query.set("altitude", String(Math.round(p.altitude)));
  const base = process.env["WEATHER_API_URL"] || MET_URL;
  try {
    const res = await fetch(`${base}?${query}`, {
      headers: {
        "user-agent": "Tourricon/1.0 (+https://tourricon.com)",
        accept: "application/json",
      },
    });
    const body: unknown = res.ok ? await res.json() : null;
    const now = body ? parseMet(body) : null;
    if (!now) return hit ? { value: hit.value, stale: true } : null;
    const value: LocationWeather = { ...now, days: parseMetDays(body) };
    keep(key, value);
    return { value, stale: false };
  } catch {
    return hit ? { value: hit.value, stale: true } : null;
  }
}

/**
 * Where a place of the site is (locations.lat, lng, altitude), through the
 * server's short memory: null — no such place, or it has no coordinates yet.
 */
export function locationPoint(id: string): Promise<WeatherPoint | null> {
  return serverCached(`location-point:${id}`, async () => {
    const { data, error } = await supabase
      .from("locations")
      .select("lat, lng, altitude")
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!data || data.lat === null || data.lng === null) return null;
    return { lat: Number(data.lat), lon: Number(data.lng), altitude: data.altitude };
  });
}

/** A JSON answer; maxAge — seconds the browser may keep it. */
export const weatherJson = (status: number, body: unknown, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store",
    },
  });
