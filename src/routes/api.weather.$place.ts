import { createFileRoute } from "@tanstack/react-router";
import { PLACE_IDS, type PlaceId } from "@/components/kochkor/kochkor";
import { PLACE_POINTS, type PlaceWeather } from "@/lib/weather";
import { metForecast, weatherJson } from "@/lib/weatherServer";

// GET /api/weather/<place>: «Погода сейчас» for the ram (docs/kochkor-helper.md,
// «Погода»; docs/weather.md). One read of MET per place every half hour,
// shared with the tour pages (src/lib/weatherServer.ts).
export const Route = createFileRoute("/api/weather/$place")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const place = params.place as PlaceId;
        if (!(PLACE_IDS as readonly string[]).includes(place))
          return weatherJson(404, { error: "unknown place" });
        const p = PLACE_POINTS[place];
        const got = await metForecast({ lat: p.lat, lon: p.lon, altitude: p.altitude });
        if (!got) return weatherJson(502, { error: "no weather" });
        const { temp, min, max, kind } = got.value;
        const body: PlaceWeather = { temp, min, max, kind };
        return weatherJson(200, body, got.stale ? 300 : 900);
      },
    },
  },
});
