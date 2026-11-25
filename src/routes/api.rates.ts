import { createFileRoute } from "@tanstack/react-router";
import { parseNbkr, type Rates } from "@/lib/rates";

// GET /api/rates: the National Bank of the Kyrgyz Republic's rates of the day
// for «≈ 13 100 ₸» beside som (src/lib/currency.ts). Read by the site's server,
// kept for six hours; RATES_API_URL: the e2e stand's stand-in.
const NBKR_URL = "https://www.nbkr.kg/XML/daily.xml";
const KEEP_MS = 6 * 3600_000;
let kept: { at: number; value: Rates } | null = null;

const json = (status: number, body: unknown, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store",
    },
  });

export const Route = createFileRoute("/api/rates")({
  server: {
    handlers: {
      GET: async () => {
        if (kept && Date.now() - kept.at < KEEP_MS) return json(200, kept.value, 3600);
        try {
          const res = await fetch(process.env["RATES_API_URL"] || NBKR_URL, {
            headers: { "user-agent": "Tourricon/1.0 (+https://tourricon.com)" },
          });
          const value = res.ok ? parseNbkr(await res.text()) : null;
          if (!value) return kept ? json(200, kept.value, 600) : json(502, { error: "no rates" });
          kept = { at: Date.now(), value };
          return json(200, value, 3600);
        } catch {
          return kept ? json(200, kept.value, 600) : json(502, { error: "no rates" });
        }
      },
    },
  },
});
