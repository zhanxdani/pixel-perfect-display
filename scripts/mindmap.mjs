/**
 * The mind maps of the README (docs/mindmaps/README.md). A map is one data
 * file, docs/mindmaps/<slug>.json; the page that draws it is the same for
 * every map, docs/mindmaps/template.html. For each data file this writes
 *
 *   docs/<slug>-mindmap.html          the interactive page, one file, no network
 *   docs/images/<slug>-mindmap.webp   its picture, drawn by the page itself
 *
 *   node scripts/mindmap.mjs            # every map: page and picture
 *   node scripts/mindmap.mjs product    # one map
 *   node scripts/mindmap.mjs --check    # the data is sound and the pages are
 *                                       # the ones the data gives; no browser
 *
 * Before anything is written the data is checked: ids are unique, «related»
 * points at nodes that exist, and every path in «files» is in the repository.
 * The picture needs Playwright with its Chromium (`npm i -D playwright` or
 * the e2e folder's install).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAPS = join(ROOT, "docs/mindmaps");
/** The picture's width in pixels; the height follows the map. */
const PICTURE_WIDTH = 2400;
/** The page draws branches three levels deep and has eight branch colours. */
const MAX_DEPTH = 3;
const COLOURS = 8;

function fail(message) {
  console.error(message);
  process.exit(1);
}

const flags = process.argv.slice(2).filter((a) => a.startsWith("--"));
const wanted = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const unknown = flags.filter((f) => f !== "--check");
if (unknown.length) fail(`Unknown option ${unknown.join(", ")}: only --check is known`);
const checkOnly = flags.includes("--check");

const slugs = readdirSync(MAPS)
  .filter((name) => name.endsWith(".json"))
  .map((name) => name.slice(0, -".json".length))
  .sort();
for (const slug of wanted) {
  if (!slugs.includes(slug)) fail(`No docs/mindmaps/${slug}.json; there are: ${slugs.join(", ")}`);
}

/** «*» in the file's name stands for any run of characters: src/routes/sitemap*.ts. */
function inRepository(path) {
  if (!path.includes("*")) return existsSync(join(ROOT, path));
  const folder = join(ROOT, dirname(path));
  const literal = (text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const name = new RegExp(`^${basename(path).split("*").map(literal).join(".*")}$`);
  return existsSync(folder) && readdirSync(folder).some((entry) => name.test(entry));
}

/** Everything wrong with a map's data, as lines for a person. */
function problems(slug, map) {
  const found = [];
  for (const key of ["heading", "title", "searchPlaceholder"]) {
    if (typeof map[key] !== "string" || !map[key]) found.push(`«${key}» is missing`);
  }
  if (map.slug !== slug) found.push(`«slug» is «${map.slug}», the file is ${slug}.json`);
  if (!map.root || map.root.id !== "root") return [...found, "the root node's id must be «root»"];

  const ids = new Set();
  const nodes = [];
  (function walk(node, depth) {
    nodes.push(node);
    const where = `node «${node.id}»`;
    if (typeof node.id !== "string" || !node.id) found.push(`a node at depth ${depth} has no id`);
    else if (ids.has(node.id)) found.push(`${where}: the id is used twice`);
    ids.add(node.id);
    if (!node.name) found.push(`${where}: no «name»`);
    if (!node.summary) found.push(`${where}: no «summary»`);
    if (depth > MAX_DEPTH) found.push(`${where}: deeper than ${MAX_DEPTH} levels`);
    if (depth === 1 && node.side !== -1 && node.side !== 1) {
      found.push(`${where}: a branch needs «side»: -1 (left) or 1 (right)`);
    }
    const colourFrom = depth === 0 ? 0 : 1;
    if (!Number.isInteger(node.color) || node.color < colourFrom || node.color > COLOURS) {
      found.push(`${where}: «color» must be ${colourFrom}–${COLOURS}`);
    }
    for (const child of node.children ?? []) walk(child, depth + 1);
  })(map.root, 0);

  for (const node of nodes) {
    for (const id of node.related ?? []) {
      if (!ids.has(id))
        found.push(`node «${node.id}»: «related» names «${id}», which is not a node`);
    }
    for (const path of node.files ?? []) {
      if (!inRepository(path)) found.push(`node «${node.id}»: «${path}» is not in the repository`);
    }
  }
  return found;
}

function page(slug, map) {
  // The data sits inside a <script>: nothing in it may close the element.
  const data = JSON.stringify(map).replaceAll("<", "\\u003c");
  const title = map.title.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
  const notice = `Written by scripts/mindmap.mjs from docs/mindmaps/${slug}.json and docs/mindmaps/template.html: change those, not this file.`;
  // Functions as replacements: the data's «$» must not be read as a pattern.
  return readFileSync(join(MAPS, "template.html"), "utf8")
    .replace("__MINDMAP_NOTICE__", () => notice)
    .replace("__MINDMAP_TITLE__", () => title)
    .replace("__MINDMAP_DATA__", () => data);
}

function playwright() {
  const here = createRequire(import.meta.url);
  try {
    return here("playwright");
  } catch {
    try {
      return createRequire(join(ROOT, "e2e/package.json"))("@playwright/test");
    } catch {
      fail("Playwright is not installed (npm i -D playwright, or npm ci in e2e/)");
    }
  }
}

/** The page's own «Скачать → PNG» drawing, every branch open, saved as WebP. */
async function picture(browser, htmlPath) {
  const tab = await browser.newPage();
  await tab.goto(pathToFileURL(htmlPath).href);
  const dataUrl = await tab.evaluate(async (targetWidth) => {
    /* global buildStandaloneSvg, expanded, nodeMap */
    for (const [id, node] of nodeMap) if (node.children?.length) expanded.add(id);
    const { svg, width, height } = buildStandaloneSvg();
    const ratio = targetWidth / width;
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = Math.round(height * ratio);
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await image.decode();
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/webp", 0.9);
  }, PICTURE_WIDTH);
  await tab.close();
  if (!dataUrl.startsWith("data:image/webp;base64,")) fail("The browser did not give a WebP");
  return Buffer.from(dataUrl.slice("data:image/webp;base64,".length), "base64");
}

const chosen = wanted.length ? wanted : slugs;
const pages = new Map();
const broken = [];
for (const slug of chosen) {
  const map = JSON.parse(readFileSync(join(MAPS, `${slug}.json`), "utf8"));
  const found = problems(slug, map);
  for (const line of found) broken.push(`docs/mindmaps/${slug}.json: ${line}`);
  if (!found.length) pages.set(slug, page(slug, map));
}
if (broken.length) fail(broken.join("\n"));

if (checkOnly) {
  const stale = [...pages].filter(([slug, html]) => {
    const path = join(ROOT, `docs/${slug}-mindmap.html`);
    return !existsSync(path) || readFileSync(path, "utf8") !== html;
  });
  if (stale.length) {
    fail(
      stale.map(([slug]) => `docs/${slug}-mindmap.html is not what its data gives`).join("\n") +
        "\nRun: node scripts/mindmap.mjs",
    );
  }
  console.log(`Mind maps are sound: ${chosen.join(", ")}`);
} else {
  const { chromium } = playwright();
  const browser = await chromium.launch();
  for (const [slug, html] of pages) {
    const htmlPath = join(ROOT, `docs/${slug}-mindmap.html`);
    writeFileSync(htmlPath, html);
    const webp = await picture(browser, htmlPath);
    writeFileSync(join(ROOT, `docs/images/${slug}-mindmap.webp`), webp);
    console.log(`docs/${slug}-mindmap.html, docs/images/${slug}-mindmap.webp`);
  }
  await browser.close();
}
