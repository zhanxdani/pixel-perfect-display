/**
 * Keeps the project tree (docs/project-tree.md, docs/project-tree/) true to
 * the repository. It reads only files, needs nothing installed and changes
 * nothing.
 *
 *   node scripts/project-tree.mjs           # check the tree
 *   node scripts/project-tree.mjs --numbers # the counts the tree quotes
 *
 * The check fails when
 *   - a path in backticks is not in the repository («*» stands for any run of
 *     characters in a name, «<…>» for a part the reader fills in);
 *   - a link leads to a file or a heading that is not there;
 *   - a table of the database is named in no page of the tree.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FOLDER = join(ROOT, "docs/project-tree");
const PAGES = [
  join(ROOT, "docs/project-tree.md"),
  ...readdirSync(FOLDER)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => join(FOLDER, name)),
];
/** A page of what documents get wrong: it names files that are gone on purpose. */
const STALE = "stale-docs.md";
/** What a repository path starts with; anything else in backticks is a name, not a path. */
const TOP = /^(?:src|supabase|drizzle|e2e|ios|android|scripts|docs|public|\.github|\.claude)\//;

/** Files that live only on the owner's computer (.gitignore). */
const LOCAL = new Set(["ios/Config/Local.xcconfig"]);

const read = (path) => readFileSync(path, "utf8");
const files = (folder, keep) => readdirSync(join(ROOT, folder)).filter(keep);

function tables() {
  const types = read(join(ROOT, "src/integrations/supabase/types.ts"));
  const schema = types.slice(types.indexOf("  public: {"));
  const block = schema.slice(schema.indexOf("    Tables: {"), schema.indexOf("    Views: {"));
  return [...block.matchAll(/^ {6}(\w+): \{$/gm)].map((m) => m[1]);
}

function inRepository(path) {
  const clean = path.replace(/\/$/, "");
  if (!clean.includes("*")) return existsSync(join(ROOT, clean));
  const folder = join(ROOT, dirname(clean));
  const literal = (text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const name = new RegExp(`^${basename(clean).split("*").map(literal).join(".*")}$`);
  return existsSync(folder) && readdirSync(folder).some((entry) => name.test(entry));
}

/** The anchor GitHub gives a heading. */
const anchor = (heading) =>
  heading
    .replace(/[`*]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
/** Every anchor of a page; a repeated heading gets «-1», «-2», … as on GitHub. */
function anchors(text) {
  const seen = new Map();
  const headings = text.replace(/```[\s\S]*?```/g, "").matchAll(/^#{1,6} (.+)$/gm);
  return new Set(
    [...headings].map(([, heading]) => {
      const name = anchor(heading);
      const times = seen.get(name) ?? 0;
      seen.set(name, times + 1);
      return times ? `${name}-${times}` : name;
    }),
  );
}

function problems() {
  const found = [];
  let all = "";
  for (const page of PAGES) {
    const name = relative(ROOT, page);
    const text = read(page);
    // The page of outdated documents would hide a table nobody describes.
    if (basename(page) !== STALE) all += text;
    const outside = text.replace(/```[\s\S]*?```/g, "");
    if (basename(page) !== STALE) {
      for (const [, code] of outside.matchAll(/`([^`\n]+)`/g)) {
        if (!TOP.test(code) || /[\s<>{}…]/.test(code)) continue;
        if (!LOCAL.has(code) && !inRepository(code))
          found.push(`${name}: «${code}» is not in the repository`);
      }
    }
    for (const [, target] of outside.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z]+:/i.test(target)) continue;
      const [path, hash] = target.split("#");
      const file = path ? join(dirname(page), decodeURIComponent(path)) : page;
      if (!existsSync(file)) found.push(`${name}: the link «${target}» leads nowhere`);
      else if (hash && statSync(file).isFile() && file.endsWith(".md")) {
        if (!anchors(read(file)).has(decodeURIComponent(hash))) {
          found.push(`${name}: «${target}» has no such heading`);
        }
      }
    }
  }
  for (const table of tables()) {
    if (!all.includes(`\`${table}\``)) {
      found.push(`the table «${table}» is named in no page of the tree`);
    }
  }
  return found;
}

function numbers() {
  const routes = files("src/routes", (n) => /\.tsx?$/.test(n));
  const lang = (code) => routes.filter((n) => n.startsWith(`${code}.`)).length;
  return {
    "route files": routes.length,
    "… of them English and Kyrgyz": `${lang("en")} and ${lang("ky")}`,
    "sitemap files": routes.filter((n) => n.startsWith("sitemap")).length,
    tables: tables().length,
    "migrations (supabase + drizzle)": `${files("supabase/migrations", (n) => n.endsWith(".sql")).length} + ${files("drizzle/migrations", (n) => n.endsWith(".sql")).length}`,
    "SQL tests": files("supabase/tests", (n) => n.endsWith("_test.sql")).length,
    "Edge Functions": files("supabase/functions", (n) => !n.startsWith("_") && !n.includes("."))
      .length,
    "e2e specs": files("e2e", (n) => n.endsWith(".spec.ts")).length,
    workflows: files(".github/workflows", (n) => /\.ya?ml$/.test(n)).length,
    "documents in docs/": files("docs", (n) => n.endsWith(".md")).length,
  };
}

if (process.argv.includes("--numbers")) {
  for (const [what, count] of Object.entries(numbers())) console.log(`${what}: ${count}`);
} else {
  const found = problems();
  if (found.length) {
    console.error(found.join("\n"));
    process.exit(1);
  }
  console.log(`The project tree is sound: ${PAGES.length} pages, ${tables().length} tables`);
}
