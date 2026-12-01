#!/usr/bin/env node
// Smoke test of a running site (docs/deploy.md, «Smoke-тест и откат»), from
// the outside, as a visitor sees it. The Deploy workflow runs it on
// https://tourricon.com right after `wrangler deploy` and rolls the worker
// back when it fails. No dependencies: Node 20+ (fetch).
//
//   node scripts/smoke.mjs <base-url>
//
// Environment:
//   EXPECTED_RELEASE  the release /api/health must report (the first seven
//                     characters of the commit); unset: any release
//   SMOKE_RELEASE_WAIT_MS  how long to wait for EXPECTED_RELEASE before the
//                     rounds (default 90000): after `wrangler deploy` the
//                     version before it may answer for tens of seconds, with
//                     a missed or non-JSON answer now and then, and that is
//                     not a broken build
//   SMOKE_RELEASE_STABLE  how many looks in a row must report EXPECTED_RELEASE
//                     before the rounds start (default 5, 3 s apart): while
//                     versions switch, the new one and the old one take turns
//   SMOKE_ATTEMPTS    how many rounds before giving up (default 2)
//   SMOKE_PAUSE_MS    the pause between rounds (default 10000: a deploy takes
//                     a few seconds to reach every data centre)
//   SMOKE_TIMEOUT_MS  the time one request may take (default 15000)
//   GITHUB_STEP_SUMMARY  when set (GitHub Actions), the result is appended to it
//
// Exit code: 0 — passed (or the site is in maintenance and cannot be checked),
// 1 — failed, 2 — wrong arguments.

import { appendFileSync } from "node:fs";

const PRODUCTION_HOST = "tourricon.com";
const PAGES = ["/", "/tours", "/en", "/ky"];
const TOURS_SITEMAP = "/sitemap-tours.xml";
const USER_AGENT = "Tourricon-smoke/1.0 (+https://tourricon.com)";

// The pages the site shows instead of the one asked for: src/lib/error-page.ts
// (renderErrorPage: the server could not render) and the root route's error
// screen (src/routes/__root.tsx, common.pageError.title in ru / en / ky).
const ERROR_MARKERS = [
  { name: "error page (src/lib/error-page.ts)", re: /<title>This page didn't load<\/title>/ },
  {
    name: "error screen (common.pageError)",
    re: /<h1[^>]*>\s*(Страница не загрузилась|The page didn(?:'|&#x27;|&#39;)t load|Бет жүктөлгөн жок)\s*<\/h1>/,
  },
];
// The maintenance page (renderMaintenancePage, MAINTENANCE=on): 503 with Retry-After.
const MAINTENANCE_RE = /<h1>(Обновляем сайт|We're updating the site|Сайт жаңыланууда)<\/h1>/;

function usage() {
  console.error("Usage: node scripts/smoke.mjs <base-url>   (e.g. https://tourricon.com)");
  process.exit(2);
}

const arg = process.argv[2];
if (!arg) usage();
let base;
try {
  base = new URL(arg);
} catch {
  usage();
}
if (base.protocol !== "http:" && base.protocol !== "https:") usage();
const origin = base.origin;
const production = base.hostname === PRODUCTION_HOST;
const expectedRelease = (process.env["EXPECTED_RELEASE"] ?? "").trim();
const attempts = Math.max(1, Number(process.env["SMOKE_ATTEMPTS"] ?? 2) || 2);
const pauseMs = Math.max(0, Number(process.env["SMOKE_PAUSE_MS"] ?? 10_000));
const timeoutMs = Math.max(1000, Number(process.env["SMOKE_TIMEOUT_MS"] ?? 15_000) || 15_000);
const releaseWaitMs = Math.max(0, Number(process.env["SMOKE_RELEASE_WAIT_MS"] ?? 90_000));
const releaseStable = Math.max(1, Number(process.env["SMOKE_RELEASE_STABLE"] ?? 5) || 5);
/** Between two looks at /api/health while the release is awaited. */
const RELEASE_POLL_MS = 3000;

/** One request; never throws: a network error comes back as `error`. */
async function get(path) {
  const url = `${origin}${path}`;
  try {
    const res = await fetch(url, {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT, "cache-control": "no-cache" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { url, res, body: await res.text() };
  } catch (e) {
    const cause = e?.cause?.code ?? e?.cause?.message ?? e?.name ?? "";
    return { url, error: `no answer (${[e?.message, cause].filter(Boolean).join(": ")})` };
  }
}

const statusLine = (r) =>
  r.res.status >= 300 && r.res.status < 400
    ? `${r.res.status} → ${r.res.headers.get("location") ?? "?"}`
    : String(r.res.status);

/** A page: 200, HTML, not an error screen. */
function checkPage(r) {
  if (r.error) return r.error;
  if (r.res.status !== 200) return `status ${statusLine(r)}, expected 200`;
  if (!(r.res.headers.get("content-type") ?? "").includes("text/html")) {
    return `content-type ${r.res.headers.get("content-type")}, expected text/html`;
  }
  const marker = ERROR_MARKERS.find((m) => m.re.test(r.body));
  if (marker) return `shows the ${marker.name}`;
  return null;
}

function parseJson(r) {
  try {
    return JSON.parse(r.body);
  } catch {
    return undefined;
  }
}

/** The security headers every page gets (src/server.ts, withSiteHeaders). */
function checkHeaders(r) {
  if (r.error) return [["headers of /", r.error]];
  const h = r.res.headers;
  const out = [];
  const csp = h.get("content-security-policy") ?? "";
  out.push([
    "content-security-policy: frame-ancestors",
    /frame-ancestors\s/.test(csp) ? null : `missing (got «${csp || "nothing"}»)`,
  ]);
  const nosniff = h.get("x-content-type-options") ?? "";
  out.push([
    "x-content-type-options: nosniff",
    /nosniff/i.test(nosniff) ? null : `missing (got «${nosniff || "nothing"}»)`,
  ]);
  // The app sends HSTS only on the production host (previews and localhost
  // are not HTTPS-only).
  const hsts = h.get("strict-transport-security") ?? "";
  out.push([
    "strict-transport-security",
    !production || /max-age=\d+/.test(hsts) ? null : `missing (got «${hsts || "nothing"}»)`,
    production ? undefined : "not required off tourricon.com",
  ]);
  return out;
}

/** One round of every check: [name, error | null, note?][]. */
async function round() {
  const results = [];
  const home = await get("/");

  // MAINTENANCE=on: nothing reaches the app, so there is nothing to check;
  // the site is checked on its *.workers.dev address before the flag is
  // taken off (docs/deploy.md, «Режим обслуживания»).
  if (
    !home.error &&
    home.res.status === 503 &&
    home.res.headers.has("retry-after") &&
    MAINTENANCE_RE.test(home.body)
  ) {
    return { maintenance: true, results: [["/", null, "maintenance page (MAINTENANCE=on)"]] };
  }

  results.push(["/", checkPage(home)]);
  results.push(...checkHeaders(home));
  for (const path of PAGES.slice(1)) results.push([path, checkPage(await get(path))]);

  // The first tour of the sitemap: a page that reads one tour from the database.
  const map = await get(TOURS_SITEMAP);
  if (map.error) results.push([TOURS_SITEMAP, map.error]);
  else if (map.res.status !== 200) {
    results.push([TOURS_SITEMAP, `status ${statusLine(map)}, expected 200`]);
  } else if (!map.body.includes("<urlset")) {
    results.push([TOURS_SITEMAP, "not a sitemap (no <urlset>)"]);
  } else {
    const loc = /<loc>([^<]+)<\/loc>/.exec(map.body)?.[1];
    if (!loc) results.push(["first tour", null, "the sitemap lists no tours: skipped"]);
    else {
      // <loc> carries the site's public address; the path is asked of the
      // address under test.
      const path = new URL(loc.replace(/&#38;|&amp;/g, "&")).pathname;
      results.push([`first tour ${path}`, checkPage(await get(path))]);
    }
  }

  const health = await get("/api/health");
  results.push([
    "/api/health",
    (() => {
      if (health.error) return health.error;
      const body = parseJson(health);
      if (!body) return `status ${statusLine(health)}, not JSON`;
      if (body.db !== "ok") return `db: ${JSON.stringify(body.db)} (status ${health.res.status})`;
      if (health.res.status !== 200) return `status ${statusLine(health)}, expected 200`;
      if (expectedRelease && body.release !== expectedRelease) {
        return `release ${JSON.stringify(body.release)}, expected ${JSON.stringify(expectedRelease)}`;
      }
      if (!/no-store/.test(health.res.headers.get("cache-control") ?? "")) {
        return "cache-control is not no-store";
      }
      return null;
    })(),
    health.error ? undefined : `release ${parseJson(health)?.release ?? "?"}`,
  ]);

  // /api/rates asks the National Bank on a fresh server: when the bank is
  // down the route answers 502 {"error":"no rates"} — the bank's outage, not
  // the build's, so it does not roll the site back. Any other answer fails.
  const rates = await get("/api/rates");
  const ratesBody = rates.error ? undefined : parseJson(rates);
  if (rates.error) results.push(["/api/rates", rates.error]);
  else if (rates.res.status === 200 && ratesBody && typeof ratesBody === "object") {
    results.push(["/api/rates", null]);
  } else if (rates.res.status === 502 && ratesBody?.error === "no rates") {
    results.push(["/api/rates", null, "the bank does not answer (502 no rates): not the build"]);
  } else {
    results.push(["/api/rates", `status ${statusLine(rates)}${ratesBody ? "" : ", not JSON"}`]);
  }

  return { maintenance: false, results };
}

function summary(lines) {
  const file = process.env["GITHUB_STEP_SUMMARY"];
  if (file) appendFileSync(file, `${lines.join("\n")}\n`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What one look at /api/health saw, while the release is awaited. */
function healthState(health) {
  if (health.error) return { release: undefined, seen: health.error };
  const body = parseJson(health);
  if (!body) return { release: undefined, seen: `status ${statusLine(health)}, not JSON` };
  if (typeof body.release !== "string") {
    return { release: undefined, seen: `status ${statusLine(health)}, no release` };
  }
  return { release: body.release, seen: `release ${JSON.stringify(body.release)}` };
}

/**
 * Waits until /api/health reports the expected release on `releaseStable`
 * looks in a row, for up to SMOKE_RELEASE_WAIT_MS. While Cloudflare switches
 * versions the answers take turns: the version before this deploy, the new
 * one, no answer, an answer that is not JSON, and the version before again.
 * Only a run of the expected release ends the wait early; anything else
 * starts the count again. A site that stays down, in maintenance or on an
 * error page waits out the window, and then the rounds say what is wrong; a
 * deploy that never settles is a failure of the rounds too (they check the
 * release).
 */
async function awaitRelease() {
  if (!expectedRelease) return;
  const until = Date.now() + releaseWaitMs;
  let told = false;
  let lastSeen;
  let inARow = 0;
  for (;;) {
    const { release, seen } = healthState(await get("/api/health"));
    inARow = release === expectedRelease ? inARow + 1 : 0;
    if (inARow >= releaseStable) {
      if (told) {
        console.log(
          `  release ${JSON.stringify(expectedRelease)}: ${releaseStable} answers in a row`,
        );
      }
      return;
    }
    if (!told) {
      console.log(
        release === expectedRelease
          ? `  /api/health reports ${seen}: waiting up to ${releaseWaitMs / 1000} s for ${releaseStable} answers in a row`
          : release === undefined
            ? `  /api/health: ${seen}; waiting up to ${releaseWaitMs / 1000} s for release ${JSON.stringify(expectedRelease)}`
            : `  /api/health still reports ${seen}: waiting up to ${releaseWaitMs / 1000} s`,
      );
      told = true;
    } else if (seen !== lastSeen) {
      console.log(`  /api/health: ${seen}`);
    }
    lastSeen = seen;
    if (Date.now() + RELEASE_POLL_MS > until) {
      console.log(
        `  release ${JSON.stringify(expectedRelease)} did not settle in ${releaseWaitMs / 1000} s (last: ${seen})`,
      );
      return;
    }
    await sleep(RELEASE_POLL_MS);
  }
}

console.log(
  `Smoke test of ${origin}${expectedRelease ? `, expecting release ${expectedRelease}` : ""}`,
);
await awaitRelease();
let last;
for (let i = 1; i <= attempts; i++) {
  last = await round();
  const failed = last.results.filter(([, err]) => err);
  console.log(`\nRound ${i} of ${attempts}:`);
  for (const [name, err, note] of last.results) {
    console.log(`  ${err ? "✗" : "✓"} ${name}${err ? ` — ${err}` : note ? ` (${note})` : ""}`);
  }
  if (!failed.length) break;
  if (i < attempts) {
    console.log(`  ${failed.length} failed; again in ${pauseMs / 1000} s`);
    await sleep(pauseMs);
  }
}

const failed = last.results.filter(([, err]) => err);
const table = [
  "| Проверка | Итог |",
  "| --- | --- |",
  ...last.results.map(
    ([name, err, note]) =>
      `| \`${name}\` | ${(err ? `✗ ${err}` : `✓${note ? ` ${note}` : ""}`).replace(/\|/g, "\\|")} |`,
  ),
];
if (last.maintenance) {
  console.log("\nThe site is in maintenance (MAINTENANCE=on): nothing to check, not a failure.");
  summary([
    `### Smoke-тест ${origin}: пропущен`,
    "",
    "Сайт в режиме обслуживания (`MAINTENANCE=on`), проверять нечего. Проверьте адрес `*.workers.dev` перед тем, как снять флаг.",
    "",
  ]);
  process.exit(0);
}
if (failed.length) {
  if (
    failed.length === last.results.length &&
    failed.every(([, err]) => err.startsWith("no answer"))
  ) {
    console.error(`\nThe site does not answer at ${origin}: is it running, is the address right?`);
  }
  console.error(`\nSmoke test FAILED: ${failed.length} of ${last.results.length} checks.`);
  summary([`### ✗ Smoke-тест ${origin}: не прошёл`, "", ...table, ""]);
  process.exit(1);
}
console.log(`\nSmoke test passed: ${last.results.length} checks.`);
summary([`### ✓ Smoke-тест ${origin}: прошёл`, "", ...table, ""]);
