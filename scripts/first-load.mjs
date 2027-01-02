/*
 * What a visitor downloads before the page works (docs/seo.md, «Скорость»):
 * the site's JavaScript for the first page of a visit, compressed, after
 * `bun run build`. «Checks» runs it, so the first load does not grow
 * unnoticed (health audit HA-0082):
 *
 *   node scripts/first-load.mjs
 *
 * It takes the build's own list of files (the TanStack Start manifest), adds
 * everything those files import at once and the texts of the page's language.
 * Fails when a page is over its limit, when a page brings the texts of
 * another language, or the staff's texts (src/i18n/staffTexts.ts), or when the
 * catalog brings its filter sheet, which comes after the page.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

/** KB of gzip a page may load at first. Raise it only on purpose, with the reason in the pull request. */
const LIMITS_KB = { "/": 575, "/en/": 570, "/ky/": 580, "/tours/": 525, "/en/tours/$slug": 555 };

const OUT = resolve(
  process.argv[2] ?? join(fileURLToPath(new URL("..", import.meta.url)), ".output"),
);
const SERVER = join(OUT, "server");
const ASSETS = join(OUT, "public/assets");
const KB = 1024;

const fail = (text) => {
  console.error(text);
  process.exitCode = 1;
};

const manifestFile = readdirSync(SERVER).find((f) => f.startsWith("_tanstack-start-manifest"));
if (!manifestFile) throw new Error(`No start manifest in ${SERVER}: run «bun run build» first`);
const { tsrStartManifest } = await import(pathToFileURL(join(SERVER, manifestFile)).href);
const { routes } = tsrStartManifest();

const assets = readdirSync(ASSETS).filter((f) => f.endsWith(".js"));
const code = new Map(assets.map((f) => [f, readFileSync(join(ASSETS, f), "utf8")]));
const size = new Map(assets.map((f) => [f, gzipSync(code.get(f)).length]));

/** The texts of a language, a file of its own: named after src/i18n/<lang>.ts. */
const textsOf = (lang) => {
  const found = assets.filter((f) => new RegExp(`^${lang}-[\\w-]{8}\\.js$`).test(f));
  if (found.length !== 1)
    fail(`${found.length} files with the texts of «${lang}», one is expected`);
  return found[0];
};
const texts = { ru: textsOf("ru"), en: textsOf("en"), ky: textsOf("ky") };
const staff = assets.filter((f) => /^staffTexts-[\w-]{8}\.js$/.test(f));
if (staff.length !== 1) fail(`${staff.length} files with the staff's texts, one is expected`);

/** Files with everything they import at once (import(…) is not counted). */
function withImports(files) {
  const all = new Set();
  const visit = (file) => {
    if (!file || all.has(file) || !code.has(file)) return;
    all.add(file);
    for (const m of code.get(file).matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)) visit(m[1]);
  };
  files.forEach(visit);
  return all;
}

/** A file of the list by its name in assets/. One that is not there: the list has changed, and nothing would be counted. */
const name = (path) => {
  const file = (typeof path === "string" ? path : path.href).replace(/^.*\/assets\//, "");
  if (!code.has(file))
    throw new Error(`The start manifest names ${file}, the build has no such file`);
  return file;
};
const entry = (routes.__root__.scripts ?? []).flatMap((s) => (s.attrs?.src ? [s.attrs.src] : []));
if (!entry.length) throw new Error("The start manifest names no script the site starts with");
const pageFiles = (route, lang) =>
  withImports([
    ...entry.map(name),
    ...(routes.__root__.preloads ?? []).map(name),
    ...(route.preloads ?? []).map(name),
    texts[lang],
  ]);

/** The bottom sheet (vaul with a dialog of its own): loaded for the phone's filters once the page is up. */
const sheet = assets.filter((f) => /^drawer-[\w-]{8}\.js$/.test(f));
if (sheet.length !== 1) fail(`${sheet.length} files with the bottom sheet, one is expected`);

for (const [page, limit] of Object.entries(LIMITS_KB)) {
  const route = routes[page];
  if (!route) {
    fail(`No page ${page} in the build`);
    continue;
  }
  const files = pageFiles(route, /^\/(en|ky)\//.exec(page)?.[1] ?? "ru");
  const total = [...files].reduce((sum, f) => sum + size.get(f), 0) / KB;
  const top = [...files].sort((a, b) => size.get(b) - size.get(a)).slice(0, 6);
  console.log(
    `${page} — ${total.toFixed(0)} KB of ${limit}, ${files.size} files: ` +
      top.map((f) => `${f} ${(size.get(f) / KB).toFixed(0)}`).join(", "),
  );
  if (total > limit)
    fail(`${page} loads ${total.toFixed(0)} KB of JavaScript, the limit is ${limit}`);
  for (const f of sheet) if (files.has(f)) fail(`${page} brings the bottom sheet (${f})`);
}

// Every page a visitor opens: only its own language, none of the staff's texts.
const PRIVATE = /^\/(admin|organizer|shop-cabinet|hotel-cabinet|checkin|dev|(en|ky)\/dev)(\/|$)/;
for (const [page, route] of Object.entries(routes)) {
  if (PRIVATE.test(page) || !route.preloads?.length) continue;
  const lang = /^\/(en|ky)(\/|$)/.exec(page)?.[1] ?? "ru";
  const files = pageFiles(route, lang);
  for (const other of Object.keys(texts)) {
    if (other !== lang && files.has(texts[other])) fail(`${page} brings the texts of «${other}»`);
  }
  for (const f of staff) if (files.has(f)) fail(`${page} brings the staff's texts (${f})`);
}
