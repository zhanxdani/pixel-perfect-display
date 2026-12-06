/**
 * The link previews of the achievement pages /u/<ник>/a/<код> (docs/xp.md,
 * «Превью ссылки»): one JPEG 1200 × 630 per achievement and language, without
 * the nick, into public/og/achievements/<lang>/<code>.jpg, and _default.jpg —
 * the generic medal for an achievement added later. Photographs the dev-only
 * page /dev/og of a running `vite dev` (src/components/xp/AchievementOgCard.tsx),
 * which reads the names from get_xp_catalog() — production's with `bun run dev`.
 *
 *   bun run dev &   # http://localhost:8080
 *   node scripts/og-achievements.mjs --site http://localhost:8080
 *
 * Options:
 *   --site    the running dev server (http://localhost:8080)
 *   --codes   comma-separated codes (every code of src/lib/leagues.ts and _default)
 *   --out     the folder (public/og/achievements)
 * Needs Playwright with its Chromium (`npm i -D playwright` or the e2e
 * folder's install). Run it again after a new achievement, a new icon or a
 * new name in the catalog, and commit the pictures.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OPTIONS = ["site", "codes", "out"];
const LANGS = ["ru", "en", "ky"];
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  const eq = a.indexOf("=");
  const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
  if (!a.startsWith("--") || !OPTIONS.includes(name))
    fail(`unknown option ${a} (${OPTIONS.join(", ")})`);
  args[name] = eq > 0 ? a.slice(eq + 1) : process.argv[++i];
}
function fail(message) {
  console.error(`og-achievements: ${message}`);
  process.exit(1);
}

const site = (args.site ?? "http://localhost:8080").replace(/\/$/, "");
const out = join(ROOT, args.out ?? "public/og/achievements");
const leagues = readFileSync(join(ROOT, "src/lib/leagues.ts"), "utf8");
const block = leagues.match(/ACHIEVEMENT_CODES = \[([\s\S]*?)\] as const/);
if (!block) fail("ACHIEVEMENT_CODES not found in src/lib/leagues.ts");
const codes = args.codes
  ? args.codes.split(",")
  : [...[...block[1].matchAll(/"([a-z0-9_]+)"/g)].map((m) => m[1]), "_default"];

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  try {
    ({ chromium } = createRequire(join(ROOT, "e2e/package.json"))("@playwright/test"));
  } catch {
    fail("Playwright is not installed (npm i -D playwright, or npm ci in e2e/)");
  }
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const lang of LANGS) {
    mkdirSync(join(out, lang), { recursive: true });
    for (const code of codes) {
      const url = `${site}/dev/og?code=${encodeURIComponent(code)}&lang=${lang}`;
      await page.goto(url, { waitUntil: "networkidle" });
      const missing = page.getByTestId("og-missing");
      const card = page.locator("#og[data-ready=true]");
      await Promise.race([card.waitFor({ timeout: 30_000 }), missing.waitFor({ timeout: 30_000 })]);
      if (await missing.isVisible()) fail(`${code}: not in the catalog of ${site}`);
      await page.evaluate(() => document.fonts.ready);
      const file = join(out, lang, `${code}.jpg`);
      await card.screenshot({ path: file, type: "jpeg", quality: 86, animations: "disabled" });
      console.log(file);
    }
  }
} finally {
  await browser.close();
}
