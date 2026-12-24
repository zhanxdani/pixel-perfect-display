// node --test scripts/android-release.test.mjs
// The release of the Android app: what is refused, what is written, in which
// order it goes to the storage; and that the owner's key is one Java reads.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  builtRelease,
  checkKey,
  checkNewer,
  description,
  fingerprints,
  releaseNotes,
  storage,
} from "./android-release.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const metadata = {
  applicationId: "com.tourricon.app",
  elements: [{ versionCode: 3, versionName: "1.2.0", outputFile: "app-release.apk" }],
  minSdkVersionForDexing: 26,
};
const news = { version: "1.2.0", oldestGood: 2, ru: ["Новое", " "], en: ["New"], ky: ["Жаңы"] };
const bytes = Buffer.from("an app");
const make = () =>
  description({
    built: builtRelease(metadata),
    bytes,
    notes: releaseNotes(news, "1.2.0"),
    oldestGood: news.oldestGood,
    date: "2027-01-10",
  });

test("the description says what the app and the page need", () => {
  assert.deepEqual(make(), {
    versionCode: 3,
    versionName: "1.2.0",
    minSdk: 26,
    file: "tourricon-1.2.0.apk",
    size: 6,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    date: "2027-01-10",
    oldestGood: 2,
    notes: { ru: ["Новое"], en: ["New"], ky: ["Жаңы"] },
  });
});

test("the trial build, a version without its news and a language left out are refused", () => {
  assert.throws(
    () => builtRelease({ ...metadata, applicationId: "com.tourricon.app.preview" }),
    /preview/,
  );
  assert.throws(() => releaseNotes(news, "1.3.0"), /1\.3\.0/);
  assert.throws(() => releaseNotes({ ...news, ky: [" "] }, "1.2.0"), /ky/);
});

test("people get only a larger number", () => {
  assert.doesNotThrow(() => checkNewer(make(), null));
  assert.doesNotThrow(() =>
    checkNewer(make(), { versionCode: 2, versionName: "1.1.0", file: "tourricon-1.1.0.apk" }),
  );
  assert.throws(() => checkNewer(make(), { versionCode: 3, versionName: "1.1.0" }), /versionCode/);
  assert.throws(
    () => checkNewer(make(), { versionCode: 2, versionName: "1.2.0", file: "tourricon-1.2.0.apk" }),
    /versionName/,
  );
});

test("the site must name the key", () => {
  const print = Array(32).fill("AB").join(":");
  const said = `Signer #1 certificate DN: CN=Tourricon\nSigner #1 certificate SHA-256 digest: ${"ab".repeat(32)}\n`;
  assert.deepEqual(fingerprints(said + said), [print]);
  const links = (name) => [{ target: { package_name: name, sha256_cert_fingerprints: [print] } }];
  assert.doesNotThrow(() => checkKey([print], links("com.tourricon.app")));
  assert.throws(() => checkKey([print], links("com.tourricon.app.preview")), /assetlinks/);
  assert.throws(() => checkKey([], links("com.tourricon.app")), /не подписан/);
});

test("the file goes to the storage before its description, and is read back", async () => {
  const kept = new Map();
  const calls = [];
  const fake = async (url, init = {}) => {
    const name = new URL(url).pathname.split("/").at(-1);
    calls.push(`${init.method ?? "GET"} ${name}`);
    if (init.method === "POST") {
      assert.equal(init.headers.Authorization, "Bearer secret");
      kept.set(name, { body: Buffer.from(init.body), headers: init.headers });
      return new Response("{}");
    }
    return kept.has(name) ? new Response(kept.get(name).body) : new Response("{}", { status: 400 });
  };
  const shelf = storage("https://base.test", "secret", fake);
  assert.equal(await shelf.published(), null);
  await shelf.publish(make(), bytes);
  assert.deepEqual(calls, [
    "GET android.json",
    "POST tourricon-1.2.0.apk",
    "GET tourricon-1.2.0.apk",
    "POST android.json",
  ]);
  assert.equal(
    kept.get("tourricon-1.2.0.apk").headers["Content-Type"],
    "application/vnd.android.package-archive",
  );
  assert.deepEqual(await shelf.published(), make());
});

test("a file that comes back different is not announced", async () => {
  const names = [];
  const fake = async (url, init = {}) => {
    if (init.method === "POST") names.push(new URL(url).pathname.split("/").at(-1));
    return new Response(init.method === "POST" ? "{}" : "half");
  };
  await assert.rejects(
    storage("https://base.test", "secret", fake).publish(make(), bytes),
    /не таким/,
  );
  assert.deepEqual(names, ["tourricon-1.2.0.apk"]);
});

test("the notes in the repository are of the version in build.gradle.kts", () => {
  const gradle = readFileSync(join(here, "../android/app/build.gradle.kts"), "utf8");
  const [, version] = /versionName = "([^"]+)"/.exec(gradle);
  releaseNotes(JSON.parse(readFileSync(join(here, "../android/whats-new.json"), "utf8")), version);
});

test("the owner's key: Java reads it, the screen shows no secret, a second one is not made", () => {
  const home = mkdtempSync(join(tmpdir(), "android-key-"));
  const folder = join(home, "key");
  const run = () =>
    spawnSync("bash", [join(here, "android-key.sh"), folder], {
      encoding: "utf8",
      input: "",
      // Nobody is signed in to GitHub here.
      env: { ...process.env, HOME: home, GH_TOKEN: "", GITHUB_TOKEN: "", GH_CONFIG_DIR: home },
    });
  try {
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const password = readFileSync(join(folder, "password.txt"), "utf8");
    assert.match(password, /^[0-9a-f]{48}$/);
    assert.ok(!(first.stdout + first.stderr).includes(password));
    const print = readFileSync(join(folder, "fingerprint.txt"), "utf8").trim();
    assert.match(print, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    assert.ok(first.stdout.includes(print));
    const key = join(folder, "tourricon-key.p12");
    assert.equal(statSync(key).mode & 0o077, 0);
    assert.deepEqual(
      Buffer.from(readFileSync(join(folder, "keystore-base64.txt"), "utf8"), "base64"),
      readFileSync(key),
    );
    let listed = null;
    try {
      listed = execFileSync(
        "keytool",
        ["-list", "-v", "-keystore", key, "-alias", "upload", "-storepass", password],
        {
          encoding: "utf8",
          env: { ...process.env, LC_ALL: "C" },
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    if (listed !== null) assert.ok(listed.includes(`SHA256: ${print}`));
    const before = readFileSync(key);
    const second = run();
    assert.equal(second.status, 1);
    assert.deepEqual(readFileSync(key), before);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
