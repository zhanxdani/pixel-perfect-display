#!/usr/bin/env node
/*
 * The link previews of /battle (docs/battle.md, «Превью ссылки»): the map of
 * Kyrgyzstan with the leading region lit, 1200 × 630, one picture per region
 * (public/og/battle-<code>.png) and one with no leader (public/og/battle.png).
 * The page's head picks the leader's picture; its name and points are in
 * og:title and og:description, in the page's language — the pictures have no
 * words but the brand and the map's licence, so one set serves every
 * language. Run again when the map changes:
 *
 *   node scripts/battle-og.mjs
 *
 * Needs Playwright with its Chromium (`npm i -D playwright` or the e2e
 * folder's install).
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BATTLE_MAP, BATTLE_MAP_ATTRIBUTION } from "../src/lib/battleMap.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "public/og");
const W = 1200;
const H = 630;

// The colours of the share pictures (src/lib/xpImage.ts): teal, gold, white.
const TEAL = ["#0F6E74", "#083E42"];
const GOLD = "#E8B13A";
const PLAIN = "#2B7A7F";

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)("playwright"));
} catch {
  try {
    ({ chromium } = createRequire(join(ROOT, "e2e/package.json"))("@playwright/test"));
  } catch {
    console.error(
      "battle-og: Playwright is not installed (npm i -D playwright, or npm ci in e2e/)",
    );
    process.exit(1);
  }
}

function svg(leader) {
  const [, , vw, vh] = BATTLE_MAP.viewBox.split(/\s+/).map(Number);
  const mapW = 1040;
  const mapH = (mapW * vh) / vw;
  const regions = [
    ...BATTLE_MAP.regions.filter((r) => r.code !== leader),
    ...BATTLE_MAP.regions.filter((r) => r.code === leader),
  ];
  const paths = regions
    .map((r) => {
      const fill = leader === null ? "#9C8F45" : r.code === leader ? GOLD : PLAIN;
      const stroke =
        r.code === leader || leader === null ? "rgba(255,255,255,.95)" : "rgba(255,255,255,.55)";
      return `<path d="${r.d}" fill="${fill}" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round" fill-rule="evenodd"/>`;
    })
    .join("");
  const crown = leader
    ? (() => {
        const r = BATTLE_MAP.regions.find((x) => x.code === leader);
        const [x, y] = r.label;
        return `<g transform="translate(${x - 34} ${y - 34}) scale(2.8)" fill="#fff" stroke="${TEAL[1]}" stroke-width="1.6" stroke-linejoin="round"><path d="M2 18 L4 6 L9 11 L12 4 L15 11 L20 6 L22 18 Z"/><rect x="2" y="19.5" width="20" height="3" rx="1"/></g>`;
      })()
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${TEAL[1]}"/>
  <text x="60" y="78" font-family="Inter, sans-serif" font-weight="800" font-size="40" letter-spacing="6" fill="#fff">TOURRICON</text>
  <g transform="translate(${(W - mapW) / 2} ${H - mapH - 56}) scale(${mapW / vw})">${paths}${crown}</g>
  <text x="${W - 40}" y="${H - 22}" text-anchor="end" font-family="Inter, sans-serif" font-size="18" fill="rgba(255,255,255,.8)">${BATTLE_MAP_ATTRIBUTION}</text>
</svg>`;
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
for (const leader of [null, ...BATTLE_MAP.regions.map((r) => r.code)]) {
  await page.setContent(`<html><body style="margin:0">${svg(leader)}</body></html>`);
  const file = join(OUT, leader ? `battle-${leader}.png` : "battle.png");
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: W, height: H } });
  console.log(file);
}
await browser.close();
