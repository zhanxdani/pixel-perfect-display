// Every migration ends with an insert of its own name into
// public.cc_migration_marks — except the ones from before the marks, listed in
// scripts/migration-marks-unmarked.txt (a closed list). The Deploy workflow
// reads the marks (scripts/migrations-applied.mjs) and stops while one is
// missing (docs/deploy.md, «База»). A migration without its mark, or with the
// mark of another file (a copied line), would never be waited for — and so
// would a new file named before the marks began, were the rule «by the name»
// (health audit HA-0044).
//
// With --base <git ref> (the branch a pull request goes into) it also checks
// that every migration the ref does not have yet is named after the ref's
// last one.
//
// This prints every such case and exits 1; «Checks» runs it in «SQL tests».
//
//   node scripts/migration-marks-guard.mjs [--base <git ref>] [migrations dir]
import { resolve } from "node:path";
import {
  MIGRATIONS_DIR,
  markLine,
  markProblems,
  migrationsAt,
  orderProblems,
} from "./migration-marks.mjs";

const args = process.argv.slice(2);
let base = null;
const at = args.indexOf("--base");
if (at !== -1) {
  base = args[at + 1] ?? "";
  args.splice(at, 2);
}
const dir = args[0] ? resolve(args[0]) : MIGRATIONS_DIR;

const problems = markProblems(dir);
if (problems.length) {
  for (const p of problems) console.log(p);
  console.log(
    `\n${problems.length} migration(s) without their mark. End each with its own name:` +
      `\n  ${markLine("<file name without .sql>")}`,
  );
}

let late = [];
if (base !== null) {
  const merged = migrationsAt(base);
  if (merged === null) {
    console.log(`cannot read supabase/migrations at «${base}»: fetch that branch first`);
    process.exit(1);
  }
  late = orderProblems(merged, dir);
  for (const p of late) console.log(p);
}

if (problems.length || late.length) process.exit(1);
console.log(
  "every migration that is not from before the marks ends with its own mark" +
    (base !== null ? `; the new ones are named after the last one of ${base}` : ""),
);
