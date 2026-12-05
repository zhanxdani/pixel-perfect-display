#!/usr/bin/env node
// The parts of the e2e suite in «Checks» (e2e/README.md, «В Checks»): every
// spec file goes to exactly one part, and the parts take about the same time.
// Playwright's own --shard cuts by the number of tests, and the parts came
// out 13–17 minutes long; here each file weighs what it took last time
// (shard-times.json, seconds) and the heaviest go first to the lightest part.
// A file that is not in shard-times.json yet weighs the median.
//
//   node support/shards.mjs 3/8         the files of part 3 of 8, one per line
//   node support/shards.mjs --update <log>…
//                                        shard-times.json from the output of
//                                        Playwright's «list» reporter (the
//                                        logs of the e2e jobs of a run)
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

/**
 * The files cut into `of` parts: the heaviest file first, each to the part
 * with the least time so far (ties: the lower part, then the name), so the
 * same files and times always give the same parts.
 */
export function plan(files, times, of) {
  const known = files.map((f) => times[f]).filter((t) => typeof t === "number");
  const sorted = [...known].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 30;
  const weight = (f) => (typeof times[f] === "number" ? times[f] : median);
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

/** Seconds per spec file from the «list» reporter: «✓ 12 [chromium] › a.spec.ts:7:1 › … (12.3s)». */
export function timesFromLog(text) {
  const times = {};
  const line = /\[[\w-]+\] › ([^:\s]+\.spec\.ts):\d+:\d+ › .* \(([\d.]+)(ms|s|m)\)\s*$/;
  for (const l of text.split("\n")) {
    const m = line.exec(l);
    if (!m) continue;
    const t = Number(m[2]) * (m[3] === "ms" ? 0.001 : m[3] === "m" ? 60 : 1);
    times[m[1]] = (times[m[1]] ?? 0) + t;
  }
  return times;
}

function main(args) {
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
  const m = /^(\d+)\/(\d+)$/.exec(args[0] ?? "");
  if (!m || Number(m[1]) < 1 || Number(m[1]) > Number(m[2])) {
    console.error("usage: node support/shards.mjs <part>/<of> | --update <log>…");
    process.exit(2);
  }
  const times = JSON.parse(readFileSync(TIMES, "utf8"));
  const part = plan(specFiles(), times, Number(m[2]))[Number(m[1]) - 1];
  console.error(`part ${m[1]}/${m[2]}: ${part.files.length} files, about ${part.time} s`);
  console.log(part.files.join("\n"));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
