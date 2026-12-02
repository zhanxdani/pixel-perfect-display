import { createFileRoute } from "@tanstack/react-router";
import { locationPoint, metForecast, weatherJson } from "@/lib/weatherServer";

// GET /api/weather/loc/<location id>: the forecast for a place of the site
// (docs/weather.md) — now, the next 24 hours and the days ahead in Bishkek's
// calendar, for the tour page's «Погода и сезон». The coordinates come from
// the database (locations.lat, lng, altitude) through the server's short
// memory; MET is read at most once per point every half hour, the same cache
// as /api/weather/<place>. An unknown place, or one without coordinates: 404.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute("/api/weather/loc/$locationId")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const id = params.locationId;
        if (!UUID.test(id)) return weatherJson(404, { error: "unknown place" });
        let point;
        try {
          point = await locationPoint(id.toLowerCase());
        } catch {
          return weatherJson(502, { error: "no place" });
        }
        if (!point) return weatherJson(404, { error: "unknown place" });
        const got = await metForecast(point);
        if (!got) return weatherJson(502, { error: "no weather" });
        return weatherJson(200, got.value, got.stale ? 300 : 900);
      },
    },
  },
});
