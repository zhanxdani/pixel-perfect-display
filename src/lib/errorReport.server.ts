/**
 * The server's half of the error log (docs/errors.md): an error of the page
 * rendering (src/server.ts, errorMiddleware in src/start.ts) is written to
 * app_errors through report_server_error with the service client. The answer
 * to the visitor does not wait for it: the write runs under the Worker's
 * waitUntil when there is one, otherwise nobody awaits it (the promise it
 * returns never rejects). Without
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY nothing is written.
 */

import { describeError } from "@/lib/error-capture";
import { buildReport, errorParts, scrubSecrets, type ErrorSource } from "@/lib/errorReport";

export type WaitUntil = (promise: Promise<unknown>) => void;

/** The Worker's waitUntil: from its context, or from the request nitro marked with it. */
export function waitUntilOf(request: Request, ctx?: unknown): WaitUntil | undefined {
  const fromCtx = (ctx as { waitUntil?: unknown } | null | undefined)?.waitUntil;
  if (typeof fromCtx === "function") return (fromCtx as WaitUntil).bind(ctx);
  const fromRequest = (request as Request & { waitUntil?: unknown }).waitUntil;
  if (typeof fromRequest === "function") return fromRequest as WaitUntil;
  return undefined;
}

/** The page's language from its address (/en…, /ky…; Russian otherwise). */
function langOf(pathname: string): string {
  return /^\/en(\/|$)/.test(pathname) ? "en" : /^\/ky(\/|$)/.test(pathname) ? "ky" : "ru";
}

function rootCause(error: unknown): unknown {
  let current = error;
  for (let depth = 0; depth < 5; depth++) {
    const cause = current instanceof Error ? current.cause : undefined;
    if (cause == null) break;
    current = cause;
  }
  return current;
}

const reported = new WeakSet<object>();

export function reportServerError(
  error: unknown,
  request: Request,
  waitUntil?: WaitUntil,
  source: ErrorSource = "ssr",
): Promise<void> {
  try {
    if (!process.env["SUPABASE_URL"] || !process.env["SUPABASE_SERVICE_ROLE_KEY"]) {
      return Promise.resolve();
    }
    // The same error once (ErrorComponent may draw more than once).
    if (error != null && typeof error === "object") {
      if (reported.has(error)) return Promise.resolve();
      reported.add(error);
    }
    const { pathname } = new URL(request.url);
    // h3 wraps the real error in its own HTTPError: the message and the
    // fingerprint are the innermost cause's, the stack is the whole chain.
    const report = buildReport(source, errorParts(rootCause(error)), {
      path: pathname,
      lang: langOf(pathname),
      userAgent: request.headers.get("user-agent") ?? "",
    });
    report.stack = scrubSecrets(describeError(error)).slice(0, 4000);
    const write = (async () => {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.rpc("report_server_error", {
        p_source: source,
        p_fingerprint: report.fingerprint,
        p_message: report.message,
        p_stack: report.stack,
        p_path: report.path,
        p_release: report.release,
        p_lang: report.lang,
        p_user_agent: report.userAgent,
      });
    })().catch(() => {});
    waitUntil?.(write);
    return write;
  } catch {
    // The log must never break the error page.
    return Promise.resolve();
  }
}
