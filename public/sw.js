/*
 * Tourricon service worker (docs/app-shell.md, «Установленный режим»).
 *
 * Caches only the app shell and static files:
 *   - the offline screen, the manifest and the icons (precached);
 *   - built files under /assets/ (their names change with their content).
 * Never touches other origins (Supabase API, auth, storage, fonts,
 * analytics), the Supabase-like paths of this origin, or non-GET requests.
 * Pages (HTML) always come from the network — they carry the signed-in
 * person's data; offline, the «Нет соединения» screen is shown instead.
 *
 * Registered as /sw.js?v=<build>: a new build is a new worker, which takes
 * over at once (the page that registered it is already the new build).
 */

const VERSION = new URL(self.location.href).searchParams.get("v") || "dev";
const SHELL_CACHE = `tourricon-shell-${VERSION}`;
const ASSETS_CACHE = "tourricon-assets";
const ASSETS_LIMIT = 300;
const OFFLINE_URL = "/offline.html";
const SHELL = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
];
// Same-origin paths that must never be cached (API-like, auth, uploads), and
// what search engines read: robots.txt and the sitemaps (docs/seo.md).
const NEVER =
  /^\/(auth|rest|storage|functions|realtime|graphql|api|~oauth|_server|_serverFn)(\/|$)|^\/(robots\.txt|sitemap[\w-]*\.xml)$/;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("tourricon-shell-") && name !== SHELL_CACHE)
          .map((name) => caches.delete(name)),
      );
      // Keep the built files of recent builds (an open page may still need its
      // chunks), but not forever.
      const assets = await caches.open(ASSETS_CACHE);
      const keys = await assets.keys();
      await Promise.all(
        keys.slice(0, Math.max(0, keys.length - ASSETS_LIMIT)).map((k) => assets.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (NEVER.test(url.pathname)) return;

  if (request.mode === "navigate") {
    event.respondWith(pageOrOffline(request));
    return;
  }
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(cacheFirst(request, ASSETS_CACHE));
    return;
  }
  if (SHELL.includes(url.pathname)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
  }
});

/** Pages: always the network; offline — the «Нет соединения» screen. */
async function pageOrOffline(request) {
  try {
    return await fetch(request);
  } catch {
    const offline = await caches.match(OFFLINE_URL);
    return (
      offline || new Response("Offline", { status: 503, headers: { "content-type": "text/plain" } })
    );
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === "basic") cache.put(request, response.clone());
  return response;
}
