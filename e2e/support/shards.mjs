#!/usr/bin/env node
// The parts of an e2e run in «Checks» and in «Full run» (e2e/README.md, «В
// Checks»): every spec file of the run goes to exactly one part, and the parts
// take about the same time. Playwright's own --shard cuts by the number of
// tests; here each file weighs what it took last time (shard-times.json,
// seconds) and the heaviest go first to the lightest part. A file that is not
// in shard-times.json yet weighs the median.
//
//   node support/shards.mjs --matrix [--budget 600] [--max 4] < spec names
//                                        the parts of these specs (none given:
//                                        of the whole suite) as the matrix of a
//                                        workflow: as many parts as keep each
//                                        within the budget of seconds
//   node support/shards.mjs 3/8         the files of part 3 of 8 of the whole
//                                        suite, one per line
//   node support/shards.mjs --update <log>…
//                                        shard-times.json from the output of
//                                        run.sh (the logs of the e2e jobs of a
//                                        run of the whole suite)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const E2E = join(dirname(fileURLToPath(import.meta.url)), "..");
const TIMES = join(E2E, "shard-times.json");

/** Every spec file of the suite, relative to e2e/, as Playwright finds them. */
export function specFiles(dir = E2E) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".spec.ts")) out.push(relative(dir, p).split("\\").join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

/** What a file weighs: its time, or the median of the known times. */
function weigher(files, times) {
  const known = Object.values(times).filter((t) => typeof t === "number");
  const sorted = [...known].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 30;
  return (f) => (typeof times[f] === "number" ? times[f] : median);
}

/**
 * The files cut into `of` parts: the heaviest file first, each to the part
 * with the least time so far (ties: the lower part, then the name), so the
 * same files and times always give the same parts.
 */
export function plan(files, times, of) {
  const weight = weigher(files, times);
  const parts = Array.from({ length: of }, () => ({ files: [], time: 0 }));
  const order = [...files].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b));
  for (const f of order) {
    let best = parts[0];
    for (const p of parts) if (p.time < best.time) best = p;
    best.files.push(f);
    best.time += weight(f);
  }
  return parts.map((p) => ({ files: p.files.sort(), time: Math.round(p.time) }));
}

/**
 * As many parts as keep each within `budget` seconds, `max` at most: a part
 * pays for its own start (the packages, the browser, the build of the site),
 * so two specs do not get a machine each.
 */
export function partsFor(files, times, budget, max) {
  const weight = weigher(files, times);
  const total = files.reduce((sum, f) => sum + weight(f), 0);
  return Math.min(max, files.length, Math.max(1, Math.ceil(total / budget)));
}

/** The matrix of a workflow: [{ part, of, files: "a.spec.ts b.spec.ts", seconds }]. */
export function matrix(files, times, budget, max) {
  if (!files.length) return [];
  const of = partsFor(files, times, budget, max);
  return plan(files, times, of).map((p, i) => ({
    part: i + 1,
    of,
    files: p.files.join(" "),
    seconds: p.time,
  }));
}

/**
 * Seconds per spec file from the output of run.sh. Its own line for a file,
 * «= shop.spec.ts: passed in 34.5 s», is the whole of it — the new stand and
 * the start of Playwright too; an output without these lines (one Playwright
 * for every file) gives the sum of the tests: «✓ 12 [chromium] › a.spec.ts:7:1
 * › … (12.3s)».
 */
export function timesFromLog(text) {
  const whole = {};
  const tests = {};
  const file = /= ([^:\s]+\.spec\.ts): (?:passed|failed)[^\n]*? in ([\d.]+) s\s*$/;
  const line = /\[[\w-]+\] › ([^:\s]+\.spec\.ts):\d+:\d+ › .* \(([\d.]+)(ms|s|m)\)\s*$/;
  for (const l of text.split("\n")) {
    const w = file.exec(l);
    if (w) {
      whole[w[1]] = Number(w[2]);
      continue;
    }
    const m = line.exec(l);
    if (!m) continue;
    const t = Number(m[2]) * (m[3] === "ms" ? 0.001 : m[3] === "m" ? 60 : 1);
    tests[m[1]] = (tests[m[1]] ?? 0) + t;
  }
  return Object.keys(whole).length ? whole : tests;
}

function main(args) {
  const opt = (name, fallback) =>
    args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback;
  if (args[0] === "--update") {
    const times = {};
    for (const f of args.slice(1)) Object.assign(times, timesFromLog(readFileSync(f, "utf8")));
    const files = new Set(specFiles());
    const out = Object.fromEntries(
      Object.entries(times)
        .filter(([f]) => files.has(f))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([f, t]) => [f, Math.round(t * 10) / 10]),
    );
    writeFileSync(TIMES, `${JSON.stringify(out, null, 2)}\n`);
    console.log(`${Object.keys(out).length} of ${files.size} spec files in shard-times.json`);
    return;
  }
  const times = JSON.parse(readFileSync(TIMES, "utf8"));
  if (args[0] === "--matrix") {
    const all = specFiles();
    const asked = readFileSync(0, "utf8")
      .split(/\s+/)
      .filter((f) => f && !f.startsWith("#"));
    const unknown = asked.filter((f) => !all.includes(f));
    if (unknown.length) {
      console.error(`not spec files of e2e/: ${unknown.join(" ")}`);
      process.exit(2);
    }
    const files = asked.length ? [...new Set(asked)].sort() : all;
    console.log(JSON.stringify(matrix(files, times, opt("--budget", 600), opt("--max", 4))));
    return;
  }
  const m = /^(\d+)\/(\d+)$/.exec(args[0] ?? "");
  if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) {
    console.error(
      "usage: node support/shards.mjs --matrix [--budget s] [--max n] | <part>/<of> | --update <log>…",
    );
    process.exit(2);
  }
  const part = plan(specFiles(), times, Number(m[2]))[Number(m[1]) - 1];
  console.error(`part ${m[1]}/${m[2]}: ${part.files.length} files, about ${part.time} s`);
  console.log(part.files.join("\n"));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
