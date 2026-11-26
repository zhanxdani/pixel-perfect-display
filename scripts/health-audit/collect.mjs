// Repository Health Audit, step 1 (docs/health-audit.md): what the last pull
// requests changed and where they meet. Reads git only, nothing leaves the
// machine.
//
//   node scripts/health-audit/collect.mjs --out <dir> [--count 15] [--since <commit>] [--ref origin/main]
//
// --count N       the last N merged pull requests (default 15);
// --since <sha>   every pull request merged after this commit, and at least
//                 --count of them (the previous audit's head: nothing is skipped).
//
// Writes <dir>/scope.json and one <dir>/pr-<number>.diff per pull request.
// Every pull request reaches main as a merge commit («Merge pull request #N»):
// its change is the diff between the merge and its first parent.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((a, i, all) => (a.startsWith("--") ? [a.slice(2), all[i + 1]] : null))
    .filter(Boolean),
);
const REF = args.ref ?? "origin/main";
const COUNT = Number(args.count ?? 15);
const OUT = args.out;
if (!OUT || !Number.isInteger(COUNT) || COUNT < 1) {
  console.error(
    "usage: collect.mjs --out <dir> [--count 15] [--since <commit>] [--ref origin/main]",
  );
  process.exit(2);
}

const git = (...a) =>
  execFileSync("git", a, {
    encoding: "utf8",
    maxBuffer: 512 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  }).replace(/\n$/, "");
const ROOT = git("rev-parse", "--show-toplevel");
process.chdir(ROOT);

// ── Which pull requests ──────────────────────────────────────────────────────

const SEP = "\x1f";
const merges = git(
  "log",
  REF,
  "--first-parent",
  "--merges",
  `--format=%H${SEP}%P${SEP}%cI${SEP}%s${SEP}%b%x1e`,
)
  .split("\x1e")
  .map((r) => r.trim())
  .filter(Boolean)
  .map((r) => {
    const [sha, parents, date, subject, body] = r.split(SEP);
    const m = /^Merge pull request #(\d+) from (\S+)/.exec(subject);
    if (!m) return null;
    const [base, head] = parents.split(" ");
    return {
      number: Number(m[1]),
      title: (body ?? "").trim().split("\n")[0] || subject,
      branch: m[2].replace(/^[^/]+\//, ""),
      merged_at: date,
      merge_commit: sha,
      base,
      head,
    };
  })
  .filter(Boolean);

let take = COUNT;
if (args.since) {
  const since = git("rev-parse", args.since);
  const after = new Set(git("rev-list", "--first-parent", `${since}..${REF}`).split("\n"));
  take = Math.max(COUNT, merges.filter((m) => after.has(m.merge_commit)).length);
}
// Oldest first: the order the changes reached the site.
const prs = merges.slice(0, take).reverse();
if (!prs.length) {
  console.error(`no merged pull requests on ${REF}`);
  process.exit(1);
}

// ── Where a file belongs ─────────────────────────────────────────────────────

// The layer says which checklist applies (.claude/skills/health-audit/checklists.md).
function layersOf(p) {
  const l = [];
  if (/^(supabase\/migrations|drizzle)\//.test(p)) l.push("database");
  if (p === "src/integrations/supabase/types.ts") l.push("database-types");
  if (/^supabase\/functions\//.test(p)) l.push("edge-functions");
  if (
    /^src\/routes\/(api\.|sitemap|auth\.telegram\.callback|[gi]\.ts$)/.test(p) ||
    p === "src/server.ts"
  )
    l.push("api");
  if (
    /^src\/(lib\/(auth|oauth|staff|admin|mode)\.|integrations\/supabase\/(auth|client|cron))/.test(
      p,
    ) ||
    /^src\/routes\/(en\.|ky\.)?(auth\.|login|register|reset-password|forgot-password|delete-account)/.test(
      p,
    ) ||
    /^src\/components\/auth\//.test(p)
  )
    l.push("auth");
  if (/^src\/i18n\//.test(p)) l.push("i18n");
  if (/^(package\.json|bun\.lock|e2e\/package(-lock)?\.json)$/.test(p)) l.push("dependencies");
  if (/^(supabase\/tests|e2e)\//.test(p) && !/node_modules/.test(p)) l.push("tests");
  if (/^(\.github\/|wrangler\.jsonc|vite\.config\.ts|supabase\/config\.toml)/.test(p))
    l.push("deploy");
  if (/^(docs\/|[^/]+\.md$)/.test(p)) l.push("docs");
  if (!l.length && /^src\//.test(p)) l.push("app");
  return l.length ? l : ["other"];
}

// The area is the feature: two pull requests in one area changed the same thing.
function areaOf(p) {
  let m;
  if ((m = /^src\/lib\/([^/.]+)/.exec(p))) return `lib/${m[1]}`;
  if ((m = /^src\/components\/([^/.]+)/.exec(p))) return `components/${m[1]}`;
  if ((m = /^src\/routes\/(?:en\.|ky\.)?([^.]+)/.exec(p))) return `routes/${m[1]}`;
  if ((m = /^src\/([^/.]+)/.exec(p))) return `src/${m[1]}`;
  if ((m = /^supabase\/functions\/([^/]+)/.exec(p))) return `functions/${m[1]}`;
  if (/^(supabase\/migrations|drizzle)\//.test(p)) return "migrations";
  if (/^supabase\/tests\//.test(p)) return "sql-tests";
  if (/^e2e\//.test(p)) return "e2e";
  if (/^docs\//.test(p)) return "docs";
  return p.split("/")[0];
}

// ── What a migration touches ─────────────────────────────────────────────────

// «create or replace function» in a later migration replaces the whole body:
// a check an earlier pull request added there is gone unless it was copied.
const SQL_PATTERNS = [
  [
    /\bcreate\s+(?:or\s+replace\s+)?function\s+(?:if\s+not\s+exists\s+)?([\w."]+)/gi,
    "function",
    "define",
  ],
  [/\bdrop\s+function\s+(?:if\s+exists\s+)?([\w."]+)/gi, "function", "drop"],
  [/\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?([\w."]+)/gi, "table", "create"],
  [/\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?([\w."]+)/gi, "table", "alter"],
  [/\bdrop\s+table\s+(?:if\s+exists\s+)?([\w."]+)/gi, "table", "drop"],
  [/\bcreate\s+(?:or\s+replace\s+)?view\s+([\w."]+)/gi, "view", "define"],
  [/\bcreate\s+policy\s+("[^"]+"|\w+)\s+on\s+([\w."]+)/gi, "policy", "create"],
  [/\bdrop\s+policy\s+(?:if\s+exists\s+)?("[^"]+"|\w+)\s+on\s+([\w."]+)/gi, "policy", "drop"],
  [/\bcreate\s+(?:or\s+replace\s+)?trigger\s+(\w+)[\s\S]*?\bon\s+([\w."]+)/gi, "trigger", "create"],
  [/\b(grant|revoke)\s+[\w\s,()]+?\s+on\s+(?:table\s+|function\s+)?([\w."]+)/gi, "grant", null],
];
const bare = (n) => n.replace(/"/g, "").replace(/^public\./, "");
function sqlObjects(sql) {
  const text = sql.replace(/--.*$/gm, "");
  const seen = new Map();
  for (const [re, kind, action] of SQL_PATTERNS) {
    for (const m of text.matchAll(re)) {
      let name, act;
      if (kind === "policy" || kind === "trigger") {
        name = `${bare(m[2])}: ${bare(m[1])}`;
        act = action;
      } else if (kind === "grant") {
        name = bare(m[2]);
        act = m[1].toLowerCase();
      } else {
        name = bare(m[1]);
        act = action;
      }
      // «execute format('alter table %I …')» and the like: no name to compare.
      if (!/^[\w.]+(: .+)?$/.test(name)) continue;
      const key = `${kind} ${name}`;
      if (!seen.has(key)) seen.set(key, { kind, name, actions: [] });
      if (!seen.get(key).actions.includes(act)) seen.get(key).actions.push(act);
    }
  }
  return [...seen.values()];
}

// ── Each pull request ────────────────────────────────────────────────────────

mkdirSync(OUT, { recursive: true });
for (const pr of prs) {
  const range = [pr.base, pr.merge_commit];
  const status = new Map(
    git("diff", "--name-status", "--no-renames", ...range)
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split("\t")),
  );
  pr.files = git("diff", "--numstat", "--no-renames", ...range)
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [add, del, file] = l.split("\t");
      const s = [...status].find(([, f]) => f === file)?.[0] ?? "M";
      return {
        path: file,
        status: { A: "added", D: "deleted", M: "modified" }[s] ?? s,
        additions: add === "-" ? null : Number(add),
        deletions: del === "-" ? null : Number(del),
        layers: layersOf(file),
        area: areaOf(file),
      };
    });
  pr.commits = Number(git("rev-list", "--count", `${pr.base}..${pr.head}`));
  pr.additions = pr.files.reduce((n, f) => n + (f.additions ?? 0), 0);
  pr.deletions = pr.files.reduce((n, f) => n + (f.deletions ?? 0), 0);
  pr.layers = [...new Set(pr.files.flatMap((f) => f.layers))].sort();
  pr.areas = [...new Set(pr.files.map((f) => f.area))].sort();
  pr.migrations = pr.files
    .filter((f) => /^supabase\/migrations\/.*\.sql$/.test(f.path))
    .map((f) => ({
      path: f.path,
      // An applied migration is never edited (AGENTS.md): «modified» is a finding by itself.
      status: f.status,
      objects:
        f.status === "deleted" ? [] : sqlObjects(git("show", `${pr.merge_commit}:${f.path}`)),
    }));
  pr.tests = {
    e2e: pr.files.filter((f) => /^e2e\/.*\.spec\.ts$/.test(f.path)).map((f) => f.path),
    sql: pr.files.filter((f) => /^supabase\/tests\//.test(f.path)).map((f) => f.path),
  };
  pr.diff = `pr-${pr.number}.diff`;
  writeFileSync(
    path.join(OUT, pr.diff),
    git(
      "diff",
      "--no-renames",
      ...range,
      "--",
      ".",
      ":(exclude)bun.lock",
      ":(exclude)e2e/package-lock.json",
    ) + "\n",
  );
}

// ── Where they meet ──────────────────────────────────────────────────────────

const group = (pairs) => {
  const m = new Map();
  for (const [key, n] of pairs) m.set(key, [...new Set([...(m.get(key) ?? []), n])]);
  return [...m].filter(([, v]) => v.length > 1).map(([key, v]) => ({ key, prs: v }));
};
const byCount = (a, b) => b.prs.length - a.prs.length || a.key.localeCompare(b.key);
// Generated and bulk files meet in every pull request and say nothing.
const NOISE = /^(bun\.lock|src\/routeTree\.gen\.ts|e2e\/package-lock\.json)$/;

const sharedFiles = group(
  prs.flatMap((pr) => pr.files.filter((f) => !NOISE.test(f.path)).map((f) => [f.path, pr.number])),
)
  .sort(byCount)
  .map(({ key, prs }) => ({ path: key, prs }));
const sharedAreas = group(prs.flatMap((pr) => pr.areas.map((a) => [a, pr.number])))
  .sort(byCount)
  .map(({ key, prs }) => ({ area: key, prs }));

const objectMap = new Map();
for (const pr of prs)
  for (const mig of pr.migrations)
    for (const o of mig.objects) {
      const key = `${o.kind} ${o.name}`;
      if (!objectMap.has(key)) objectMap.set(key, { kind: o.kind, name: o.name, touched: [] });
      objectMap
        .get(key)
        .touched.push({ pr: pr.number, migration: path.basename(mig.path), actions: o.actions });
    }
const sharedSqlObjects = [...objectMap.values()]
  .filter((o) => new Set(o.touched.map((t) => t.pr)).size > 1)
  .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

// A file one pull request changed that imports a file another one changed:
// the first was written against a module that has moved since (or before).
const changedBy = new Map();
for (const pr of prs)
  for (const f of pr.files)
    // The dictionaries are imported everywhere: a link to them says nothing.
    if (
      /^src\/(?!i18n\/).*\.(ts|tsx)$/.test(f.path) &&
      !NOISE.test(f.path) &&
      f.status !== "deleted"
    )
      changedBy.set(f.path, [...(changedBy.get(f.path) ?? []), pr.number]);
const resolve = (from, spec) => {
  const base = spec.startsWith("@/")
    ? path.join("src", spec.slice(2))
    : spec.startsWith(".")
      ? path.join(path.dirname(from), spec)
      : null;
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`])
    if (changedBy.has(c)) return c;
  return null;
};
const importLinks = [];
for (const [file, importerPrs] of changedBy) {
  let text;
  try {
    text = git("show", `${REF}:${file}`);
  } catch {
    continue; // removed since
  }
  for (const m of text.matchAll(/\bfrom\s+["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g)) {
    const target = resolve(file, m[1] ?? m[2]);
    if (!target || target === file) continue;
    const targetPrs = changedBy.get(target);
    // Only links between different pull requests.
    if (new Set([...importerPrs, ...targetPrs]).size < 2) continue;
    if (importerPrs.length === 1 && targetPrs.length === 1 && importerPrs[0] === targetPrs[0])
      continue;
    importLinks.push({
      importer: file,
      importer_prs: importerPrs,
      imports: target,
      imports_prs: targetPrs,
    });
  }
}

// Pairs worth reading together, the heaviest first.
const pairs = [];
for (let i = 0; i < prs.length; i++)
  for (let j = i + 1; j < prs.length; j++) {
    const [a, b] = [prs[i], prs[j]];
    const both = (list) => list.prs.includes(a.number) && list.prs.includes(b.number);
    const files = sharedFiles.filter(both).map((f) => f.path);
    const areas = sharedAreas.filter(both).map((f) => f.area);
    const sql = sharedSqlObjects
      .filter(
        (o) => o.touched.some((t) => t.pr === a.number) && o.touched.some((t) => t.pr === b.number),
      )
      .map((o) => `${o.kind} ${o.name}`);
    const imports = importLinks.filter(
      (l) =>
        (l.importer_prs.includes(a.number) && l.imports_prs.includes(b.number)) ||
        (l.importer_prs.includes(b.number) && l.imports_prs.includes(a.number)),
    ).length;
    const weight = sql.length * 5 + files.length * 3 + imports + areas.length;
    if (weight)
      pairs.push({
        prs: [a.number, b.number],
        weight,
        sql_objects: sql,
        files,
        areas,
        import_links: imports,
      });
  }
pairs.sort((a, b) => b.weight - a.weight);

const scope = {
  generated_at: new Date().toISOString(),
  ref: REF,
  base: prs[0].base,
  head: git("rev-parse", REF),
  // Commits pushed to main without a pull request are in no pr-N.diff.
  direct_commits: git(
    "log",
    "--first-parent",
    "--no-merges",
    "--format=%h %s",
    `${prs[0].base}..${REF}`,
  )
    .split("\n")
    .filter(Boolean),
  prs,
  intersections: {
    sql_objects: sharedSqlObjects,
    files: sharedFiles,
    areas: sharedAreas,
    import_links: importLinks,
    pairs,
  },
};
writeFileSync(path.join(OUT, "scope.json"), JSON.stringify(scope, null, 2) + "\n");

// ── For the terminal ─────────────────────────────────────────────────────────

const kb = (f) => (existsSync(f) ? `${Math.ceil(statSync(f).size / 1024)} KB` : "");
console.log(`${prs.length} pull requests on ${REF}: #${prs[0].number} … #${prs.at(-1).number}`);
console.log(`base ${scope.base.slice(0, 7)}  head ${scope.head.slice(0, 7)}\n`);
for (const pr of prs)
  console.log(
    `#${pr.number}  +${pr.additions}/-${pr.deletions}  ${pr.files.length} files  [${pr.layers.join(", ")}]  ${pr.title}  (${kb(path.join(OUT, pr.diff))})`,
  );
if (scope.direct_commits.length)
  console.log(`\ncommits without a pull request: ${scope.direct_commits.length}`);
console.log(`\nSQL objects touched by several pull requests: ${sharedSqlObjects.length}`);
for (const o of sharedSqlObjects)
  console.log(
    `  ${o.kind} ${o.name}: ${o.touched.map((t) => `#${t.pr} ${t.actions.join("+")}`).join(" → ")}`,
  );
console.log(`\nfiles changed by several pull requests: ${sharedFiles.length}`);
for (const f of sharedFiles.slice(0, 25))
  console.log(`  ${f.path}: ${f.prs.map((n) => `#${n}`).join(" ")}`);
if (sharedFiles.length > 25) console.log(`  … ${sharedFiles.length - 25} more in scope.json`);
console.log(`\nimports across pull requests: ${importLinks.length}`);
console.log(`\npairs to read together, heaviest first: ${pairs.length}`);
for (const p of pairs.slice(0, 15))
  console.log(
    `  #${p.prs[0]} × #${p.prs[1]}  weight ${p.weight}  (sql ${p.sql_objects.length}, files ${p.files.length}, imports ${p.import_links}, areas ${p.areas.length})`,
  );
console.log(`\n${path.join(OUT, "scope.json")}`);
