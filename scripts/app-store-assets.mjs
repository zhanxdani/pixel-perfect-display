/**
 * The App Store card (docs/ios-app-store.md, «Скриншоты»): checks the texts of
 * ios/store/listing.md against Apple's limits and makes the pictures out of
 * the simulator's screenshots — a caption over a phone, in both sizes App
 * Store Connect takes.
 *
 *   node scripts/app-store-assets.mjs --what check
 *   node scripts/app-store-assets.mjs --what pictures --shots <folder>
 *
 * Options:
 *   --what     check | pictures | all (all)
 *   --shots    a folder with ru/ and en/, in each one PNG of the simulator per
 *              picture: tours.png, tour.png, … (SHOTS below)
 *   --out      where the pictures go (ios/store)
 * Needs Playwright with its Chromium for the pictures.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OPTIONS = ["what", "shots", "out"];
const args = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const name = process.argv[i].replace(/^--/, "");
  if (!process.argv[i].startsWith("--") || !OPTIONS.includes(name) || !process.argv[i + 1])
    fail(`unknown option ${process.argv[i]} (${OPTIONS.join(", ")})`);
  args[name] = process.argv[i + 1];
}
function fail(message) {
  console.error(`app-store-assets: ${message}`);
  process.exit(1);
}
const what = args.what ?? "all";
if (!["check", "pictures", "all"].includes(what)) fail("--what is check, pictures or all");
const out = join(ROOT, args.out ?? "ios/store");

/** The pictures in the card's order, their captions and grounds. */
const SHOTS = [
  { name: "tours", ground: "teal", ru: "Туры от местных гидов", en: "Tours from local guides" },
  { name: "tour", ground: "light", ru: "Программа, цена и даты", en: "Programme, price and dates" },
  {
    name: "map",
    ground: "teal",
    ru: "Куда поехать — видно на карте",
    en: "See where to go on the map",
  },
  {
    name: "ticket",
    ground: "light",
    ru: "Билет всегда с собой",
    en: "Your ticket is always with you",
  },
  { name: "trail", ground: "night", ru: "В походе — и без сети", en: "On the trail, even offline" },
  { name: "passport", ground: "light", ru: "Штамп за каждое место", en: "A stamp for every place" },
  {
    name: "quiz",
    ground: "teal",
    ru: "Какой вы путешественник?",
    en: "What kind of traveller are you?",
  },
];
const SIZES = [
  { folder: "6.9", width: 1320, height: 2868 },
  { folder: "6.3", width: 1206, height: 2622 },
];
const LANGS = ["ru", "en"];

/* ---------------- the check ---------------- */

function check() {
  const text = readFileSync(join(ROOT, "ios/store/listing.md"), "utf8");
  const blocks = new Map(
    [...text.matchAll(/^```text (\S+) (\S+)\n([\s\S]*?)\n```$/gm)].map((m) => [
      `${m[1]} ${m[2]}`,
      m[3],
    ]),
  );
  const problems = [];
  const field = (name, lang) => {
    const found = blocks.get(`${name} ${lang}`);
    if (!found) problems.push(`${name} (${lang}) is missing`);
    return found ?? "";
  };
  const atMost = (name, lang, limit, unit, size) => {
    console.log(`${name} ${lang}: ${size} of ${limit} ${unit}`);
    if (size > limit) problems.push(`${name} (${lang}): ${size} ${unit}, Apple takes ${limit}`);
  };
  const bytes = (s) => Buffer.byteLength(s, "utf8");

  for (const lang of LANGS) {
    for (const [name, limit] of [
      ["name", 30],
      ["subtitle", 30],
      ["promo", 170],
    ])
      atMost(name, lang, limit, "characters", [...field(name, lang)].length);
    // The battle's line is added while the battle is on: it must fit as well.
    const description = `${field("description", lang)}\n${field("battle", lang)}`;
    atMost("description", lang, 4000, "characters", [...description].length);
    for (const name of ["name", "subtitle", "promo", "description", "keywords"])
      if (/android|google play|huawei/i.test(field(name, lang)))
        problems.push(`${name} (${lang}) names another platform (guideline 2.3.10)`);
  }

  // Keywords: 100 bytes in Apple's reference, 100 characters in practice for
  // some; each longer than two characters and not a word of the name.
  atMost("keywords", "ru", 100, "bytes", bytes(field("keywords", "ru")));
  atMost("keywords", "en", 100, "bytes", bytes(field("keywords", "en")));
  atMost("keywords-long", "ru", 100, "characters", [...field("keywords-long", "ru")].length);
  for (const [name, lang] of [
    ["keywords", "ru"],
    ["keywords-long", "ru"],
    ["keywords", "en"],
  ]) {
    const title = `${field("name", lang)} ${field("subtitle", lang)}`.toLowerCase();
    const used = title.split(/[^\p{L}]+/u).filter(Boolean);
    const words = field(name, lang).split(",");
    for (const word of words) {
      if (word !== word.trim()) problems.push(`${name} (${lang}): a space around «${word}»`);
      if ([...word].length < 3) problems.push(`${name} (${lang}): «${word}» is too short`);
      if (used.includes(word)) problems.push(`${name} (${lang}): «${word}» is in the name already`);
    }
    if (new Set(words).size !== words.length) problems.push(`${name} (${lang}): a word twice`);
  }
  atMost("notes", "en", 4000, "bytes", bytes(field("notes", "en")));
  if (/password\s*[:=]/i.test(field("notes", "en")))
    problems.push("notes: a password in the repository");

  for (const lang of LANGS)
    for (const size of SIZES) {
      const folder = join(out, `screenshots-${lang}`, size.folder);
      if (!existsSync(folder)) continue;
      const files = readdirSync(folder).filter((f) => f.endsWith(".jpg"));
      if (files.length < 1 || files.length > 10) problems.push(`${folder}: 1 to 10 pictures`);
      for (const file of files) {
        const { width, height } = jpegSize(readFileSync(join(folder, file)));
        if (width !== size.width || height !== size.height)
          problems.push(`${lang}/${size.folder}/${file} is ${width} × ${height}`);
      }
      console.log(`screenshots ${lang} ${size.folder}: ${files.length}`);
    }

  if (problems.length) fail(`\n  ${problems.join("\n  ")}`);
  console.log("The card fits.");
}

/** Width and height from the frame header of a JPEG. */
function jpegSize(data) {
  for (let i = 2; i < data.length;) {
    const marker = data[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2)
      return { height: data.readUInt16BE(i + 5), width: data.readUInt16BE(i + 7) };
    i += 2 + data.readUInt16BE(i + 2);
  }
  return { width: 0, height: 0 };
}

/* ---------------- the pictures ---------------- */

async function pictures() {
  if (!args.shots) fail("--shots <folder> with ru/ and en/ is needed for the pictures");
  let chromium;
  try {
    ({ chromium } = createRequire(import.meta.url)("playwright"));
  } catch {
    try {
      ({ chromium } = createRequire(join(ROOT, "e2e/package.json"))("@playwright/test"));
    } catch {
      fail("Playwright is not installed (npm ci in e2e/)");
    }
  }
  // The graphics run inside the browser's own process: as a process of its own
  // they never answer when the script is started over Remote Control on a Mac,
  // and every screenshot times out.
  const browser = await chromium.launch({
    args: ["--in-process-gpu"],
    ...(process.env["E2E_CHROMIUM"] && { executablePath: process.env["E2E_CHROMIUM"] }),
  });
  try {
    for (const lang of LANGS) {
      const shots = SHOTS.filter((s) => existsSync(join(args.shots, lang, `${s.name}.png`)));
      for (const missing of SHOTS.filter((s) => !shots.includes(s)))
        console.log(`no ${lang}/${missing.name}.png: left out`);
      for (const size of SIZES) {
        const folder = join(out, `screenshots-${lang}`, size.folder);
        mkdirSync(folder, { recursive: true });
        const page = await browser.newPage({
          viewport: { width: size.width, height: size.height },
        });
        for (const [i, shot] of shots.entries()) {
          await page.setContent(pictureHtml(shot, lang, size, i, shots.length), {
            waitUntil: "load",
          });
          await page.evaluate(() => document.fonts.ready);
          const file = join(folder, `${String(i + 1).padStart(2, "0")}-${shot.name}.jpg`);
          await page.screenshot({ path: file, type: "jpeg", quality: 90 });
          console.log(file);
        }
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
}

function data(file, type) {
  return `data:${type};base64,${readFileSync(file).toString("base64")}`;
}

/** The app's own colours (docs/ios-native-plan.md, «Светлая и тёмная тема»). */
const GROUNDS = {
  teal: { sky: "#0F6E74", ridges: ["#0C6066", "#094E54"], text: "#FFFFFF" },
  light: { sky: "#FAFAF7", ridges: ["#DDEBEA", "#C3DCDB"], text: "#17181A" },
  night: { sky: "#0B1216", ridges: ["#13222A", "#1A2F38"], text: "#FFFFFF" },
};

/** One range of mountains runs through all the pictures of the row. */
function ridge(seed, count, width, base, rise) {
  const points = [];
  const steps = count * 6;
  for (let i = 0; i <= steps; i++) {
    const wave = Math.sin(i * 1.7 + seed) * 0.5 + Math.sin(i * 0.63 + seed * 2.1) * 0.5;
    const peak = i % 2 ? 1 : 0.35;
    points.push(
      `${((i / steps) * count * width).toFixed(0)},${(base - rise * peak * (0.65 + 0.35 * wave)).toFixed(0)}`,
    );
  }
  return points.join(" ");
}

function pictureHtml(shot, lang, size, index, count) {
  const { width: w, height: h } = size;
  const u = w / 1320;
  const ground = GROUNDS[shot.ground];
  const cyrillic = data(join(ROOT, "src/assets/fonts/manrope-cyrillic.woff2"), "font/woff2");
  const latin = data(join(ROOT, "src/assets/fonts/manrope-latin.woff2"), "font/woff2");
  const screen = data(join(args.shots, lang, `${shot.name}.png`), "image/png");
  const phone = 1050 * u;
  const layers = [
    { points: ridge(1.3, count, w, h * 0.42, h * 0.16), color: ground.ridges[0] },
    { points: ridge(4.2, count, w, h * 0.56, h * 0.17), color: ground.ridges[1] },
  ]
    .map(
      (l) =>
        `<polygon fill="${l.color}" points="0,${h} ${l.points} ${count * w},${h}" transform="translate(${-index * w} 0)"/>`,
    )
    .join("");
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><style>
@font-face{font-family:Manrope;src:url(${cyrillic}) format("woff2");font-weight:200 800;unicode-range:U+0400-04FF}
@font-face{font-family:Manrope;src:url(${latin}) format("woff2");font-weight:200 800;unicode-range:U+0000-00FF,U+2000-206F}
html,body{margin:0;width:${w}px;height:${h}px;overflow:hidden}
body{position:relative;background:${ground.sky};font-family:Manrope,sans-serif}
svg{position:absolute;inset:0;width:100%;height:100%}
h1{position:absolute;left:${90 * u}px;right:${90 * u}px;top:${130 * u}px;height:${330 * u}px;margin:0;display:flex;align-items:center;justify-content:center;
text-align:center;text-wrap:balance;font-size:${118 * u}px;font-weight:800;line-height:1.12;letter-spacing:-.02em;color:${ground.text}}
.phone{position:absolute;left:50%;top:${500 * u}px;width:${phone}px;transform:translateX(-50%);box-sizing:border-box;padding:${22 * u}px;
border-radius:${176 * u}px;background:#0B0D0E;box-shadow:0 0 0 ${3 * u}px #3A4043,0 ${40 * u}px ${110 * u}px rgba(4,24,26,.35)}
.phone img{display:block;width:100%;border-radius:${154 * u}px}
</style></head><body><svg viewBox="0 0 ${w} ${h}" aria-hidden="true">${layers}</svg>
<h1>${shot[lang]}</h1><div class="phone"><img src="${screen}" alt=""></div></body></html>`;
}

/* ---------------- run ---------------- */

// The pictures first: the check then measures the new ones too.
if (what !== "check") await pictures();
if (what !== "pictures") check();
