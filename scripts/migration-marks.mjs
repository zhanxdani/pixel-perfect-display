// What scripts/migration-marks-guard.mjs and scripts/migrations-applied.mjs
// share (docs/deploy.md, «База»): which migrations must carry a mark in
// public.cc_migration_marks, and the mark a file ends with.
//
// Production got its migrations under other names, so the files are compared
// with the marks, not with `supabase migration list`. The marks start with
// 20261129173000_cc_migration_marks.sql: every file of supabase/migrations
// named after it (and that one) ends with
//
//   insert into public.cc_migration_marks(name) values ('<file name without .sql>') on conflict do nothing;
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MIGRATIONS_DIR = join(root, "supabase/migrations");
export const FIRST_MARKED = "20261129173000_cc_migration_marks";

export const markLine = (name) =>
  `insert into public.cc_migration_marks(name) values ('${name}') on conflict do nothing;`;

// The files that must carry a mark, by name (the timestamp first, so this is
// the order they are applied in), without «.sql».
export function markedMigrations(dir = MIGRATIONS_DIR) {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => basename(f, ".sql"))
    .filter((n) => n >= FIRST_MARKED)
    .sort();
}

const MARK = String.raw`insert\s+into\s+(?:public\.)?cc_migration_marks\s*\(\s*name\s*\)\s*values\s*\(\s*'([^']*)'\s*\)\s*on\s+conflict\s+do\s+nothing\s*;`;
const MARK_AT_END = new RegExp(`${MARK}\\s*$`, "i");
const MARK_ANYWHERE = new RegExp(MARK, "gi");

// What a migration's text says about its mark:
//   { last: name } — it ends with a mark (comment lines after it are fine);
//   { last: null, elsewhere: [names] } — it does not; the marks it has elsewhere.
export function markOf(text) {
  const lines = text.split("\n");
  while (lines.length && /^\s*(--.*)?$/.test(lines[lines.length - 1])) lines.pop();
  const body = lines.join("\n");
  const end = MARK_AT_END.exec(body);
  if (end) return { last: end[1] };
  return { last: null, elsewhere: [...body.matchAll(MARK_ANYWHERE)].map((m) => m[1]) };
}

// Every problem with the marks of the files in dir, as text; empty: all good.
export function markProblems(dir = MIGRATIONS_DIR) {
  const names = markedMigrations(dir);
  const problems = [];
  if (!names.includes(FIRST_MARKED)) {
    problems.push(`${FIRST_MARKED}.sql is not in ${dir}: the marks start with it`);
  }
  for (const name of names) {
    const file = `${name}.sql`;
    const mark = markOf(readFileSync(join(dir, file), "utf8"));
    if (mark.last === name) continue;
    if (mark.last !== null) {
      problems.push(`${file}: ends with the mark of «${mark.last}», not its own`);
    } else if (mark.elsewhere.length) {
      problems.push(
        `${file}: its mark (${mark.elsewhere.map((n) => `«${n}»`).join(", ")}) is not the last statement`,
      );
    } else {
      problems.push(`${file}: no mark`);
    }
  }
  return problems;
}
