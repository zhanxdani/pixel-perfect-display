// A SQL test may apply its own migration again («\ir ../migrations/…») to
// show that running it twice changes nothing. That is only true while the
// migration is the latest word on what it defines: once a later migration
// replaces one of its functions, policies, triggers, views or named
// constraints, applying the old file again puts the old body back inside the
// test's transaction, and the test checks what the site no longer runs (health
// audit HA-0007).
//
// This prints every such case and exits 1; scripts/sql-tests.sh runs it first.
//
//   node scripts/sql-tests-guard.mjs [test files]
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const order = execFileSync("node", [join(root, "e2e/support/migrations.mjs"), root], {
  encoding: "utf8",
})
  .split("\n")
  .filter(Boolean)
  .map((p) => resolve(p));
const position = new Map(order.map((p, i) => [p, i]));

const name = (n) =>
  n
    .replace(/"/g, "")
    .replace(/^public\./, "")
    .toLowerCase();
// What a migration defines (and what a later one would replace).
const PATTERNS = [
  [/\bcreate\s+(?:or\s+replace\s+)?function\s+([\w."]+)\s*\(/gi, (m) => `function ${name(m[1])}`],
  [
    /\bcreate\s+(?:or\s+replace\s+)?(?:materialized\s+)?view\s+([\w."]+)/gi,
    (m) => `view ${name(m[1])}`,
  ],
  [
    /\b(?:create|drop)\s+policy\s+(?:if\s+exists\s+)?("[^"]+"|\w+)\s+on\s+([\w."]+)/gi,
    (m) => `policy ${name(m[2])}: ${name(m[1])}`,
  ],
  [
    /\bcreate\s+(?:or\s+replace\s+)?trigger\s+(\w+)[\s\S]*?\bon\s+([\w."]+)/gi,
    (m) => `trigger ${name(m[2])}: ${name(m[1])}`,
  ],
  // A named constraint added again («alter table … add constraint»): the list
  // of a queue's message kinds lives in one, and a later migration widens it
  // (health audit HA-0037).
  [
    /\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([\w."]+)\s+add\s+constraint\s+("[^"]+"|\w+)/gi,
    (m) => `constraint ${name(m[1])}: ${name(m[2])}`,
  ],
];
// What a later migration may do to a function without redefining it.
const TOUCH = [
  [/\b(?:grant|revoke)\s+[\w\s,]+?\s+on\s+function\s+([\w."]+)/gi, (m) => `function ${name(m[1])}`],
  [/\b(?:alter|drop)\s+function\s+(?:if\s+exists\s+)?([\w."]+)/gi, (m) => `function ${name(m[1])}`],
];

const cache = new Map();
function objects(path, patterns) {
  const key = `${path}|${patterns === PATTERNS ? "d" : "t"}`;
  if (!cache.has(key)) {
    const text = readFileSync(path, "utf8").replace(/--.*$/gm, "");
    const set = new Set();
    for (const [re, f] of patterns) for (const m of text.matchAll(re)) set.add(f(m));
    cache.set(key, set);
  }
  return cache.get(key);
}
const touched = (path) => new Set([...objects(path, PATTERNS), ...objects(path, TOUCH)]);

const testsDir = join(root, "supabase/tests");
const tests = process.argv.slice(2).length
  ? process.argv.slice(2).map((t) => resolve(t))
  : readdirSync(testsDir)
      .filter((f) => f.endsWith("_test.sql"))
      .map((f) => join(testsDir, f));

let problems = 0;
for (const test of tests) {
  const applied = new Set();
  for (const m of readFileSync(test, "utf8").matchAll(/^\\ir\s+(\S+)/gm)) {
    applied.add(resolve(dirname(test), m[1]));
  }
  for (const migration of applied) {
    const at = position.get(migration);
    if (at === undefined) continue; // not a migration: a helper file
    const mine = objects(migration, PATTERNS);
    for (const later of order.slice(at + 1)) {
      if (applied.has(later)) continue; // the test applies the later one again too
      const both = [...touched(later)].filter((o) => mine.has(o));
      if (!both.length) continue;
      problems++;
      console.log(
        `${relative(root, test)}: applies ${relative(root, migration)} again, ` +
          `but ${relative(root, later)} came after it and changed: ${both.join(", ")}`,
      );
    }
  }
}
if (problems) {
  console.log(
    `\n${problems} case(s): applying an older migration again inside a test brings back what a later one replaced.` +
      `\nTest these objects as the database has them after every migration (drop the «\\ir»), or apply the later migrations too.`,
  );
  process.exit(1);
}
