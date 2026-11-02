/*
 * `npm run record -- T2-TourCard` records one video's flow against the app
 * at E2E_APP_URL (the local stack, scripts/stack.sh) and writes
 * recordings/<id>.mp4 + recordings/<id>.events.json.
 */
import { recordT2 } from "./T2-tour-card.ts";

const RECORDERS: Record<string, () => Promise<{ out: string; durationMs: number; frames: number }>> = {
  "T2-TourCard": recordT2,
};

const ids = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const list = ids.length ? ids : Object.keys(RECORDERS);
for (const id of list) {
  const fn = RECORDERS[id];
  if (!fn) {
    console.error(`unknown recording «${id}»; known: ${Object.keys(RECORDERS).join(", ")}`);
    process.exit(1);
  }
  console.log(`▶ recording ${id}`);
  const r = await fn();
  console.log(`✓ ${id}: ${r.out} — ${(r.durationMs / 1000).toFixed(1)} s, ${r.frames} frames`);
}
