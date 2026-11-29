// Every migration from 20261129173000_cc_migration_marks.sql on ends with an
// insert of its own name into public.cc_migration_marks: the Deploy workflow
// reads the marks (scripts/migrations-applied.mjs) and stops while one is
// missing (docs/deploy.md, «База»). A migration without its mark, or with the
// mark of another file (a copied line), would never be waited for.
//
// This prints every such case and exits 1; «Checks» runs it in «SQL tests».
//
//   node scripts/migration-marks-guard.mjs [migrations dir]
import { resolve } from "node:path";
import { MIGRATIONS_DIR, markLine, markProblems } from "./migration-marks.mjs";

const dir = process.argv[2] ? resolve(process.argv[2]) : MIGRATIONS_DIR;
const problems = markProblems(dir);
if (problems.length) {
  for (const p of problems) console.log(p);
  console.log(
    `\n${problems.length} migration(s) without their mark. End each with its own name:` +
      `\n  ${markLine("<file name without .sql>")}`,
  );
  process.exit(1);
}
console.log("every migration since the marks began ends with its own mark");
