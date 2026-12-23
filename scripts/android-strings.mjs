#!/usr/bin/env node
/*
 * The words of the Android app, from the tables of the iPhone app
 * (ios/Tourricon/<language>.lproj/<table>.strings): written once, in three
 * languages.
 *
 *   node scripts/android-strings.mjs           writes strings_shared.xml of each language
 *   node scripts/android-strings.mjs --check   fails when they are out of date
 *
 * android/strings.json lists the tables the Android app uses, the keys it has
 * no use for («skip»: the beginning of a key) and the texts that must differ
 * there: one that names the iPhone has to. A table whose keys repeat another's
 * stands there as {"table": "Chats", "prefix": "chats."}, and its keys begin
 * with the prefix everywhere; "folder" names another folder of ios/ than the
 * app's own (the widgets' words). What only Android says is in strings.xml of each
 * language, by hand.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
/** English is the language of a phone set to none of the three, as on the iPhone. */
const FOLDERS = { en: "values", ru: "values-ru", ky: "values-ky" };
const APPLE_ONLY = /iPhone|iPad|\biOS\b|App Store|Apple|Wallet/;
const UNESCAPE = { n: "\n", t: "\t" };

/** A .strings table: key → text. */
export function parseStrings(source) {
  const entries = new Map();
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const line = /^\s*"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/gm;
  for (const [, key, value] of text.matchAll(line)) {
    if (entries.has(key)) throw new Error(`${key} is written twice`);
    entries.set(
      key,
      value.replace(/\\(.)/gs, (_, c) => UNESCAPE[c] ?? c),
    );
  }
  return entries;
}

/** «profile.row.bookings» → «profile_row_bookings». */
export const resourceName = (key) => key.replace(/[^A-Za-z0-9]+/g, "_");

/** A text as Android's resources write it: %@ and %lld become %1$s, %2$d. */
export function resourceText(text) {
  let n = 0;
  return (
    text
      .replace(/%(?:(\d+)\$)?(@|lld|ld|d|%)/g, (_, at, kind) => {
        if (kind === "%") return "%%";
        return `%${at ?? ++n}$${kind === "@" ? "s" : "d"}`;
      })
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/"/g, '\\"')
      .replace(/\n/g, "\\n")
      .replace(/^([@?])/, "\\$1")
      // Android cuts the spaces at the ends of a text («You: ») and joins two in a row.
      .replace(/^ | $| (?= )/g, "\\u0020")
  );
}

/** The resource file of one language; `read(language, table, folder)` gives a table's source. */
export function resources(language, config, read) {
  const texts = new Map();
  const keys = new Map();
  for (const entry of config.tables) {
    const { table, prefix = "", folder } = typeof entry === "string" ? { table: entry } : entry;
    for (const [name, shared] of parseStrings(read(language, table, folder))) {
      const key = prefix + name;
      if (config.skip?.some((start) => key.startsWith(start))) continue;
      const own = config.android[key];
      const text = own ? own[language] : shared;
      if (!text) throw new Error(`${key} has no text in ${language}`);
      if (APPLE_ONLY.test(text)) {
        throw new Error(`${language} ${key} names Apple's things: give it a text in strings.json`);
      }
      const resource = resourceName(key);
      if (keys.has(resource))
        throw new Error(`${key} and ${keys.get(resource)} are both ${resource}`);
      keys.set(resource, key);
      texts.set(resource, resourceText(text));
    }
  }
  const lines = [...texts].map(([name, text]) => `    <string name="${name}">${text}</string>`);
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- Written by scripts/android-strings.mjs from the iPhone app's tables: do not edit. -->
<resources>
${lines.join("\n")}
</resources>
`;
}

function main() {
  const check = process.argv.includes("--check");
  const config = JSON.parse(readFileSync(join(ROOT, "android/strings.json"), "utf8"));
  const read = (language, table, folder = "Tourricon") =>
    readFileSync(join(ROOT, `ios/${folder}/${language}.lproj/${table}.strings`), "utf8");
  let stale = 0;
  for (const [language, folder] of Object.entries(FOLDERS)) {
    const file = join(ROOT, `android/app/src/main/res/${folder}/strings_shared.xml`);
    const next = resources(language, config, read);
    if (!check) {
      writeFileSync(file, next);
    } else if (!existsSync(file) || readFileSync(file, "utf8") !== next) {
      console.error(`${file} is out of date: run node scripts/android-strings.mjs`);
      stale++;
    }
  }
  if (stale) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
