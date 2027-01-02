/**
 * The site's error log (docs/errors.md): an error in a visitor's browser is
 * written to app_errors through report_client_error, the server's through
 * report_server_error (src/lib/errorReport.server.ts). Nothing leaves for an
 * outside service: the code is proprietary (AGENTS.md).
 *
 * Before a report leaves the browser: the path loses its query string and
 * hash, and whatever looks like a token in the message or the stack becomes
 * «[token]» (the database cleans the same way once more). Not reported: a tab
 * left over from an older build (isStaleBuildError — it reloads; the file
 * missing after the reload too is a fault of the site, `lasting`), errors while
 * the device is offline, cancelled requests (AbortError), errors from browser
 * extensions (a stack with no frame from this site). At most 10 reports per
 * tab; the same error object once.
 *
 * This file is light on purpose: src/server.ts loads it before the app. The
 * database client is loaded only when a report is sent.
 */

import { RELEASE } from "@/lib/release";
import { isStaleBuildError, loadOptional } from "@/lib/staleBuild";

export type ErrorSource = "client" | "ssr" | "edge";

/**
 * Where reportError sends an error on the server: src/server.ts puts a
 * function here that writes it as «ssr» for the request being rendered (a page
 * drawn with ErrorComponent never reaches the server's catch blocks).
 */
export const SERVER_ERROR_HOOK = Symbol.for("tourricon.server-error-hook");

/** The build the error came from (src/lib/release.ts): the commit's first 7 characters, «dev» locally. */
export { RELEASE };

const MESSAGE_LIMIT = 500;
const STACK_LIMIT = 4000;
const USER_AGENT_LIMIT = 300;
const PATH_LIMIT = 500;

/**
 * What looks like a secret, replaced by «[token]»: a JWT (eyJ…), a Supabase
 * key (sb_…), a long hex string, a long base64/base64url string with letters
 * and digits. The same rules as public._app_error_scrub in
 * supabase/migrations/20261129210000_cc_app_errors.sql.
 */
const SECRETS: RegExp[] = [
  /eyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+){0,2}/g,
  /sb_[A-Za-z0-9_-]{8,}/g,
  /[0-9a-fA-F]{32,}/g,
  /(?=[A-Za-z0-9+_-]*[0-9])(?=[A-Za-z0-9+_-]*[A-Za-z])[A-Za-z0-9+_-]{40,}={0,2}/g,
];

export function scrubSecrets(text: string): string {
  return SECRETS.reduce((out, re) => out.replace(re, "[token]"), text);
}

/** The path alone: no query string, no hash. */
export function stripQuery(path: string): string {
  return (path.split(/[?#]/, 1)[0] ?? "").slice(0, PATH_LIMIT);
}

/** The parts of a thrown value a report keeps. */
export type ErrorParts = { name: string; message: string; stack: string };

export function errorParts(error: unknown): ErrorParts {
  if (error instanceof Error) {
    return { name: error.name || "Error", message: error.message, stack: error.stack ?? "" };
  }
  if (error != null && typeof error === "object") {
    const { name, message, stack, code } = error as Record<string, unknown>;
    const text = typeof message === "string" ? message : safeStringify(error);
    return {
      name: typeof name === "string" && name ? name : typeof code === "string" ? code : "Error",
      message: text,
      stack: typeof stack === "string" ? stack : "",
    };
  }
  return { name: "Error", message: typeof error === "string" ? error : String(error), stack: "" };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

/** React's words around an error it drew the page again after: in a build and in development. */
const REACT_WRAPPER = /Minified React error #(?:422|423|520)\b|but React was able to recover/;

/**
 * What happened: React reports an error it recovered from in words of its own
 * (#422, #423, #520) and keeps the error itself as the cause.
 */
function reasonOf(error: unknown): unknown {
  // A refusal of the database is a plain object, not an Error (src/lib/rpc.ts).
  return error instanceof Error &&
    error.cause != null &&
    typeof error.cause === "object" &&
    REACT_WRAPPER.test(error.message)
    ? error.cause
    : error;
}

/** A line of a stack that is a frame: «    at f (url:1:2)» (Chrome) or «f@url:1:2» (Firefox, Safari). */
const FRAME = /^\s*at\s|@.*:\d+(?::\d+)?\)?$/;

export function stackFrames(stack: string): string[] {
  return stack
    .split("\n")
    .slice(0, 50)
    .filter((line) => FRAME.test(line));
}

/** A frame without its column and the query of its file: the same code in every tab. */
function normalizeFrame(frame: string): string {
  return frame
    .trim()
    .replace(/\?[^:)\s]*/g, "")
    .replace(/:(\d+):\d+(\)?)$/, ":$1$2");
}

/** cyrb53: a short stable hash, the same in the browser and on the server. */
function hash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/**
 * Groups the same error: the source, the error's name, the first line of its
 * message and its first frame without the column.
 */
export function errorFingerprint(source: ErrorSource, parts: ErrorParts): string {
  const firstLine = scrubSecrets(parts.message.split("\n", 1)[0] ?? "");
  const frame = normalizeFrame(stackFrames(parts.stack)[0] ?? "");
  return hash([source, parts.name, firstLine, frame].join("|"));
}

/** The fields of report_client_error / report_server_error, cleaned and clipped. */
export type ErrorReport = {
  fingerprint: string;
  message: string;
  stack: string;
  path: string;
  release: string;
  lang: string;
  userAgent: string;
};

export function buildReport(
  source: ErrorSource,
  parts: ErrorParts,
  where: { path: string; lang?: string; userAgent?: string },
): ErrorReport {
  const message = parts.message.startsWith(parts.name)
    ? parts.message
    : `${parts.name}: ${parts.message}`;
  return {
    fingerprint: errorFingerprint(source, parts),
    message: scrubSecrets(message).slice(0, MESSAGE_LIMIT),
    stack: scrubSecrets(parts.stack).slice(0, STACK_LIMIT),
    path: stripQuery(where.path),
    release: RELEASE,
    lang: (where.lang ?? "").slice(0, 8),
    userAgent: (where.userAgent ?? "").slice(0, USER_AGENT_LIMIT),
  };
}

// ---------- the browser ----------

const TAB_LIMIT = 10;
const COUNT_KEY = "tourricon:error-reports";
let sentInPage = 0;
const reported = new WeakSet<object>();

const EXTENSION = /(?:chrome|moz|safari|safari-web|ms-browser)-extension:\/\//;

/** Why a browser error is not reported, or null — it is. */
export function skipReason(
  error: unknown,
  parts: ErrorParts,
  origin: string,
  lasting = false,
): string | null {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "offline";
  if (!lasting && isStaleBuildError(error)) return "stale build";
  if (parts.name === "AbortError" || /\bAbortError\b/.test(parts.message)) return "aborted";
  // A script of another origin: the browser hides everything but this.
  if (/^Script error\.?$/.test(parts.message.trim()) && !parts.stack) return "foreign script";
  const frames = stackFrames(parts.stack);
  if (frames.some((f) => EXTENSION.test(f))) return "extension";
  if (frames.length > 0 && !frames.some((f) => f.includes(origin))) return "foreign stack";
  return null;
}

/** One more report from this tab, or false — the tab has sent its 10. */
function takeSlot(): boolean {
  let count = sentInPage;
  try {
    count = Math.max(count, Number(window.sessionStorage.getItem(COUNT_KEY) ?? 0) || 0);
  } catch {
    // No session storage: the page's own count.
  }
  if (count >= TAB_LIMIT) return false;
  sentInPage = count + 1;
  try {
    window.sessionStorage.setItem(COUNT_KEY, String(sentInPage));
  } catch {
    // The page's own count is kept.
  }
  return true;
}

/**
 * Reports an error from the browser (on the server: to SERVER_ERROR_HOOK).
 * Never throws and never waits: a failed report is dropped. An error wrapped
 * by React is reported as its cause, once with the error itself. `context.path`
 * replaces the page's path; `context.lasting` — the page was already taken anew
 * for this file, and it still does not come: not an old build.
 */
export function reportError(
  thrown: unknown,
  context: { path?: string; lasting?: boolean } = {},
): void {
  try {
    const error = reasonOf(thrown);
    if (typeof window === "undefined") {
      const hook = (globalThis as Record<symbol, unknown>)[SERVER_ERROR_HOOK];
      if (typeof hook === "function") (hook as (error: unknown) => void)(error);
      return;
    }
    const parts = errorParts(error);
    if (skipReason(error, parts, window.location.origin, context.lasting)) return;
    if (error != null && typeof error === "object") {
      if (reported.has(error)) return;
      reported.add(error);
    }
    if (!takeSlot()) return;
    const report = buildReport("client", parts, {
      path: context.path ?? window.location.pathname,
      lang: document.documentElement.lang,
      userAgent: navigator.userAgent,
    });
    void send(report).catch(() => {});
  } catch {
    // Reporting must never break the page.
  }
}

async function send(report: ErrorReport): Promise<void> {
  const { rpc } = await loadOptional(() => import("@/lib/rpc"));
  await rpc<null>("report_client_error", {
    p_fingerprint: report.fingerprint,
    p_message: report.message,
    p_stack: report.stack || null,
    p_path: report.path || null,
    p_release: report.release,
    p_lang: report.lang || null,
    p_user_agent: report.userAgent || null,
  });
}

let started = false;

/**
 * The page's uncaught errors and unhandled rejections go to reportError; once
 * per page. getRouter() calls it (src/router.tsx): before hydration, so that
 * React's report of a hydration mismatch — an «error» event on window, sent
 * before the page's effects run — is heard.
 */
export function startErrorReports(): () => void {
  if (typeof window === "undefined" || started) return () => {};
  started = true;
  const onError = (event: ErrorEvent) => reportError(event.error ?? event.message);
  const onRejection = (event: PromiseRejectionEvent) => reportError(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    started = false;
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
