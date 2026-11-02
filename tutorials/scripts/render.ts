/*
 * Renders the tutorials (tutorials/README.md, «Рендер»):
 *
 *   npm run render -- T2-TourCard            one video, both formats
 *   npm run render:all                       every video
 *   npm run posters                          only the poster PNGs
 *
 * For each video: out/<id>.mp4 (1080×1920), out/<id>-4x5.mp4 (1080×1350),
 * out/<id>.srt (the step captions on the 9:16 timeline) and out/<id>.png
 * (a poster from the first step), plus out/frames/<id>-{20,50,80}.png to
 * look at. The browser comes from REMOTION_BROWSER when Remotion's own
 * download is not available (this container).
 */
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { copyFileSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { captionsFor, common, fill, type VideoId } from "../src/captions.ts";
import { INTRO_FRAMES, OUTRO_FRAMES } from "../src/components/cardFrames.ts";
import { eventsAt, FPS } from "../src/sync.ts";
import { SPECS } from "../src/videos/specs.ts";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "out");
mkdirSync(join(out, "frames"), { recursive: true });
mkdirSync(join(root, "posters"), { recursive: true });

const args = process.argv.slice(2);
const all = args.includes("--all");
const postersOnly = args.includes("--posters");
const ids = args.filter((a) => !a.startsWith("--"));
const specs = SPECS.filter((s) => all || postersOnly || ids.length === 0 || ids.includes(s.id));
if (specs.length === 0) {
  console.error(`no such video; known: ${SPECS.map((s) => s.id).join(", ")}`);
  process.exit(1);
}

const browserExecutable = process.env["REMOTION_BROWSER"] ?? null;
const chromiumOptions = { gl: "angle" as const };

console.log("→ bundle");
const serveUrl = await bundle({
  entryPoint: join(root, "src", "Root.tsx"),
  publicDir: join(root, "public"),
  onProgress: () => {},
});

const fmt = (msRaw: number) => {
  const ms = Math.round(msRaw);
  const s = Math.floor(ms / 1000);
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const sec = String(s % 60).padStart(2, "0");
  return `${h}:${m}:${sec},${String(ms % 1000).padStart(3, "0")}`;
};

/** The step captions as .srt on the 9:16 timeline. */
function srtOf(id: VideoId) {
  const spec = SPECS.find((s) => s.id === id)!;
  const text = captionsFor("ru", id);
  const steps = eventsAt(spec.sidecar, spec.timeline, "step");
  const end = INTRO_FRAMES + spec.timeline.durationInFrames;
  const lines: string[] = [];
  steps.forEach((e, i) => {
    const from = INTRO_FRAMES + e.frame;
    const to = steps[i + 1] ? INTRO_FRAMES + steps[i + 1]!.frame : end;
    const t = text.steps[e.key ?? ""];
    if (!t) return;
    lines.push(String(i + 1), `${fmt((from / FPS) * 1000)} --> ${fmt((to / FPS) * 1000)}`, `${fill(common.ru.stepOf, { n: e.step ?? i + 1, total: steps.length })}. ${t.title}`, t.subtitle ?? "", "");
  });
  lines.push(String(steps.length + 1), `${fmt((end / FPS) * 1000)} --> ${fmt(((end + OUTRO_FRAMES) / FPS) * 1000)}`, text.outro, "");
  return lines.join("\n");
}

const rows: { id: string; format: string; seconds: number; mb: number }[] = [];

for (const spec of specs) {
  for (const [compId, suffix] of [
    [spec.id, ""],
    [`${spec.id}-4x5`, "-4x5"],
  ] as const) {
    const composition = await selectComposition({ serveUrl, id: compId, browserExecutable, chromiumOptions });
    const seconds = composition.durationInFrames / composition.fps;
    // A poster from the first step: the phone with the first caption.
    const firstStep = eventsAt(spec.sidecar, spec.timeline, "step")[0];
    const posterFrame = INTRO_FRAMES + (firstStep?.frame ?? 0) + 24;
    if (suffix === "") {
      await renderStill({ composition, serveUrl, output: join(out, `${spec.id}.png`), frame: posterFrame, browserExecutable, chromiumOptions });
      // The poster is the one render artifact kept in git (tutorials/posters/).
      copyFileSync(join(out, `${spec.id}.png`), join(root, "posters", `${spec.id}.png`));
      for (const pct of [20, 50, 80]) {
        await renderStill({ composition, serveUrl, output: join(out, "frames", `${spec.id}-${pct}.png`), frame: Math.round((composition.durationInFrames * pct) / 100), browserExecutable, chromiumOptions });
      }
      writeFileSync(join(out, `${spec.id}.srt`), srtOf(spec.id));
    }
    if (postersOnly) continue;
    const output = join(out, `${compId}.mp4`);
    console.log(`→ render ${compId} (${seconds.toFixed(1)} s)`);
    await renderMedia({
      composition,
      serveUrl,
      codec: "h264",
      crf: 18,
      pixelFormat: "yuv420p",
      outputLocation: output,
      browserExecutable,
      chromiumOptions,
      onProgress: ({ progress }) => process.stdout.write(`\r  ${Math.round(progress * 100)} %`),
    });
    process.stdout.write("\n");
    rows.push({ id: compId, format: suffix ? "4:5" : "9:16", seconds, mb: statSync(output).size / 1024 / 1024 });
  }
}

if (rows.length) {
  console.log("\n| composition | format | duration | size |\n| --- | --- | --- | --- |");
  for (const r of rows) console.log(`| ${r.id} | ${r.format} | ${r.seconds.toFixed(1)} s | ${r.mb.toFixed(1)} MB |`);
}
