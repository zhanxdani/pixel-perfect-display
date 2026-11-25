/**
 * The production site and its hosts (docs/seo.md). No imports: src/server.ts
 * reads it before the app is loaded.
 */

/** The one address of the site: canonical, og:url, sitemaps. */
export const PRODUCTION_ORIGIN = "https://tourricon.com";
export const PRODUCTION_HOST = "tourricon.com";

/**
 * Other names of the production site, tourricon.app (its address until
 * November 2026) among them: src/server.ts sends them to PRODUCTION_ORIGIN
 * (301). All of them are custom domains of the same Worker, so no redirect
 * is set up at the hosting.
 */
export const DUPLICATE_HOSTS: readonly string[] = [
  "www.tourricon.com",
  "tourricon.app",
  "www.tourricon.app",
];

/** The production site under any of its names (not a preview address, not localhost). */
export const isProductionHost = (host: string) =>
  host === PRODUCTION_HOST || DUPLICATE_HOSTS.includes(host);

/**
 * The host a request was made to: X-Forwarded-Host when a proxy in front of
 * the app sets it, otherwise the request's own; lower case, without the port.
 */
export function requestHost(url: URL, forwardedHost: string | null): string {
  const host = forwardedHost?.split(",")[0]?.trim() || url.host;
  return host.toLowerCase().replace(/:\d+$/, "");
}

/**
 * The request header with the visitor's country, for the currency of the
 * estimated prices (src/lib/currency.ts). Cloudflare sets it; src/server.ts
 * fills it from request.cf when it is missing.
 */
export const COUNTRY_HEADER = "cf-ipcountry";
