import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { DUPLICATE_HOSTS, PRODUCTION_HOST, PRODUCTION_ORIGIN, requestHost } from "./lib/site";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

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
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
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
 * production site's other names go to https://tourricon.app, and a path
 * with a trailing slash to the one without (the home page aside); both
 * 301, the query string kept. Lovable previews and localhost stay as they are.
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
 * Response headers every page gets. Not on tourricon.app (previews,
 * localhost): X-Robots-Tag noindex, so a preview never competes with the
 * site. HTML is never cached by the edge: pages are rendered per request.
 */
function withSiteHeaders(response: Response, host: string): Response {
  const headers = new Headers(response.headers);
  if (host !== PRODUCTION_HOST) headers.set("x-robots-tag", "noindex, nofollow");
  if ((headers.get("content-type") ?? "").includes("text/html") && !headers.has("cache-control")) {
    headers.set("cache-control", "private, no-cache");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const host = requestHost(new URL(request.url), request.headers.get("x-forwarded-host"));
    const redirect = canonicalRedirect(request, host);
    if (redirect) return redirect;
    const keyFile = indexNowKeyFile(request);
    if (keyFile) return keyFile;
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSiteHeaders(await normalizeCatastrophicSsrResponse(response), host);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
