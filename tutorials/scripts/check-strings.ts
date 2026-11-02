/*
 * Every UI label quoted «like this» in src/captions.ts must exist in the
 * app's Russian dictionary (../src/i18n/ru.ts), so the videos never name a
 * button the app does not have. Prints the misses and exits 1 on any.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { captions } from "../src/captions.ts";

const dict = readFileSync(resolve(import.meta.dirname, "..", "..", "src", "i18n", "ru.ts"), "utf8");
// Every string literal of the dictionary.
const values = new Set<string>();
for (const m of dict.matchAll(/"((?:[^"\\]|\\.)*)"/g)) values.add(m[1]!.replace(/\\"/g, '"'));

const misses: string[] = [];
const seen = new Set<string>();
const walk = (v: unknown, path: string) => {
  if (typeof v === "string") {
    for (const m of v.matchAll(/«([^»]+)»/g)) {
      const label = m[1]!;
      if (seen.has(label)) continue;
      seen.add(label);
      // A label may be a whole dictionary value or sit inside one («Войти» in «Войти или зарегистрироваться»).
      const found = values.has(label) || [...values].some((x) => x.includes(label));
      if (!found) misses.push(`${path}: «${label}»`);
    }
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  }
};
walk(captions.ru, "ru");

if (misses.length) {
  console.error(`labels not in src/i18n/ru.ts:\n  ${misses.join("\n  ")}`);
  process.exit(1);
}
console.log(`check:strings — ${seen.size} quoted labels found in the dictionary`);
