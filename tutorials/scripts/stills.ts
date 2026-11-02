/*
 * Extra stills for a visual check: `npm run stills -- T2-TourCard 30 240 665`
 * renders those frames of the 9:16 composition to out/frames/<id>-f<frame>.png
 * (add `--4x5` for the 4:5 composition).
 */
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const compact = args.includes("--4x5");
const [id, ...frames] = args.filter((a) => !a.startsWith("--"));
if (!id || frames.length === 0) {
  console.error("usage: stills <id> <frame> [frame…] [--4x5]");
  process.exit(1);
}
const browserExecutable = process.env["REMOTION_BROWSER"] ?? null;
const chromiumOptions = { gl: "angle" as const };
const serveUrl = await bundle({ entryPoint: join(root, "src", "Root.tsx"), publicDir: join(root, "public") });
const compId = compact ? `${id}-4x5` : id;
const composition = await selectComposition({ serveUrl, id: compId, browserExecutable, chromiumOptions });
mkdirSync(join(root, "out", "frames"), { recursive: true });
for (const f of frames) {
  const output = join(root, "out", "frames", `${compId}-f${f}.png`);
  await renderStill({ composition, serveUrl, output, frame: Number(f), browserExecutable, chromiumOptions });
  console.log(output);
}
