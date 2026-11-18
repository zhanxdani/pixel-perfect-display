import { createFileRoute } from "@tanstack/react-router";
import { PLACE_IDS, type PlaceId } from "@/components/kochkor/kochkor";
import { PLACE_POINTS, parseMet, type PlaceWeather } from "@/lib/weather";

// GET /api/weather/<place>: «Погода сейчас» for the ram (docs/kochkor-helper.md,
// «Погода»). MET Norway's terms: a User-Agent naming the site, at most one read
// per place every half hour (kept here, in the server process), the credit on
// the page. WEATHER_API_URL: the e2e stand's stand-in.
const MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact";
const KEEP_MS = 30 * 60 * 1000;
const kept = new Map<PlaceId, { at: number; value: PlaceWeather }>();

const json = (status: number, body: unknown, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store",
    },
  });

export const Route = createFileRoute("/api/weather/$place")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const place = params.place as PlaceId;
        if (!(PLACE_IDS as readonly string[]).includes(place))
          return json(404, { error: "unknown place" });
        const hit = kept.get(place);
        if (hit && Date.now() - hit.at < KEEP_MS) return json(200, hit.value, 900);
        const p = PLACE_POINTS[place];
        const base = process.env["WEATHER_API_URL"] || MET_URL;
        try {
          const res = await fetch(`${base}?lat=${p.lat}&lon=${p.lon}&altitude=${p.altitude}`, {
            headers: {
              "user-agent": "Tourricon/1.0 (+https://tourricon.com)",
              accept: "application/json",
            },
          });
          const value = res.ok ? parseMet(await res.json()) : null;
          if (!value) return hit ? json(200, hit.value, 300) : json(502, { error: "no weather" });
          kept.set(place, { at: Date.now(), value });
          return json(200, value, 900);
        } catch {
          return hit ? json(200, hit.value, 300) : json(502, { error: "no weather" });
        }
      },
    },
  },
});
