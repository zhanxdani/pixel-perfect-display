/**
 * The iOS app's pictures (docs/ios-app.md, «Значок и экран загрузки»), drawn
 * from the same mark as public/icons — public/favicon.svg:
 *
 *   - the app icon 1024 × 1024, a square without rounded corners and without
 *     an alpha channel (iOS rounds it itself, App Store refuses transparency);
 *   - the mark on the launch screen, 120 pt at 1x, 2x and 3x, rounded, on a
 *     transparent background (the screen's colour is LaunchBackground).
 *
 *   node scripts/ios-assets.mjs
 *
 * Needs Playwright with its Chromium (`npm i -D playwright` or the e2e
 * folder's install).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(ROOT, "ios/Tourricon/Assets.xcassets");

function playwright() {
  for (const from of [
    join(ROOT, "e2e/package.json"),
    join(ROOT, "package.json"),
    import.meta.url,
  ]) {
    try {
      return createRequire(from)("playwright");
    } catch {
      // the next place
    }
  }
  console.error("ios-assets: Playwright is not installed (cd e2e && npm install)");
  process.exit(1);
}

const rounded = readFileSync(join(ROOT, "public/favicon.svg"), "utf8");
const square = rounded.replace(/ rx="\d+"/, "");
if (square === rounded) {
  console.error("ios-assets: public/favicon.svg has no rounded square to make the icon from");
  process.exit(1);
}

const browser = await playwright().chromium.launch();
async function draw(svg, size, file, transparent) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await page.screenshot({ path: join(ASSETS, file), omitBackground: transparent });
  await page.close();
  console.log(`  ${file}`);
}

await draw(square, 1024, "AppIcon.appiconset/AppIcon-1024.png", false);
for (const scale of [1, 2, 3]) {
  await draw(rounded, 120 * scale, `LaunchLogo.imageset/LaunchLogo@${scale}x.png`, true);
}
await browser.close();
