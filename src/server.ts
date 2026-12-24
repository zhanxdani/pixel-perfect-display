import "./lib/error-capture";
import "./i18n/all";

import { AsyncLocalStorage } from "node:async_hooks";

import languageFiles from "virtual:language-files";

import { langFromPath } from "./i18n";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage, renderMaintenancePage } from "./lib/error-page";
import { SERVER_ERROR_HOOK } from "./lib/errorReport";
import { reportServerError, waitUntilOf, type WaitUntil } from "./lib/errorReport.server";
import {
  COUNTRY_HEADER,
  DUPLICATE_HOSTS,
  PRODUCTION_HOST,
  PRODUCTION_ORIGIN,
  requestHost,
} from "./lib/site";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

/**
 * The request being rendered, for errors that never reach a catch here: a
 * loader or a component that throws is drawn with PageError (500), which
 * passes the error to reportError → SERVER_ERROR_HOOK → the error log
 * (docs/errors.md) with this request's path and waitUntil.
 */
const rendering = new AsyncLocalStorage<{ request: Request; waitUntil: WaitUntil | undefined }>();
(globalThis as Record<symbol, unknown>)[SERVER_ERROR_HOOK] = (error: unknown) => {
  const scope = rendering.getStore();
  if (scope) void reportServerError(error, scope.request, scope.waitUntil);
};

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(
  response: Response,
  request: Request,
  waitUntil: WaitUntil | undefined,
): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  const error = consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`);
  console.error(error);
  // The error log (docs/errors.md); the answer does not wait for it.
  void reportServerError(error, request, waitUntil);
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/**
 * One host and one URL per page (docs/seo.md, «Один адрес»): the
 * production site's other names go to https://tourricon.com, and a path
 * with a trailing slash to the one without (the home page aside); both
 * 301, the query string kept. Preview addresses and localhost stay as they are.
 */
function canonicalRedirect(request: Request, host: string): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, "") || "/" : "/";
  if (DUPLICATE_HOSTS.includes(host)) {
    return Response.redirect(`${PRODUCTION_ORIGIN}${path}${url.search}`, 301);
  }
  if (path !== url.pathname) {
    // Relative: the proxy in front may know the scheme and host better than request.url.
    return new Response(null, { status: 301, headers: { location: `${path}${url.search}` } });
  }
  return null;
}

/**
 * Maintenance (docs/deploy.md, «Режим обслуживания»): with MAINTENANCE=on
 * every request gets 503 and a «we are updating» page in the language of the
 * address; nothing reaches the app or the database. Search engines read 503
 * with Retry-After as «come back later» and keep the pages. The hosting's own
 * *.workers.dev address stays open, so the site can be checked before the
 * flag is taken off: it is told by the real address of the request, which a
 * visitor cannot set, not by X-Forwarded-Host.
 */
function maintenanceResponse(request: Request): Response | null {
  if (process.env["MAINTENANCE"]?.trim().toLowerCase() !== "on") return null;
  const url = new URL(request.url);
  if (url.hostname.endsWith(".workers.dev")) return null;
  const lang = /^\/en(\/|$)/.test(url.pathname)
    ? "en"
    : /^\/ky(\/|$)/.test(url.pathname)
      ? "ky"
      : "ru";
  return new Response(renderMaintenancePage(lang), {
    status: 503,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "retry-after": "1800",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

/**
 * IndexNow (Yandex, Bing; docs/seo.md): the key file /<INDEXNOW_KEY>.txt
 * that proves the pings come from the site's owner. Nothing when unset.
 */
function indexNowKeyFile(request: Request): Response | null {
  const key = process.env["INDEXNOW_KEY"]?.trim();
  if (!key || !/^[A-Za-z0-9-]{8,128}$/.test(key)) return null;
  if (new URL(request.url).pathname !== `/${key}.txt`) return null;
  return new Response(key, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}

/**
 * How long the server took (docs/seo.md, «Ответ сервера»), in the browser's
 * Network → Timing: `boot` — loading the app's server code, only on the first
 * request of a fresh server process; `app` — the whole page until its first
 * byte (the loaders' reads included).
 */
function serverTiming(bootMs: number | null, appMs: number): string {
  return [...(bootMs === null ? [] : [`boot;dur=${bootMs}`]), `app;dur=${appMs}`].join(", ");
}

/**
 * Who may put the site in a frame. The production site: only Telegram's own
 * web client, which shows a Mini App in a frame (docs/telegram-mini-app.md;
 * the phone and desktop apps use their own window, not a frame). Nobody
 * else: the cabinets act in one click, so a page under a foreign overlay is
 * clickjacking. The admin panel is in no frame at all, Telegram's included:
 * it is not what the Mini App is for. Previews and localhost: the page
 * itself and Telegram's web client, so the Mini App can be tried on a preview
 * address before a release.
 */
const FRAME_ANCESTORS_PRODUCTION = "https://web.telegram.org";
const FRAME_ANCESTORS_ADMIN = "'none'";
const isAdminPath = (pathname: string) => /^\/admin(\/|$)/.test(pathname);
const FRAME_ANCESTORS_PREVIEW = "'self' https://web.telegram.org";

/**
 * The texts of the page's language are a file of their own, which the page
 * asks for only once its first script runs (src/router.tsx): the header has
 * the browser download it together with that script.
 */
function languagePreload(pathname: string): string | null {
  const file = languageFiles[langFromPath(pathname)];
  return file ? `<${file}>; rel=modulepreload; as=script; crossorigin` : null;
}

/**
 * Response headers every page gets. Not on tourricon.com (previews,
 * localhost): X-Robots-Tag noindex, so a preview never competes with the
 * site. HTML is never cached by the edge: pages are rendered per request.
 * Security headers (docs/seo.md, «Один адрес»): the frame rule above; the
 * content type is final; the referrer stays on the site's own origin for
 * other sites; the production site is HTTPS-only for a year, subdomains too.
 */
function withSiteHeaders(
  response: Response,
  host: string,
  pathname: string,
  timing?: string,
): Response {
  const headers = new Headers(response.headers);
  const production = host === PRODUCTION_HOST;
  const admin = production && isAdminPath(pathname);
  if (timing) headers.append("server-timing", timing);
  if (!production) headers.set("x-robots-tag", "noindex, nofollow");
  if ((headers.get("content-type") ?? "").includes("text/html")) {
    if (!headers.has("cache-control")) headers.set("cache-control", "private, no-cache");
    const preload = languagePreload(pathname);
    if (preload) headers.append("link", preload);
  }
  headers.set(
    "content-security-policy",
    `frame-ancestors ${
      admin
        ? FRAME_ANCESTORS_ADMIN
        : production
          ? FRAME_ANCESTORS_PRODUCTION
          : FRAME_ANCESTORS_PREVIEW
    }`,
  );
  // X-Frame-Options can only say «nobody» or «the site itself», so it is sent
  // only where the answer is «nobody»; elsewhere frame-ancestors is the rule
  // (every current browser follows it).
  if (admin) headers.set("x-frame-options", "DENY");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  if (production) headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * The visitor's country for the currency the prices are estimated in until
 * they pick one (src/lib/currency.ts): Cloudflare sends CF-IPCountry when IP
 * geolocation is on; request.cf.country is there either way, so a page
 * request without the header gets it from there.
 */
function withCountry(request: Request): Request {
  if (request.method !== "GET" && request.method !== "HEAD") return request;
  const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  if (typeof country !== "string" || request.headers.has(COUNTRY_HEADER)) return request;
  const headers = new Headers(request.headers);
  headers.set(COUNTRY_HEADER, country);
  return new Request(request, { headers });
}

export default {
  async fetch(incoming: Request, env: unknown, ctx: unknown) {
    const waitUntil = waitUntilOf(incoming, ctx);
    const request = withCountry(incoming);
    // errorMiddleware (src/start.ts) gets this request: it keeps the Worker's
    // waitUntil that nitro put on the original one.
    if (request !== incoming && waitUntil) Object.assign(request, { waitUntil });
    const host = requestHost(new URL(request.url), request.headers.get("x-forwarded-host"));
    const redirect = canonicalRedirect(request, host);
    if (redirect) return redirect;
    const maintenance = maintenanceResponse(request);
    if (maintenance) return maintenance;
    const keyFile = indexNowKeyFile(request);
    if (keyFile) return keyFile;
    try {
      const started = Date.now();
      const cold = !serverEntryPromise;
      const handler = await getServerEntry();
      const booted = Date.now();
      const response = await rendering.run({ request, waitUntil }, () =>
        handler.fetch(request, env, ctx),
      );
      const timing = serverTiming(cold ? booted - started : null, Date.now() - started);
      return withSiteHeaders(
        await normalizeCatastrophicSsrResponse(response, request, waitUntil),
        host,
        new URL(request.url).pathname,
        timing,
      );
    } catch (error) {
      console.error(error);
      void reportServerError(error, request, waitUntil);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
