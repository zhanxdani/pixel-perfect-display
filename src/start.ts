import { createStart, createCsrfMiddleware, createMiddleware } from "@tanstack/react-start";
import { getRequestHeader, setCookie } from "@tanstack/react-start/server";

import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";
import { BUCKET_COOKIE, BUCKET_MAX_AGE, bucketFromCookie, newBucket } from "@/lib/bucket";

const errorMiddleware = createMiddleware().server(async ({ next, request }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error(error);
    // The error log (docs/errors.md): loaded here, so the browser's bundle
    // never sees the service client; the answer does not wait for the write.
    const write = import("./lib/errorReport.server")
      .then(({ reportServerError }) => reportServerError(error, request))
      .catch(() => {});
    // The Worker's waitUntil, which src/server.ts keeps on the request.
    (request as Request & { waitUntil?: (p: Promise<unknown>) => void }).waitUntil?.(write);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

/**
 * The visitor's bucket for flags rolled out to a share of visitors
 * (src/lib/bucket.ts, docs/flags.md): a page request without one gets one
 * now, sent back as a cookie with the answer. The page drawn for this request
 * reads it from the answer's Set-Cookie (visitorBucket in src/lib/siteFlags.ts),
 * so the server and the browser decide with the same number from the first
 * page on. Not for server functions: they are no visit.
 */
const bucketMiddleware = createMiddleware().server(async ({ next, request, handlerType }) => {
  if (
    handlerType === "router" &&
    (request.method === "GET" || request.method === "HEAD") &&
    bucketFromCookie(getRequestHeader("cookie")) === null
  ) {
    setCookie(BUCKET_COOKIE, String(newBucket()), {
      path: "/",
      maxAge: BUCKET_MAX_AGE,
      sameSite: "lax",
      secure:
        new URL(request.url).protocol === "https:" ||
        getRequestHeader("x-forwarded-proto") === "https",
    });
  }
  return next();
});

// Start installs this automatically when src/start.ts is absent; defining the
// file opts out, so re-add it explicitly to keep server functions protected
// from cross-site requests.
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [errorMiddleware, csrfMiddleware, bucketMiddleware],
}));
