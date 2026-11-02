// Copies recordings/*.mp4 into public/recordings/ so Remotion can serve them
// with staticFile(); the sidecars are imported straight from recordings/.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const from = join(root, "recordings");
const to = join(root, "public", "recordings");
mkdirSync(to, { recursive: true });
let n = 0;
if (existsSync(from)) {
  for (const f of readdirSync(from)) {
    if (!f.endsWith(".mp4")) continue;
    const src = join(from, f);
    const dst = join(to, f);
    if (!existsSync(dst) || statSync(dst).mtimeMs < statSync(src).mtimeMs) {
      copyFileSync(src, dst);
      n++;
    }
  }
}
console.log(`recordings: ${n} copied → ${to}`);
