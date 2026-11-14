import { createFileRoute } from "@tanstack/react-router";

/**
 * The redirect URI Telegram knows (docs/telegram.md): on the site's own
 * domain, so the consent screen names tourricon.app, not the Supabase host.
 * Telegram sends the browser here with ?code&state (or ?error&state); the
 * Edge Function telegram-auth does the rest, so this only forwards the query.
 */
export const Route = createFileRoute("/auth/telegram/callback")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const base = (
          process.env["SUPABASE_URL"] ||
          process.env["VITE_SUPABASE_URL"] ||
          (import.meta.env["VITE_SUPABASE_URL"] as string)
        ).replace(/\/+$/, "");
        const { search } = new URL(request.url);
        return new Response(null, {
          status: 302,
          headers: {
            location: `${base}/functions/v1/telegram-auth/callback${search}`,
            "cache-control": "no-store",
          },
        });
      },
    },
  },
});
