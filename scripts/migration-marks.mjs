// What scripts/migration-marks-guard.mjs and scripts/migrations-applied.mjs
// share (docs/deploy.md, «База»): which migrations must carry a mark in
// public.cc_migration_marks, and the mark a file ends with.
//
// Production got its migrations under other names, so the files are compared
// with the marks, not with `supabase migration list`. The marks start with
// 20261129223000_cc_migration_marks.sql: the files that were there before it
// are listed in scripts/migration-marks-unmarked.txt, a closed list; every
// other file of supabase/migrations — whatever the timestamp in its name
// (health audit HA-0044) — ends with
//
//   insert into public.cc_migration_marks(name) values ('<file name without .sql>') on conflict do nothing;
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const MIGRATIONS_DIR = join(root, "supabase/migrations");
export const FIRST_MARKED = "20261129223000_cc_migration_marks";
export const UNMARKED_FILE = join(root, "scripts/migration-marks-unmarked.txt");

// The migrations from before the marks, which carry none: one name per line,
// «#» starts a comment.
export function unmarkedMigrations(file = UNMARKED_FILE) {
  return new Set(
    readFileSync(file, "utf8")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#")),
  );
}

export const markLine = (name) =>
  `insert into public.cc_migration_marks(name) values ('${name}') on conflict do nothing;`;

const migrationNames = (dir) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .map((f) => basename(f, ".sql"))
    .sort();

// The files that must carry a mark, by name (the timestamp first, so this is
// the order they are applied in), without «.sql»: every file that is not in
// the closed list — a new file named before the marks began as well.
export function markedMigrations(dir = MIGRATIONS_DIR, unmarked = unmarkedMigrations()) {
  return migrationNames(dir).filter((n) => !unmarked.has(n));
}

// The migrations of a git ref (the branch a pull request goes into), without
// «.sql»; null when git cannot say (no such ref, not a repository).
export function migrationsAt(ref, cwd = root) {
  try {
    return execFileSync("git", ["ls-tree", "--name-only", `${ref}:supabase/migrations`], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split("\n")
      .filter((f) => f.endsWith(".sql"))
      .map((f) => basename(f, ".sql"))
      .sort();
  } catch {
    return null;
  }
}

// A new migration is applied after the ones already merged, so its name sorts
// after theirs: tests build the database in the order of the names, production
// got it in the order of the merges. `base` — the names already merged.
export function orderProblems(base, dir = MIGRATIONS_DIR) {
  const merged = new Set(base);
  const last = base.at(-1);
  if (!last) return [];
  return migrationNames(dir)
    .filter((n) => !merged.has(n) && n < last)
    .map(
      (n) =>
        `${n}.sql: named before ${last}.sql, which is already merged — give it a timestamp after that one (and the same name in its mark)`,
    );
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
export function markProblems(dir = MIGRATIONS_DIR, unmarked = unmarkedMigrations()) {
  const names = markedMigrations(dir, unmarked);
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
