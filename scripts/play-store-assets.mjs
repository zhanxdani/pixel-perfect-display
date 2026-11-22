/**
 * Pictures for the Google Play listing (docs/android-app.md, «Материалы для
 * карточки»): the feature graphic 1024 × 500 in ru / en / ky and phone
 * screenshots 1080 × 1920 of the live site. Writes JPEGs into android/store.
 *
 *   node scripts/play-store-assets.mjs                      # both
 *   node scripts/play-store-assets.mjs --what feature
 *   node scripts/play-store-assets.mjs --what screenshots \
 *     --pages "/,/tours,/tours/konnyi-tur-k-ozeru-son-kol,/tours/dzhip-tur-na-issyk-kul,/contests"
 *
 * Options:
 *   --what     feature | screenshots | all (all)
 *   --site     the site to photograph (https://tourricon.com)
 *   --pages    comma-separated paths, in the order of the listing
 *   --out      the folder (android/store)
 * Needs Playwright with its Chromium (`npm i -D playwright` or the e2e
 * folder's install).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OPTIONS = ["what", "site", "pages", "out"];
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
  console.error(`play-store-assets: ${message}`);
  process.exit(1);
}

const what = args.what ?? "all";
if (!["feature", "screenshots", "all"].includes(what))
  fail("--what is feature, screenshots or all");
const site = (args.site ?? "https://tourricon.com").replace(/\/$/, "");
const out = join(ROOT, args.out ?? "android/store");
const pages = (
  args.pages ?? "/,/tours,/tours/konnyi-tur-k-ozeru-son-kol,/tours/dzhip-tur-na-issyk-kul,/contests"
).split(",");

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

/* ---------------- the feature graphic ---------------- */

const FEATURE_TEXT = {
  ru: {
    tagline: "Туры по Кыргызстану от местных гидов",
    places: "Иссык-Куль · Сон-Куль · Ала-Арча · горы",
  },
  en: {
    tagline: "Tours in Kyrgyzstan from local guides",
    places: "Issyk-Kul · Song-Kul · Ala-Archa · mountains",
  },
  ky: {
    tagline: "Кыргызстан боюнча турлар жергиликтүү гиддерден",
    places: "Ысык-Көл · Соң-Көл · Ала-Арча · тоолор",
  },
};

function featureHtml(lang) {
  const t = FEATURE_TEXT[lang];
  const mark = readFileSync(join(ROOT, "src/components/ramMarkPaths.ts"), "utf8");
  const viewBox = mark.match(/RAM_MARK_VIEWBOX = "([^"]+)"/)[1];
  const paths = [...mark.matchAll(/"(M[^"]+)"/g)].map((m) => `<path d="${m[1]}"/>`).join("");
  const data = (file, type) =>
    `data:${type};base64,${readFileSync(join(ROOT, file)).toString("base64")}`;
  const cyrillic = data("src/assets/fonts/manrope-cyrillic.woff2", "font/woff2");
  const latin = data("src/assets/fonts/manrope-latin.woff2", "font/woff2");
  const ram = data("public/partners/become-partner-ram-720.webp", "image/webp");
  const fade = "radial-gradient(ellipse 62% 70% at 58% 46%,#000 62%,transparent 100%)";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:Manrope;src:url(${cyrillic}) format("woff2");font-weight:200 800;unicode-range:U+0400-04FF}
@font-face{font-family:Manrope;src:url(${latin}) format("woff2");font-weight:200 800;unicode-range:U+0000-00FF,U+2000-206F}
html,body{margin:0;width:1024px;height:500px;overflow:hidden}
body{font-family:Manrope,sans-serif;background:#FAFAF7;position:relative}
.ram{position:absolute;right:0;bottom:-24px;height:540px;mix-blend-mode:multiply;-webkit-mask-image:${fade};mask-image:${fade}}
.text{position:absolute;left:64px;top:0;bottom:0;width:560px;display:flex;flex-direction:column;justify-content:center}
.word{display:inline-flex;align-items:baseline;font-size:92px;font-weight:800;letter-spacing:-0.02em;color:#17181A;line-height:1}
.word svg{height:.74em;width:1.25em;margin:0 .02em;color:#0F6E74;overflow:visible}
.tag{margin-top:26px;font-size:${lang === "ky" ? 34 : 38}px;font-weight:700;line-height:1.15;color:#17181A}
.places{margin-top:22px;align-self:flex-start;padding:10px 18px;border-radius:999px;background:#0F6E74;color:#fff;font-size:21px;font-weight:600}
</style></head><body><img class="ram" src="${ram}" alt=""><div class="text">
<div class="word">Tou<svg viewBox="${viewBox}" fill="currentColor">${paths}</svg>icon</div>
<div class="tag">${t.tagline}</div><div class="places">${t.places}</div></div></body></html>`;
}

/* ---------------- run ---------------- */

const browser = await chromium.launch();
try {
  if (what !== "screenshots") {
    mkdirSync(out, { recursive: true });
    const page = await browser.newPage({ viewport: { width: 1024, height: 500 } });
    for (const lang of Object.keys(FEATURE_TEXT)) {
      await page.setContent(featureHtml(lang), { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const file = join(out, `feature-graphic-${lang}.jpg`);
      await page.screenshot({ path: file, type: "jpeg", quality: 92 });
      console.log(file);
    }
    await page.close();
  }

  if (what !== "feature") {
    const dir = join(out, "screenshots-ru");
    mkdirSync(dir, { recursive: true });
    // A phone: 360 × 640 at 3× — 1080 × 1920, the 9 : 16 Google Play takes.
    const context = await browser.newContext({
      viewport: { width: 360, height: 640 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
      userAgent:
        "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
    });
    // The sign-in card and the ram helper cover the page: not on the pictures.
    await context.addInitScript(() => {
      try {
        localStorage.setItem("tourricon:install-dismissed", new Date().toISOString());
      } catch {}
      const style = document.createElement("style");
      style.textContent =
        "[data-testid=auth-bar],[data-testid=kochkor-button],[data-testid=kochkor-teaser]{display:none!important}";
      document.addEventListener("DOMContentLoaded", () => document.head.appendChild(style));
    });
    for (const [i, path] of pages.entries()) {
      const page = await context.newPage();
      await page.goto(site + path, { waitUntil: "networkidle", timeout: 60_000 });
      await page.waitForTimeout(2500);
      const name = path.replace(/^\/+|\/+$/g, "").replace(/[/?=&]+/g, "-") || "home";
      const file = join(dir, `${String(i + 1).padStart(2, "0")}-${name}.jpg`);
      await page.screenshot({ path: file, type: "jpeg", quality: 90 });
      console.log(file);
      await page.close();
    }
    await context.close();
  }
} finally {
  await browser.close();
}
