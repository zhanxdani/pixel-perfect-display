#!/usr/bin/env node
// Puts a version of the Android app on the site (docs/android-app.md, «Выпуск
// на сайт»): the file and its description android.json go to the open storage
// «app». The page /app and the installed apps read the description.
//
//   node scripts/android-release.mjs                 checks everything, writes the description next to the .apk
//   node scripts/android-release.mjs --publish       and uploads both
//
// Needs the signed release built (./gradlew assembleRelease) and apksigner
// (ANDROID_HOME); --publish needs SUPABASE_SERVICE_ROLE_KEY. It refuses what
// people's phones would refuse, or what cannot be taken back: a key the site
// does not name in assetlinks.json, a number that is not larger than the one
// people have, a version without its «Что нового».
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE = "com.tourricon.app";
const LANGS = ["ru", "en", "ky"];
/** What the app reads the name of the file by (features/updates/Updates.kt). */
const FILE_NAME = /^[A-Za-z0-9._-]+\.apk$/;

/** What the build says of the file it made (output-metadata.json next to it). */
export function builtRelease(metadata) {
  const [apk] = metadata.elements;
  if (metadata.applicationId !== PACKAGE) {
    throw new Error(`Это сборка ${metadata.applicationId}, а людям идёт ${PACKAGE}.`);
  }
  return {
    file: apk.outputFile,
    versionCode: apk.versionCode,
    versionName: apk.versionName,
    minSdk: metadata.minSdkVersionForDexing,
  };
}

/** «Что нового» of this version, checked: every language has its lines. */
export function releaseNotes(news, versionName) {
  if (news.version !== versionName) {
    throw new Error(
      `В android/whats-new.json описана версия ${news.version}, а собрана ${versionName}: напишите, что в ней нового.`,
    );
  }
  const notes = {};
  for (const lang of LANGS) {
    const lines = (news[lang] ?? []).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) throw new Error(`В android/whats-new.json нет текста на языке «${lang}».`);
    notes[lang] = lines;
  }
  return notes;
}

/** The certificates' SHA-256 in what `apksigner verify --print-certs` says, the way assetlinks.json writes them. */
export function fingerprints(apksigner) {
  const found = [...apksigner.matchAll(/certificate SHA-256 digest: ([0-9a-f]{64})/gi)].map((m) =>
    m[1].toUpperCase().match(/../g).join(":"),
  );
  return [...new Set(found)];
}

/** The site must name the key: without it links do not open in the app and Google's sign-in fails. */
export function checkKey(prints, assetlinks) {
  const known = assetlinks
    .filter((s) => s.target.package_name === PACKAGE)
    .flatMap((s) => s.target.sha256_cert_fingerprints);
  if (!prints.length) throw new Error("Файл не подписан.");
  const unknown = prints.filter((p) => !known.includes(p));
  if (unknown.length) {
    throw new Error(
      `Ключа с отпечатком ${unknown.join(", ")} нет в public/.well-known/assetlinks.json для ${PACKAGE}: ` +
        "добавьте его, слейте в main и повторите.",
    );
  }
}

/** The description of the version (the twin of Release in Updates.kt and of src/lib/androidApp.ts). */
export function description({ built, bytes, notes, oldestGood = 0, date }) {
  const file = `tourricon-${built.versionName}.apk`;
  if (!FILE_NAME.test(file))
    throw new Error(`Имя версии «${built.versionName}» не годится для имени файла.`);
  if (oldestGood > built.versionCode) {
    throw new Error("oldestGood в android/whats-new.json больше номера этой сборки.");
  }
  return {
    versionCode: built.versionCode,
    versionName: built.versionName,
    minSdk: built.minSdk,
    file,
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    date,
    oldestGood,
    notes,
  };
}

/** Phones take only a larger number over an older one. */
export function checkNewer(next, published) {
  if (published && next.versionCode <= published.versionCode) {
    throw new Error(
      `На сайте уже версия ${published.versionName} с номером ${published.versionCode}: ` +
        `увеличьте versionCode в android/app/build.gradle.kts (сейчас ${next.versionCode}).`,
    );
  }
  if (published && next.file === published.file) {
    throw new Error(`Файл ${next.file} уже на сайте: увеличьте versionName.`);
  }
}

/** The storage «app» of the project: reads as anyone does, writes with the key. */
export function storage(url, key, fetcher = fetch) {
  const open = `${url}/storage/v1/object/public/app`;
  const read = async (name) => {
    const res = await fetcher(`${open}/${name}?at=${Date.now()}`, { cache: "no-store" });
    // The storage says 400 for a file that is not there.
    if (res.status === 400 || res.status === 404) return null;
    if (!res.ok) throw new Error(`Хранилище не отдало ${name}: HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  const write = async (name, body, type, seconds) => {
    const res = await fetcher(`${url}/storage/v1/object/app/${name}`, {
      method: "POST",
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": type,
        "Cache-Control": `max-age=${seconds}`,
        "x-upsert": "true",
      },
      body,
    });
    if (!res.ok)
      throw new Error(`Хранилище не приняло ${name}: HTTP ${res.status} ${await res.text()}`);
  };
  return {
    published: async () => {
      const text = await read("android.json");
      return text ? JSON.parse(text.toString("utf8")) : null;
    },
    /** The file first: a description never names a file that is not there yet. */
    publish: async (release, bytes) => {
      await write(release.file, bytes, "application/vnd.android.package-archive", 31536000);
      const back = await read(release.file);
      const sum = back && createHash("sha256").update(back).digest("hex");
      if (sum !== release.sha256)
        throw new Error(`Файл ${release.file} скачался не таким, каким отправлен.`);
      await write("android.json", JSON.stringify(release, null, 2), "application/json", 60);
    },
  };
}

function apksigner() {
  const tools = join(process.env.ANDROID_HOME ?? "", "build-tools");
  if (!process.env.ANDROID_HOME || !existsSync(tools))
    throw new Error("Нужен ANDROID_HOME с build-tools.");
  const last = readdirSync(tools)
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .at(-1);
  return join(tools, last, "apksigner");
}

async function main() {
  const folder = join(root, "android/app/build/outputs/apk/release");
  const json = (path) => JSON.parse(readFileSync(path, "utf8"));
  if (!existsSync(join(folder, "output-metadata.json"))) {
    throw new Error("Нет сборки: cd android && ./gradlew assembleRelease");
  }
  const built = builtRelease(json(join(folder, "output-metadata.json")));
  const news = json(join(root, "android/whats-new.json"));
  const bytes = readFileSync(join(folder, built.file));
  const release = description({
    built,
    bytes,
    notes: releaseNotes(news, built.versionName),
    oldestGood: news.oldestGood,
    date: new Date().toISOString().slice(0, 10),
  });
  checkKey(
    fingerprints(
      execFileSync(apksigner(), ["verify", "--print-certs", join(folder, built.file)], {
        encoding: "utf8",
      }),
    ),
    json(join(root, "public/.well-known/assetlinks.json")),
  );
  const [, url] = /"SUPABASE_URL"\s*:\s*"([^"]+)"/.exec(
    readFileSync(join(root, "wrangler.jsonc"), "utf8"),
  );
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const shelf = storage(process.env.SUPABASE_URL ?? url, key);
  checkNewer(release, await shelf.published());
  writeFileSync(join(folder, "android.json"), JSON.stringify(release, null, 2));
  console.log(
    `Версия ${release.versionName} (${release.versionCode}), ${release.size} байт, SHA-256 ${release.sha256}`,
  );
  if (!process.argv.includes("--publish")) {
    console.log("Всё сходится. На сайт ничего не отправлено: для этого нужен --publish.");
    return;
  }
  if (!key) throw new Error("Нет SUPABASE_SERVICE_ROLE_KEY: положить файл на сайт нечем.");
  await shelf.publish(release, bytes);
  console.log("Версия на сайте: https://tourricon.com/app");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(process.env.GITHUB_ACTIONS ? `::error::${e.message}` : e.message);
    process.exit(1);
  });
}
