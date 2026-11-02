// Copies the site's font files into tutorials/public/fonts so Remotion can
// serve them (staticFile). Runs on `npm install` (prepare) and before renders.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const from = resolve(root, "..", "src", "assets", "fonts");
const to = join(root, "public", "fonts");
mkdirSync(to, { recursive: true });
let n = 0;
for (const f of readdirSync(from)) {
  if (!f.endsWith(".woff2")) continue;
  copyFileSync(join(from, f), join(to, f));
  n++;
}
console.log(`fonts: ${n} files → ${to}`);
