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
 * over at once (the page that registered it is already the new build). Inside
 * the Android app — with &app=1: pages are left to the web view, so the app
 * learns that one did not load and shows its own «Нет соединения».
 *
 * Browser notifications (docs/push.md): «push» shows what push-notify sent
 * (its title, text and page), «notificationclick» opens that page — in a tab of
 * the site that is already open, else in a new one.
 */

// Raised with every change of this file's behaviour: browsers compare the
// file byte for byte, and the shell cache gets a new name. 2 — notifications,
// 3 — the offline screen kept without the redirect.
const REVISION = 3;
const PARAMS = new URL(self.location.href).searchParams;
const VERSION = PARAMS.get("v") || "dev";
const IN_APP = PARAMS.has("app");
const SHELL_CACHE = `tourricon-shell-${VERSION}-r${REVISION}`;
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
      .then(async (cache) => {
        await cache.addAll(SHELL.filter((path) => path !== OFFLINE_URL));
        await cache.put(OFFLINE_URL, await offlineScreen());
      })
      .then(() => self.skipWaiting()),
  );
});

/**
 * The offline screen as an answer of its own. The live host sends /offline.html
 * on to /offline, and a browser does not show a page from an answer that went
 * through a redirect: instead of the screen came its own «This site can't be
 * reached».
 */
async function offlineScreen() {
  const response = await fetch(OFFLINE_URL);
  if (!response.ok) throw new Error(`${OFFLINE_URL}: ${response.status}`);
  return new Response(await response.blob(), {
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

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
    if (IN_APP) return;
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

/* ---------------- Notifications (docs/push.md) ---------------- */

/** A page of this site: a path that starts with one «/»; anything else — the home page. */
function pagePath(value) {
  return typeof value === "string" && /^\/(?!\/)/.test(value) ? value : "/";
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  const title = typeof message.title === "string" && message.title ? message.title : "Tourricon";
  const tag = typeof message.tag === "string" && message.tag ? message.tag : undefined;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof message.body === "string" ? message.body : "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      // A new message of the same chat replaces the last one, and still rings.
      ...(tag ? { tag, renotify: true } : {}),
      // Only the page: nothing else about the person is kept with the notification.
      data: { path: pagePath(message.path) },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(pagePath(event.notification.data?.path), self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const same = windows.find((w) => w.url === target);
      if (same) return same.focus();
      const site = windows.find((w) => new URL(w.url).origin === self.location.origin);
      if (site) {
        // An open tab of the site goes to the page (navigate needs a tab this worker controls).
        const moved = await site.navigate?.(target).catch(() => null);
        if (moved) return moved.focus();
      }
      return self.clients.openWindow(target);
    })(),
  );
});
