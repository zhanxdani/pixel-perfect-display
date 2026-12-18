#!/usr/bin/env node
// Which e2e specs a pull request runs before it is merged (docs/testing.md,
// «Отбор»). Not the whole suite: that runs on main, for several merged pull
// requests at once («Контрольный прогон»). Here — the specs the change is most
// likely to break, found from the change itself:
//   - a changed spec;
//   - the specs of the same part of the site, by name: src/lib/shopCabinet.ts,
//     src/components/shop/, …_cc_shop_reviews.sql and shop-reviews.spec.ts all
//     say «shop»;
//   - the specs that look for what the change took away: a text, a path, an
//     error code that was in a removed line and is in the spec;
//   - the specs that call a function a migration defines, and the specs of the
//     site's code that calls it;
//   - the specs that open a page whose route file changed, when they are few;
//   - the specs that use a changed helper of e2e/support;
//   - the main path, always (impact.json, «always»).
// A change of what every spec stands on — the stand, the build, the packages —
// runs them all; a change nothing above places runs the specs of the site's
// frame (impact.json, «shell»).
//
//   node support/impact.mjs --base <rev> [--head <rev>]     the answer as JSON
//   node support/impact.mjs --base <rev> --explain          why, file by file
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const E2E = join(dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = join(E2E, "..");

const read = (root, path) => readFileSync(join(root, path), "utf8");

/** Every file under `dir` (relative to root, with forward slashes) that `keep` accepts. */
export function walk(root, dir, keep = () => true) {
  const out = [];
  const go = (d) => {
    for (const e of readdirSync(join(root, d), { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      const p = `${d}/${e.name}`;
      if (e.isDirectory()) go(p);
      else if (keep(p)) out.push(p);
    }
  };
  if (existsSync(join(root, dir))) go(dir);
  return out.sort();
}

/** `shop/**`, `*.md`, `src/i18n/*.ts`: «**» crosses directories, «*» does not. */
export function globToRegExp(glob) {
  const body = glob
    .split(/(\*\*\/|\*\*|\*)/)
    .map((part) =>
      part === "**/"
        ? "(?:.*/)?"
        : part === "**"
          ? ".*"
          : part === "*"
            ? "[^/]*"
            : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"),
    )
    .join("");
  return new RegExp(`^${body}$`);
}
export const matcher = (globs) => {
  const res = (globs ?? []).map(globToRegExp);
  return (path) => res.some((re) => re.test(path));
};

// ───────────────────────────── names ──────────────────────────────────────────

// Words of a path that name no part of the site: the folders every file is in,
// the sections every part has a page in, the languages.
const NO_PART = new Set(
  (
    "src component lib route page index ui hook type integration config asset " +
    "supabase migration function test shared e2e spec support doc public script " +
    "admin account en ky ru cc sql ts tsx mjs json new edit fix the and for with"
  ).split(" "),
);

/**
 * The parts of the site a path names: «src/lib/shopCabinet.ts» → shop, cabinet;
 * «…_cc_xp_rewards.sql» → xp, reward; «tour-wizard.spec.ts» → tour, wizard.
 * A plural and its singular are one word.
 */
export function partsOf(path) {
  const out = new Set();
  const name = path.replace(/\.(spec\.ts|test\.sql|d\.ts|[a-z0-9]+)$/i, "");
  for (const word of name.split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/)) {
    let w = word.toLowerCase();
    if (w.length < 2 || /^\d+$/.test(w) || /^[0-9a-f]{8,}$/.test(w)) continue;
    if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    if (!NO_PART.has(w)) out.add(w);
  }
  return out;
}

// ───────────────────────────── pages ──────────────────────────────────────────

/**
 * A route file's path as segments: «en.tours.$slug.tsx» → ["en", "tours", "$"],
 * «index.tsx» → [], «sitemap[.]xml.tsx» → ["sitemap.xml"]. Pathless parts
 * («_layout») and the un-nesting underscore («tours_») leave no trace.
 */
export function routeSegments(file) {
  const name = file.replace(/^.*\//, "").replace(/\.(tsx|ts)$/, "");
  if (name === "__root") return null;
  const parts = [];
  let cur = "";
  for (let i = 0; i < name.length; i++) {
    if (name.startsWith("[.]", i)) {
      cur += ".";
      i += 2;
    } else if (name[i] === ".") {
      parts.push(cur);
      cur = "";
    } else cur += name[i];
  }
  parts.push(cur);
  return parts
    .filter((s) => s !== "index" && s !== "route" && !s.startsWith("_") && s !== "")
    .map((s) => (s.startsWith("$") ? "$" : s.replace(/_$/, "")));
}

const PATH_IN_TEXT = /(["'`])(\/[A-Za-z0-9_\-./$]*)/g;
const PATH_IN_REGEXP = /((?:\\\/[A-Za-z0-9_\-.]+)+)/g;

/** The site paths a text names: { segments, open } — open: the end is not known. */
export function pathsIn(text) {
  const out = new Map();
  const add = (raw, open) => {
    const segments = raw.split("/").filter(Boolean);
    // `/${path}`: any page at all, which says nothing.
    if (open && !segments.length) return;
    out.set(`${segments.join("/")}${open ? "/*" : ""}`, { segments, open });
  };
  for (const m of text.matchAll(PATH_IN_TEXT)) {
    const raw = m[2];
    if (raw.startsWith("//")) continue;
    const cut = raw.indexOf("$");
    // `/tours/${slug}`: what follows the known part is anything.
    if (cut >= 0) add(raw.slice(0, cut), true);
    else add(raw, m[1] === "`" && text[m.index + m[0].length] === "$");
  }
  // toHaveURL(/\/account\/bookings/): a pattern says where the page went.
  for (const m of text.matchAll(PATH_IN_REGEXP)) add(m[1].split("\\/").join("/"), true);
  return [...out.values()];
}

/** Does a path a spec names show this route file's page? Its layouts do not count. */
export function opens(path, segments) {
  if (path.segments.length > segments.length) return false;
  if (!path.open && path.segments.length !== segments.length) return false;
  return path.segments.every((s, i) => segments[i] === "$" || segments[i] === s);
}

// ───────────────────────────── what a change took away ────────────────────────

const LITERAL = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`|>([^<>{}\n]+)</g;

/**
 * The texts in these lines a spec could be looking for: what is in quotes or
 * between tags, when it reads as words, a path or a code — not as a name of the
 * program's own.
 */
export function literalsIn(lines) {
  const out = new Set();
  for (const line of lines)
    for (const m of line.matchAll(LITERAL))
      for (const piece of (m[1] ?? m[2] ?? m[3] ?? m[4]).split(/\$\{[^}]*\}/)) {
        const text = piece.trim();
        if (text.length < 4 || !/\p{L}/u.test(text)) continue;
        // Between tags only words count: in TypeScript «>): Promise<» is no text.
        if (m[4] !== undefined && !/[^\x00-\x7f]/.test(text)) continue;
        if (/^(@\/|\.\.?\/|https?:)/.test(text)) continue;
        // Words of a human language, or something with a shape: «not_allowed», «/shop/sell».
        if (/[^\x00-\x7f]/.test(text) || /[ _/:-]/.test(text) || text.length >= 12) out.add(text);
      }
  return out;
}

const SQL_FUNCTION =
  /\bfunction\s+(?:if\s+(?:not\s+)?exists\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?\s*\(/gi;

/** The functions an SQL text defines, replaces or drops. */
export function sqlFunctions(text) {
  const out = new Set();
  for (const m of text.replace(/--[^\n]*/g, "").matchAll(SQL_FUNCTION)) out.add(m[1].toLowerCase());
  return out;
}

/** `export function name(` … up to the next top-level export: name → its text. */
export function exportedFunctions(text) {
  const out = new Map();
  const starts = [
    ...text.matchAll(/^export\s+(?:async\s+)?(?:function\s+|const\s+)([A-Za-z0-9_]+)/gm),
  ];
  starts.forEach((m, i) => {
    out.set(m[1], text.slice(m.index, starts[i + 1]?.index ?? text.length).trimEnd());
  });
  return out;
}

/**
 * The exported functions that differ between two texts of a helper file, and
 * whether anything outside them does (then every spec that imports it counts).
 */
export function changedExports(before, after) {
  const a = exportedFunctions(before);
  const b = exportedFunctions(after);
  const names = [...new Set([...a.keys(), ...b.keys()])].filter((n) => a.get(n) !== b.get(n));
  // What is left without them, the imports aside: a new import breaks no spec.
  const rest = (text, fns) =>
    [...fns.values()]
      .reduce((t, body) => t.replace(body, ""), text)
      .replace(/^import\b[^;]*;\s*$/gm, "")
      .trim();
  return { names, rest: rest(before, a) !== rest(after, b) };
}

const identifiers = (text) => new Set(text.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? []);

// ───────────────────────────── the repository as it is ────────────────────────

/** The specs, the pages and the calls of the checkout at `root`. */
export function survey(root = ROOT) {
  const routes = walk(root, "src/routes", (p) => /\.(tsx|ts)$/.test(p))
    .map((file) => ({ file, segments: routeSegments(file) }))
    .filter((r) => r.segments);

  // A helper of e2e/support acts for the spec that calls it: its text counts
  // as that spec's (the «Войти» that signIn presses is in every spec that signs in).
  const helpers = new Map();
  for (const file of walk(root, "e2e/support", (p) => p.endsWith(".ts")))
    for (const [name, text] of exportedFunctions(read(root, file)))
      helpers.set(name, { file, text });

  const specs = new Map();
  for (const file of walk(root, "e2e", (p) => p.endsWith(".spec.ts"))) {
    const name = file.slice(4);
    let text = read(root, file);
    const names = identifiers(text);
    const uses = new Set();
    for (let grew = true; grew;) {
      grew = false;
      for (const [fn, h] of helpers)
        if (!uses.has(fn) && names.has(fn)) {
          uses.add(fn);
          text += `\n${h.text}`;
          for (const w of identifiers(h.text)) names.add(w);
          grew = true;
        }
    }
    specs.set(name, { parts: partsOf(name), text, names, uses, paths: pathsIn(text) });
  }

  // What the site's code calls in the database: function → the files that call it.
  const callers = new Map();
  for (const file of walk(root, "src", (p) => /\.(ts|tsx)$/.test(p)))
    for (const m of read(root, file).matchAll(
      /\brpc\s*(?:<[^>(]*>)?\(\s*["'`]([A-Za-z0-9_]+)["'`]/g,
    ))
      callers.set(m[1], [...(callers.get(m[1]) ?? []), file]);
  return { root, routes, specs, helpers, callers };
}

// ───────────────────────────── the answer ─────────────────────────────────────

/**
 * The specs a change runs.
 *   changes: [{ file, removed: [lines], added: [lines], before, after }] — the
 *   two texts only for a helper file of e2e/support
 * → { mode: "none" | "some" | "all", specs: [...], why: [{ file, verdict, notes, specs }] };
 *   `unknown: true` on a file no rule places
 */
export function select(changes, world, rules) {
  const isNone = matcher(rules.none);
  const isAll = matcher(rules.all);
  const isTexts = matcher(rules.texts);
  const every = [...world.specs.keys()];
  const shell = every.filter((s) => (rules.shell ?? []).includes(s));
  const few = rules.fewSpecs ?? 12;
  const picked = new Set();
  const why = [];
  let all = false;

  // The specs that share the most words with the path: for XpShare.tsx that is
  // xp-share.spec.ts alone, for xp.ts every spec of «xp».
  const byParts = (path) => {
    const parts = partsOf(path);
    const shared = (s) => [...world.specs.get(s).parts].filter((p) => parts.has(p)).length;
    const most = Math.max(0, ...every.map(shared));
    return most ? every.filter((s) => shared(s) === most) : [];
  };
  // A text in a few specs is theirs; one in many («Войти», «/admin») belongs to
  // the site's frame, and the main path meets it too.
  const byText = (change) => {
    const gone = literalsIn(change.removed ?? []);
    for (const kept of literalsIn(change.added ?? [])) gone.delete(kept);
    const out = new Set();
    for (const text of gone) {
      const specs = every.filter((s) => world.specs.get(s).text.includes(text));
      for (const s of specs.length > few ? shell : specs) out.add(s);
    }
    return [...out];
  };

  for (const change of changes) {
    const file = change.file;
    const found = new Set();
    const notes = [];
    const add = (note, specs) => {
      if (!specs.length) return;
      notes.push(`${note}: ${specs.length}`);
      for (const s of specs) found.add(s);
    };
    const done = (verdict, note, unknown = false) => {
      if (note) notes.push(note);
      if (verdict === "all") all = true;
      for (const s of found) picked.add(s);
      why.push({ file, verdict, notes, specs: [...found].sort(), ...(unknown && { unknown }) });
    };
    const listed = Object.entries(rules.specs ?? {}).filter(([g]) => globToRegExp(g).test(file));

    if (/^e2e\/[^/]+\.spec\.ts$/.test(file)) {
      add("the spec itself", every.includes(file.slice(4)) ? [file.slice(4)] : []);
      done("some");
    } else if (listed.length) {
      const names = listed.flatMap(([, globs]) => globs.map(globToRegExp));
      add(
        "impact.json, «specs»",
        every.filter((s) => names.some((re) => re.test(s))),
      );
      done("some");
    } else if (isAll(file)) done("all", "impact.json, «all»");
    else if (isNone(file)) done("none", "impact.json, «none»");
    else if (/^e2e\/support\/[^/]+\.ts$/.test(file)) {
      // A helper: the specs that call what changed in it.
      const after =
        change.after ?? (existsSync(join(world.root, file)) ? read(world.root, file) : "");
      const { names, rest } = changedExports(change.before ?? "", after);
      if (rest) done("all", "more than its exported functions changed");
      else {
        add(
          `call ${names.join(", ")}`,
          every.filter((s) => names.some((n) => world.specs.get(s).names.has(n))),
        );
        done("some");
      }
    } else if (isTexts(file)) {
      // The texts of every page in one file: only the specs that look for one.
      add("look for what it took away", byText(change));
      done(found.size ? "some" : "none");
    } else if (file.startsWith("src/")) {
      add("same part of the site", byParts(file));
      add("look for what it took away", byText(change));
      const route = world.routes.find((r) => r.file === file);
      if (route) {
        const visit = every.filter((s) =>
          world.specs.get(s).paths.some((p) => opens(p, route.segments)),
        );
        if (visit.length <= few) add("open this page", visit);
      }
      if (!found.size) add("no spec of its own: the site's frame", shell);
      done("some");
    } else if (/^supabase\/migrations\/.*\.sql$/.test(file)) {
      const text = existsSync(join(world.root, file)) ? read(world.root, file) : "";
      const fns = [...sqlFunctions(text)];
      add("same part of the site", byParts(file.replace(/^.*\/\d+_/, "")));
      add(
        "call its functions",
        every.filter((s) => fns.some((f) => world.specs.get(s).names.has(f))),
      );
      const callers = [...new Set(fns.flatMap((f) => world.callers.get(f) ?? []))];
      add("specs of the code that calls its functions", [...new Set(callers.flatMap(byParts))]);
      add("look for what it took away", byText(change));
      if (found.size) done("some");
      else done("all", "nothing is seen to use what it changes");
    } else if (/^supabase\/functions\/[^/]+\//.test(file)) {
      // telegram-notify/shop.ts: the specs of «shop» among those that run
      // telegram-notify; its index.ts: all that run it.
      const fn = file.split("/")[2];
      const users = every.filter((s) => world.specs.get(s).text.includes(fn));
      const parts = partsOf(file.split("/").slice(3).join("/"));
      const own = users.filter((s) => [...world.specs.get(s).parts].some((p) => parts.has(p)));
      add(
        own.length ? "run the function, same part of the site" : "run the function",
        own.length ? own : users,
      );
      add("same part of the site", byParts(fn));
      add("look for what it took away", byText(change));
      if (found.size) done("some");
      else done("all", "no spec is seen to use it");
    } else done("all", "a path the selection does not know", true);
  }

  if (all) return { mode: "all", specs: every, why };
  if (!picked.size) return { mode: "none", specs: [], why };
  for (const s of rules.always ?? []) if (world.specs.has(s)) picked.add(s);
  return { mode: "some", specs: [...picked].sort(), why };
}

export const rulesOf = (root = ROOT) => JSON.parse(read(root, "e2e/impact.json"));

// ───────────────────────────── git ────────────────────────────────────────────

/** What changed between two commits, as `select` takes it. */
export function changesBetween(root, base, head = "HEAD") {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  const changes = new Map();
  let cur = null;
  for (const line of git("diff", "-U0", "--no-renames", "--no-color", base, head).split("\n")) {
    const start = /^diff --git a\/(.+) b\/\1$/.exec(line);
    if (start) {
      cur = { file: start[1], removed: [], added: [], before: null, after: null };
      changes.set(cur.file, cur);
    } else if (!cur || line.startsWith("---") || line.startsWith("+++")) continue;
    else if (line.startsWith("-")) cur.removed.push(line.slice(1));
    else if (line.startsWith("+")) cur.added.push(line.slice(1));
  }
  const show = (rev, file) => {
    try {
      return git("show", `${rev}:${file}`);
    } catch {
      return "";
    }
  };
  for (const c of changes.values())
    if (/^e2e\/support\/[^/]+\.ts$/.test(c.file)) {
      c.before = show(base, c.file);
      c.after = show(head, c.file);
    }
  return [...changes.values()];
}

function main(args) {
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const base = opt("--base");
  if (!base) {
    console.error("usage: node support/impact.mjs --base <rev> [--head <rev>] [--explain]");
    process.exit(2);
  }
  const world = survey();
  const result = select(changesBetween(ROOT, base, opt("--head") ?? "HEAD"), world, rulesOf());
  if (!args.includes("--explain")) return console.log(JSON.stringify(result));
  for (const w of result.why)
    console.log(
      `${w.verdict.padEnd(4)} ${w.file}${w.notes.length ? `: ${w.notes.join("; ")}` : ""}`,
    );
  console.log(`\n${result.mode}: ${result.specs.length} of ${world.specs.size} specs`);
  if (result.mode === "some") console.log(result.specs.join(" "));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
