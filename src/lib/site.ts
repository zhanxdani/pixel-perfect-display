/**
 * The production site and its hosts (docs/seo.md). No imports: src/server.ts
 * reads it before the app is loaded.
 */

/** The one address of the site: canonical, og:url, sitemaps. */
export const PRODUCTION_ORIGIN = "https://tourricon.app";
export const PRODUCTION_HOST = "tourricon.app";

/** Other hosts serving the production site: src/server.ts sends them to PRODUCTION_ORIGIN (301). */
export const DUPLICATE_HOSTS: readonly string[] = ["www.tourricon.app", "tourricon.lovable.app"];

/** The production site under any of its names (not a Lovable preview, not localhost). */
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
