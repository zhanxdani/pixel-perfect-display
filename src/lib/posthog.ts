import { withCleanUrls } from "@/lib/cleanUrls";
import { posthogStub } from "@/lib/posthogStub";

/**
 * PostHog (docs/carousels.md, «Аналитика»): loaded only when VITE_POSTHOG_KEY
 * is set, once the page is idle, with a stub so that events sent before the
 * script arrives are kept. src/lib/analytics.ts then finds window.posthog
 * and sends every event; nothing there changes.
 *
 * Privacy: no cookies (localStorage only), no autocapture of clicks or
 * forms, no session recording, Do Not Track respected; page views are sent
 * on every navigation of the single-page app, their addresses without the
 * search text (src/lib/cleanUrls.ts). PostHog's own flags are off: the site has
 * its own (docs/flags.md), and that request would carry the first address whole.
 */

const KEY = (import.meta.env["VITE_POSTHOG_KEY"] as string | undefined)?.trim() ?? "";
const HOST =
  (import.meta.env["VITE_POSTHOG_HOST"] as string | undefined)?.trim() ||
  "https://eu.i.posthog.com";

export const posthogEnabled = () => KEY !== "";

export function startPostHog() {
  if (!posthogEnabled() || typeof window === "undefined") return;
  const w = window as unknown as {
    posthog?: unknown;
    requestIdleCallback?: (cb: () => void) => void;
  };
  // Already there (the e2e tests put a stand-in on the page): leave it.
  if (w.posthog) return;

  const load = () => {
    if (w.posthog) return;
    // Keeps the calls until the library loads, takes its place and makes them.
    w.posthog = posthogStub(KEY, {
      api_host: HOST,
      persistence: "localStorage",
      autocapture: false,
      capture_pageview: "history_change",
      capture_pageleave: true,
      disable_session_recording: true,
      respect_dnt: true,
      before_send: withCleanUrls,
      advanced_disable_flags: true,
    });

    const script = document.createElement("script");
    script.async = true;
    script.src = `${HOST.replace(/\/+$/, "")}/static/array.js`;
    script.crossOrigin = "anonymous";
    document.head.appendChild(script);
  };

  if (typeof w.requestIdleCallback === "function") w.requestIdleCallback(load);
  else setTimeout(load, 1500);
}
