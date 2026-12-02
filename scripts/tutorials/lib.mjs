// Records one video tutorial of /tutorials (docs/tutorials-videos-plan.md) on
// the local stand and puts it together with ffmpeg. A lesson is a file next to
// this one — scripts/tutorials/<slug>.mjs — that calls tutorial():
//
//   node scripts/tutorials/<slug>.mjs   →   tutorial-videos/<NN>-<slug>/
//     video.mp4    720×1280, H.264 High, yuv420p, 30 fps, +faststart, no sound
//     poster.jpg   720×1280, a frame of the lesson with its title
//     texts.json   title and description in ru / en / ky for /admin/tutorials
//     script.md    the scenes and the captions by seconds
//     contact.jpg  ten frames on one sheet, to look the video through
//
// The stand is brought up by scripts/tutorials/stand.sh (README.md here). Only
// the stand is recorded: the address must be this machine's.
//
// Needs: node >= 22.18, ffmpeg with libx264 and libass, the Inter font, and
// Chromium for Playwright (e2e/README.md; E2E_CHROMIUM names another binary).
//
// Environment:
//   E2E_APP_URL       the stand's site (default http://127.0.0.1:5188)
//   E2E_DATABASE_URL  the stand's database, for sql() (default: the local
//                     tourricon_e2e of e2e/run.sh)
//   TUTORIAL_KEEP=1   keep the recorded frames (tutorial-videos/<NN>-<slug>/.work)
//   TUTORIAL_OUT      another folder instead of tutorial-videos/ (a trial run
//                     that leaves the finished videos alone)

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

process.env["E2E_APP_URL"] ??= "http://127.0.0.1:5188";
process.env["E2E_SUPABASE_URL"] ??= "http://127.0.0.1:54321";
process.env["E2E_DATABASE_URL"] ??= "postgresql://postgres:postgres@127.0.0.1:5432/tourricon_e2e";
export const APP_URL = process.env["E2E_APP_URL"];
const SUPABASE_URL = process.env["E2E_SUPABASE_URL"];

// Playwright and the stand's helpers are the e2e tests' own (e2e/package.json,
// e2e/support/helpers.ts): one version of the browser, one way to sign in.
const { chromium } = createRequire(join(ROOT, "e2e", "package.json"))("@playwright/test");
const helpers = await import(pathToFileURL(join(ROOT, "e2e", "support", "helpers.ts")).href);
/** The e2e helpers a lesson may need: SQL on the stand, a function as a user, the email link. */
export const { sql, rpcAs, confirmEmail, signIn, open } = helpers;

// A phone: the bottom tab bar and the sheets of the site's phone layout. Twice
// the density gives a frame of exactly 720×1280.
const VIEW = { width: 360, height: 640 };
const SCALE = 2;
const OUT = { width: VIEW.width * SCALE, height: VIEW.height * SCALE };
const FPS = 30;
const INTRO_S = 1.5;
const OUTRO_S = 2;
const MAX_BYTES = 15 * 1024 * 1024;
const OUTRO_TEXT = "Ещё уроки —\ntourricon.com/tutorials";

// Captions (ASS, burnt in): white Inter on a dark translucent plate.
const CAPTION = {
  font: "Inter SemiBold",
  size: 40,
  // libass sizes a font by its line height; the letters of Inter are this
  // part of it (measured: 40 in ASS is 32.8 px in the browser).
  emRatio: 0.821,
  lineChars: 32,
  maxLines: 2,
  minSeconds: 2,
  padX: 30,
  padY: 20,
  radius: 24,
  // The plate's bottom edge, px of the frame. «bottom» is above the tab bar
  // (it starts at about 1130); «top» is under the header.
  bottomAt: { bottom: 1096, middle: 720, top: 300 },
};

/**
 * Photos to upload in a lesson (a tour's gallery): the owner's own from
 * public/demo/tutorials/ when there are enough, else different crops of the
 * repository's one photo — never photos from elsewhere.
 */
export function photos(count) {
  const own = join(ROOT, "public", "demo", "tutorials");
  const found = existsSync(own)
    ? readdirSync(own)
        .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
        .sort()
    : [];
  if (found.length >= count) return found.slice(0, count).map((f) => join(own, f));
  const demo = join(ROOT, "public", "demo", "kyrgyzstan.jpg");
  const dir = mkdtempSync(join(tmpdir(), "tutorial-photos-"));
  return Array.from({ length: count }, (_, i) => {
    const file = join(dir, `photo-${i + 1}.jpg`);
    const left = count > 1 ? (0.4 * i) / (count - 1) : 0.2;
    const crop = `crop=iw*0.6:ih*0.8:iw*${left.toFixed(3)}:ih*0.1`;
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      "-i",
      demo,
      "-vf",
      crop,
      "-q:v",
      "3",
      file,
    ]);
    return file;
  });
}

/**
 * Gives a stand tour photos its organizer can keep when the tour is edited: the
 * site saves only photos uploaded to the organizer's own folder of the
 * «tour-media» bucket, and stand.sql's `/demo/…` addresses are not. The files
 * are uploaded to the stand's storage (kept until the stand stops) and become
 * the tour's gallery, the first one the cover.
 */
export async function storeTourPhotos(tourId, files) {
  const owner = sql(
    `select o.user_id from public.tours t join public.organizer_profiles o on o.id = t.organizer_id where t.id = '${tourId}'`,
  );
  const urls = [];
  for (const [i, file] of files.entries()) {
    const name = `${owner}/${tourId}-${Date.now()}-${i}.jpg`;
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/tour-media/${name}`, {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: readFileSync(file),
    });
    if (!res.ok) throw new Error(`storeTourPhotos: the stand's storage answered ${res.status}`);
    urls.push(`${SUPABASE_URL}/storage/v1/object/public/tour-media/${name}`);
  }
  sql(
    `delete from public.tour_media where tour_id = '${tourId}';
     insert into public.tour_media (tour_id, url, is_cover, sort_order) values ${urls
       .map((url, i) => `('${tourId}', '${url}', ${i === 0}, ${i})`)
       .join(", ")}`,
  );
}

const AUDIENCE = { tourist: "Туристам", organizer: "Организаторам" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Records and builds one lesson.
 *
 * @param {object} lesson
 * @param {number} lesson.number    the lesson's number in the plan (the folder's NN)
 * @param {string} lesson.slug      tutorial_videos.slug
 * @param {"tourist" | "organizer"} lesson.audience
 * @param {{ ru: string, en: string, ky: string }} lesson.title        up to 120 characters
 * @param {{ ru: string, en: string, ky: string }} lesson.description  up to 600 characters
 * @param {string | null} [lesson.user]  the email of the stand's account to sign in as; none — a guest
 * @param {string} lesson.start     the page the recording starts on
 * @param {string[]} [lesson.warm]  pages the lesson opens later: visited once before the recording
 * @param {(take: Take) => Promise<void>} lesson.record  the scenes
 */
export async function tutorial(lesson) {
  checkLesson(lesson);
  await checkStand();
  const dir = join(
    process.env["TUTORIAL_OUT"] ?? join(ROOT, "tutorial-videos"),
    `${String(lesson.number).padStart(2, "0")}-${lesson.slug}`,
  );
  const work = join(dir, ".work");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(work, "frames"), { recursive: true });

  // The window itself is twice as dense, not only the page: Chromium's
  // screencast gives frames in the window's pixels (360×640 otherwise).
  const browser = await chromium.launch({
    executablePath: chromiumPath(),
    args: [`--force-device-scale-factor=${SCALE}`],
    // A date field is drawn by the browser in its own language: day first, as in Russian.
    env: { ...process.env, LANGUAGE: "ru_RU", LANG: "ru_RU.UTF-8" },
  });
  try {
    const recorder = new Recorder(join(work, "frames"));
    const take = new Take(browser, recorder);
    console.log(`→ recording ${lesson.slug}`);
    const page = await take.newPage(lesson.user ?? null);
    // The dev server builds a page on its first visit: without this the video
    // would show «Загрузка…» for seconds where the live site opens at once.
    for (const path of lesson.warm ?? []) await open(page, path);
    await open(page, lesson.start);
    // A notice the site shows the signed-in (the new terms): closed as a
    // person closes it, before the lesson.
    if (lesson.user)
      await page
        .getByRole("button", { name: "Понятно" })
        .click({ timeout: 6000 })
        .catch(() => {});
    await take.settle(page);
    await recorder.start(page);
    take.page = page;
    await take.pause(800);
    await lesson.record(take);
    await take.caption(null);
    await take.pause(400);
    const seconds = await recorder.stop();
    console.log(`  ${recorder.frames.length} frames, ${seconds.toFixed(1)} s`);

    console.log("→ building");
    const captions = await layOutCaptions(browser, take.captions, seconds);
    writeFileSync(join(work, "captions.ass"), assFile(captions));
    writeFileSync(join(work, "frames.txt"), recorder.concatList(seconds));
    const first = recorder.frames[0].file;
    const posterFrame = take.posterFrame ?? first;
    const cards = await drawCards(browser, work, lesson, { first, posterFrame });
    encode(work, dir, cards);
    execFileSync("ffmpeg", [
      ...FFMPEG,
      "-i",
      cards.poster,
      "-vf",
      `scale=${OUT.width}:${OUT.height}`,
      "-frames:v",
      "1",
      "-q:v",
      "3",
      join(dir, "poster.jpg"),
    ]);
    const info = probe(join(dir, "video.mp4"), INTRO_S + seconds + OUTRO_S);
    contactSheet(dir, info.duration);
    writeTexts(dir, lesson, info.duration);
    writeScript(dir, lesson, take.scenes, captions, info.duration);
    report(dir, info);
  } finally {
    await browser.close();
    if (process.env["TUTORIAL_KEEP"] !== "1") rmSync(work, { recursive: true, force: true });
  }
}

/** What a lesson's `record` gets: the page and the gestures of someone with a phone. */
class Take {
  /** The page being recorded. */
  page = null;
  captions = [];
  scenes = [];
  posterFrame = null;
  #browser;
  #recorder;

  constructor(browser, recorder) {
    this.#browser = browser;
    this.#recorder = recorder;
  }

  /** A new phone, signed in as one of the stand's accounts (or a guest). Not recorded until use(). */
  async newPage(email = null) {
    const context = await this.#browser.newContext({
      baseURL: APP_URL,
      viewport: VIEW,
      deviceScaleFactor: SCALE,
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
      timezoneId: "Asia/Bishkek",
    });
    const page = await context.newPage();
    if (email) await signIn(page, email);
    return page;
  }

  /** Records another page from here on (a friend's phone, for example). */
  async use(page) {
    await this.settle(page);
    await this.#recorder.start(page);
    this.page = page;
  }

  /** Names the scene that starts now (script.md). */
  scene(name) {
    this.scenes.push({ name, at: this.#recorder.now() });
  }

  /**
   * Shows a caption from now until the next one (or `caption(null)`). Up to two
   * lines of about 32 characters; names of buttons — in «ёлочки», as on the site.
   * `at` — "bottom" (above the tab bar), "middle" or "top": not over the
   * button the caption is about.
   */
  async caption(text, { at = "bottom" } = {}) {
    const now = this.#recorder.now();
    const last = this.captions.at(-1);
    if (last && last.end === null) last.end = now;
    if (text) this.captions.push({ text, at, start: now, end: null });
  }

  /** Waits: after every step a viewer needs a second to see what changed. */
  async pause(ms = 1200) {
    await sleep(ms / this.#recorder.rate);
  }

  /** A tap: a ring where the finger lands, then the click, then a pause. */
  async tap(target, { pause = 1200 } = {}) {
    const locator = this.#locator(target);
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw new Error(`tap: nothing to tap — ${target}`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await this.page.evaluate(showTap, { x, y });
    await sleep(320);
    await locator.click();
    // A finger does not hover: the pointer leaves, or what opens under it
    // (the stars of a review) would look pressed.
    await this.page.mouse.move(1, 1).catch(() => {});
    await this.page.waitForLoadState("networkidle").catch(() => {});
    await this.pause(pause);
  }

  /** Taps a field and types into it, a letter at a time. */
  async type(target, text, { delay = 60, pause = 600 } = {}) {
    const locator = this.#locator(target);
    await this.tap(locator, { pause: 250 });
    await locator.pressSequentially(text, { delay: delay / this.#recorder.rate });
    await this.pause(pause);
  }

  /**
   * A swipe: the finger lands in the middle of `target` and moves by
   * `dx`, `dy` px (left and up are negative). Real touch events, as on a phone.
   */
  async swipe(target, { dx = 0, dy = 0, ms = 380, pause = 900 } = {}) {
    const box = await this.#locator(target).boundingBox();
    if (!box) throw new Error(`swipe: nothing to swipe — ${target}`);
    const x = box.x + box.width / 2 - dx / 2;
    const y = box.y + box.height / 2 - dy / 2;
    const cdp = await this.page.context().newCDPSession(this.page);
    const touch = (type, k) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x: x + dx * k, y: y + dy * k }],
      });
    await this.page.evaluate(showSwipe, { x, y, dx, dy, ms });
    await sleep(200);
    await touch("touchStart", 0);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      await sleep(ms / steps);
      await touch("touchMove", i / steps);
    }
    await touch("touchEnd", 1);
    await cdp.detach();
    await this.pause(pause);
  }

  /**
   * Picks an option of a native <select>: the tap on it, then the choice. The
   * phone's own picker is not part of the page and is not in the video.
   */
  async choose(target, option, { pause = 1200 } = {}) {
    const locator = this.#locator(target);
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw new Error(`choose: nothing to tap — ${target}`);
    await this.page.evaluate(showTap, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await sleep(600);
    await locator.selectOption(option);
    await this.pause(pause);
  }

  /**
   * Scrolls smoothly by `dy` px (down is positive): the page, or — with
   * `within` — what scrolls inside a sheet or a dialog.
   */
  async scrollBy(dy, { pause = 700, within = null } = {}) {
    const ms = Math.min(1800, Math.max(500, Math.abs(dy) * 1.6)) / this.#recorder.rate;
    const scrolled = within ? this.#locator(within) : this.page.locator("html");
    await scrolled.evaluate(smoothScroll, { dy, ms });
    await this.pause(pause);
  }

  /**
   * Scrolls until the element is `at` of the way down the screen (0 — top,
   * 1 — bottom); `within` — as in scrollBy.
   */
  async scrollTo(target, { at = 0.35, pause = 700, within = null } = {}) {
    const box = await this.#locator(target).boundingBox();
    if (!box) throw new Error(`scrollTo: nothing to scroll to — ${target}`);
    await this.scrollBy(Math.round(box.y - VIEW.height * at), { pause, within });
  }

  /**
   * Plays what `fn` does `rate` times faster (a long form). A caption shown
   * meanwhile stays on screen for its real seconds divided by `rate`.
   */
  async fast(rate, fn) {
    this.#recorder.setRate(rate);
    try {
      await fn();
    } finally {
      this.#recorder.setRate(1);
    }
  }

  /** Does `fn` off the record: what the stand does for a person (the link from an email). */
  async cut(fn) {
    await this.#recorder.hold();
    try {
      await fn();
    } finally {
      await this.settle(this.page);
      await this.#recorder.resume();
    }
  }

  /** The frame on screen now becomes the poster (default: the first frame). */
  async poster() {
    this.posterFrame = await this.#recorder.snapshot();
  }

  /** The page is loaded, its fonts and pictures are in. */
  async settle(page) {
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images]
          .filter((i) => !i.complete && i.loading !== "lazy")
          .map((i) => new Promise((r) => i.addEventListener("load", r, { once: true }))),
      );
    });
  }

  #locator(target) {
    return typeof target === "string" ? this.page.locator(target) : target;
  }
}

// ---------- in the page (only while recording) ----------

/** The «tap»: a ring that grows and fades where the finger lands. */
function showTap({ x, y }) {
  const ring = document.createElement("div");
  ring.setAttribute("data-tutorial-tap", "");
  ring.style.cssText =
    `position:fixed;left:${x}px;top:${y}px;width:46px;height:46px;margin:-23px 0 0 -23px;` +
    "border-radius:50%;background:rgba(255,255,255,.35);border:2.5px solid #fff;" +
    "box-shadow:0 0 0 2.5px rgba(15,23,42,.55),0 2px 10px rgba(15,23,42,.35);" +
    "z-index:2147483647;pointer-events:none;";
  document.documentElement.appendChild(ring);
  ring.animate(
    [
      { transform: "scale(.3)", opacity: 0 },
      { transform: "scale(1)", opacity: 1, offset: 0.25 },
      { transform: "scale(.82)", opacity: 1, offset: 0.5 },
      { transform: "scale(1.45)", opacity: 0 },
    ],
    { duration: 850, easing: "ease-out" },
  ).onfinish = () => ring.remove();
}

/** The finger of a swipe: the ring of a tap that travels. */
function showSwipe({ x, y, dx, dy, ms }) {
  const ring = document.createElement("div");
  ring.setAttribute("data-tutorial-tap", "");
  ring.style.cssText =
    `position:fixed;left:${x}px;top:${y}px;width:46px;height:46px;margin:-23px 0 0 -23px;` +
    "border-radius:50%;background:rgba(255,255,255,.35);border:2.5px solid #fff;" +
    "box-shadow:0 0 0 2.5px rgba(15,23,42,.55),0 2px 10px rgba(15,23,42,.35);" +
    "z-index:2147483647;pointer-events:none;";
  document.documentElement.appendChild(ring);
  const at = (k) => `translate(${dx * k}px, ${dy * k}px)`;
  const total = ms + 500;
  ring.animate(
    [
      { transform: `${at(0)} scale(.3)`, opacity: 0 },
      { transform: `${at(0)} scale(1)`, opacity: 1, offset: 200 / total },
      { transform: `${at(1)} scale(1)`, opacity: 1, offset: (200 + ms) / total },
      { transform: `${at(1)} scale(1.4)`, opacity: 0 },
    ],
    { duration: total, easing: "linear" },
  ).onfinish = () => ring.remove();
}

/** In the page: scrolls `element` by `dy` px in `ms`, easing in and out. */
function smoothScroll(element, { dy, ms }) {
  return new Promise((resolve) => {
    // A sheet or a dialog is given whole: what scrolls is it or a part of it.
    const scrolls = (e) =>
      e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY);
    const root =
      element === document.documentElement
        ? document.scrollingElement
        : scrolls(element)
          ? element
          : ([...element.querySelectorAll("*")].find(scrolls) ?? element);
    const from = root.scrollTop;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      root.scrollTo({ top: from + dy * e, behavior: "instant" });
      if (k < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

// ---------- recording ----------

/**
 * Chromium's screencast of the page: every painted frame as a JPEG with its
 * time, sharper than Playwright's own video. The frames are put on the
 * video's clock: it runs `rate` times faster inside fast() and stands still
 * inside cut().
 */
class Recorder {
  frames = [];
  rate = 1;
  #dir;
  #page = null;
  #cdp = null;
  #running = false;
  #clock = 0; // seconds of video so far
  #since = 0; // the wall time the clock was last read at

  constructor(dir) {
    this.#dir = dir;
  }

  /** The video's time now, seconds. */
  now() {
    const wall = Date.now();
    if (this.#running) this.#clock += (wall - this.#since) / 1000 / this.rate;
    this.#since = wall;
    return this.#clock;
  }

  setRate(rate) {
    this.now();
    this.rate = rate;
  }

  async start(page) {
    await this.#detach();
    this.#page = page;
    this.#cdp = await page.context().newCDPSession(page);
    this.#cdp.on("Page.screencastFrame", ({ data, sessionId }) => {
      this.#cdp?.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      if (this.#running) this.#add(Buffer.from(data, "base64"));
    });
    this.now();
    this.#running = true;
    this.now();
    await this.snapshot();
    await this.#cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, everyNthFrame: 1 });
  }

  async hold() {
    this.now();
    this.#running = false;
  }

  async resume() {
    this.now();
    this.#running = true;
    this.now();
    await this.snapshot();
  }

  /** What is on screen now, as a frame of the video. */
  async snapshot() {
    return this.#add(await this.#page.screenshot({ type: "jpeg", quality: 92 }));
  }

  async stop() {
    const seconds = this.now();
    this.#running = false;
    await this.#detach();
    return seconds;
  }

  /** The frames for ffmpeg's concat demuxer: each stays until the next one. */
  concatList(seconds) {
    const lines = ["ffconcat version 1.0"];
    this.frames.forEach((f, i) => {
      const until = i + 1 < this.frames.length ? this.frames[i + 1].at : seconds;
      lines.push(`file '${f.file}'`, `duration ${Math.max(until - f.at, 0.001).toFixed(4)}`);
    });
    // The demuxer drops the last duration unless the last file is named twice.
    lines.push(`file '${this.frames.at(-1).file}'`);
    return lines.join("\n") + "\n";
  }

  #add(jpeg) {
    const file = join(this.#dir, `${String(this.frames.length).padStart(6, "0")}.jpg`);
    writeFileSync(file, jpeg);
    this.frames.push({ file, at: this.now() });
    return file;
  }

  async #detach() {
    const cdp = this.#cdp;
    this.#cdp = null;
    if (!cdp) return;
    await cdp.send("Page.stopScreencast").catch(() => {});
    await cdp.detach().catch(() => {});
  }
}

// ---------- captions ----------

/** Breaks a caption into lines of about CAPTION.lineChars, as even as it can. */
function wrap(text) {
  if (text.includes("\n")) return text.split("\n").map((l) => l.trim());
  if (text.length <= CAPTION.lineChars) return [text];
  const words = text.split(/\s+/);
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    const longest = Math.max(lines[0].length, lines[1].length);
    if (!best || longest < best.longest) best = { lines, longest };
  }
  return best ? best.lines : [text];
}

/** Lines, the plate's size and place for every caption; complains about the ones that break the rules. */
async function layOutCaptions(browser, captions, seconds) {
  if (captions.length === 0) return [];
  const laid = captions.map((c) => ({ ...c, end: c.end ?? seconds, lines: wrap(c.text) }));
  const page = await browser.newPage();
  const px = CAPTION.size * CAPTION.emRatio;
  const widths = await page.evaluate(
    async ({ lines, font }) => {
      await document.fonts.load(font, lines.join(""));
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = font;
      return lines.map((l) => ctx.measureText(l).width);
    },
    { lines: laid.flatMap((c) => c.lines), font: `600 ${px}px Inter` },
  );
  await page.close();
  let i = 0;
  for (const c of laid) {
    const where = `caption «${c.text}»`;
    if (!(c.at in CAPTION.bottomAt)) throw new Error(`${where}: at is "bottom", "middle" or "top"`);
    const width = Math.max(...c.lines.map(() => widths[i++]));
    c.w = Math.ceil(width) + 2 * CAPTION.padX;
    c.h = c.lines.length * CAPTION.size + 2 * CAPTION.padY;
    c.x = Math.round((OUT.width - c.w) / 2);
    c.y = CAPTION.bottomAt[c.at] - c.h;
    if (c.lines.length > CAPTION.maxLines)
      throw new Error(`${where}: more than ${CAPTION.maxLines} lines`);
    if (c.w > OUT.width - 24) throw new Error(`${where}: too wide — shorten it or break the line`);
    if (c.end - c.start < CAPTION.minSeconds - 0.05)
      throw new Error(
        `${where}: on screen for ${(c.end - c.start).toFixed(1)} s — it needs ${CAPTION.minSeconds} s to be read`,
      );
  }
  return laid;
}

const assTime = (s) => {
  const cs = Math.max(0, Math.round(s * 100));
  const pad = (n) => String(n).padStart(2, "0");
  return `${Math.floor(cs / 360000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
};

/** A rounded rectangle as an ASS drawing. */
function plate(w, h, r) {
  const k = Math.round(r * 0.45); // the control points of a quarter circle
  return [
    `m ${r} 0 l ${w - r} 0`,
    `b ${w - k} 0 ${w} ${k} ${w} ${r} l ${w} ${h - r}`,
    `b ${w} ${h - k} ${w - k} ${h} ${w - r} ${h} l ${r} ${h}`,
    `b ${k} ${h} 0 ${h - k} 0 ${h - r} l 0 ${r}`,
    `b 0 ${k} ${k} 0 ${r} 0`,
  ].join(" ");
}

function assFile(captions) {
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${OUT.width}
PlayResY: ${OUT.height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Text,${CAPTION.font},${CAPTION.size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,8,0,0,0,1
Style: Plate,${CAPTION.font},${CAPTION.size},&H2D1B0F,&H2D1B0F,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const events = captions.flatMap((c) => {
    const time = `${assTime(c.start)},${assTime(c.end)}`;
    const text = c.lines.map((l) => l.replace(/[{}\\]/g, "")).join("\\N");
    return [
      // The plate: #0f1b2d at 90%.
      `Dialogue: 0,${time},Plate,,0,0,0,,{\\pos(${c.x},${c.y})\\fad(160,160)\\1a&H1A&\\p1}${plate(c.w, c.h, CAPTION.radius)}{\\p0}`,
      `Dialogue: 1,${time},Text,,0,0,0,,{\\pos(${OUT.width / 2},${c.y + CAPTION.padY})\\fad(160,160)}${text}`,
    ];
  });
  return head + events.join("\n") + "\n";
}

// ---------- the opening, the ending, the poster ----------

const escapeHtml = (s) =>
  s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);

function cardHtml({ background, blur, kicker, title, small }) {
  const lines = escapeHtml(title).replace(/\n/g, "<br>");
  return `<!doctype html><meta charset="utf-8"><style>
  * { margin: 0; box-sizing: border-box; }
  body { width: ${VIEW.width}px; height: ${VIEW.height}px; overflow: hidden; background: #0f2f33;
    font-family: Inter, system-ui, sans-serif; color: #fff; }
  .bg { position: absolute; inset: ${blur ? -20 : 0}px; background: url("${background}") center / cover;
    filter: ${blur ? "blur(9px) " : ""}saturate(.9); }
  .shade { position: absolute; inset: 0; background: ${
    blur
      ? "linear-gradient(180deg, rgba(10,38,42,.80), rgba(10,38,42,.90))"
      : "linear-gradient(180deg, rgba(10,38,42,.22) 0%, rgba(10,38,42,.42) 40%, rgba(10,38,42,.94) 66%, rgba(10,38,42,.97) 100%)"
  }; }
  .box { position: absolute; left: 28px; right: 28px; ${small ? "top: 50%; transform: translateY(-50%); text-align: center;" : "bottom: 84px;"} }
  .kicker { font-size: 13px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase;
    color: #9fe0d8; margin-bottom: 14px; }
  h1 { font-size: ${small ? 27 : 34}px; line-height: 1.16; font-weight: 700; letter-spacing: -.015em;
    text-wrap: balance; }
  .brand { position: absolute; left: 0; right: 0; bottom: 30px; text-align: center; font-size: 15px;
    font-weight: 700; letter-spacing: .01em; color: rgba(255,255,255,.82); }
  </style><div class="bg"></div><div class="shade"></div>
  <div class="box">${kicker ? `<div class="kicker">${escapeHtml(kicker)}</div>` : ""}<h1>${lines}</h1></div>
  <div class="brand">Tourricon</div>`;
}

/** The opening and the ending of the video and the poster, drawn by the browser. */
async function drawCards(browser, work, lesson, { first, posterFrame }) {
  const context = await browser.newContext({ viewport: VIEW, deviceScaleFactor: SCALE });
  const page = await context.newPage();
  const kicker = `Видеоурок · ${AUDIENCE[lesson.audience]}`;
  const data = (file) =>
    `data:image/jpeg;base64,${execFileSync("base64", ["-w0", file], { maxBuffer: 1 << 26 })}`;
  const draw = async (name, card) => {
    await page.setContent(cardHtml(card));
    await page.evaluate(() => document.fonts.ready);
    const file = join(work, `${name}.png`);
    await page.screenshot({ path: file });
    return file;
  };
  const cards = {
    intro: await draw("intro", {
      background: data(first),
      blur: true,
      kicker,
      title: lesson.title.ru,
    }),
    outro: await draw("outro", {
      background: data(first),
      blur: true,
      title: OUTRO_TEXT,
      small: true,
    }),
    poster: await draw("poster", {
      background: data(posterFrame),
      blur: false,
      kicker,
      title: lesson.title.ru,
    }),
  };
  await context.close();
  return cards;
}

// ---------- ffmpeg ----------

const FFMPEG = ["-hide_banner", "-loglevel", "error", "-y"];

/** intro + the recording with the captions + outro → video.mp4, under 15 MB. */
function encode(work, dir, cards) {
  const still = (seconds, file) => [
    "-loop",
    "1",
    "-framerate",
    String(FPS),
    "-t",
    String(seconds),
    "-i",
    file,
  ];
  const shape = `fps=${FPS},scale=${OUT.width}:${OUT.height}:flags=lanczos`;
  // JPEG frames are full-range BT.601; the video is limited-range BT.709.
  const colour =
    "scale=in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p,setsar=1";
  const graph = [
    `[0:v]${shape},format=yuv420p,setsar=1[intro]`,
    `[1:v]${shape},ass=captions.ass,${colour}[main]`,
    `[2:v]${shape},format=yuv420p,setsar=1,fade=t=in:st=0:d=0.25[outro]`,
    "[intro][main][outro]concat=n=3:v=1:a=0[v]",
  ].join(";");
  const out = join(dir, "video.mp4");
  // Screen recordings compress well: CRF 20 is a few megabytes. A heavier one
  // is encoded again, coarser, until it fits.
  for (const crf of [20, 24, 28, 32]) {
    execFileSync(
      "ffmpeg",
      [
        ...FFMPEG,
        ...still(INTRO_S, cards.intro),
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        "frames.txt",
        ...still(OUTRO_S, cards.outro),
        "-filter_complex",
        graph,
        "-map",
        "[v]",
        "-an",
        "-c:v",
        "libx264",
        "-profile:v",
        "high",
        "-level",
        "4.0",
        "-preset",
        "slow",
        "-crf",
        String(crf),
        "-pix_fmt",
        "yuv420p",
        "-r",
        String(FPS),
        "-colorspace",
        "bt709",
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-movflags",
        "+faststart",
        out,
      ],
      // The ASS file is named relative to here: a path with «:» would need escaping in the filter.
      { cwd: work, stdio: ["ignore", "inherit", "inherit"] },
    );
    if (statSync(out).size <= MAX_BYTES) return;
    console.log(`  ${(statSync(out).size / 1e6).toFixed(1)} MB at CRF ${crf}: encoding coarser`);
  }
  throw new Error("video.mp4 is over 15 MB even at CRF 32: shorten the lesson");
}

function probe(file, expected) {
  const out = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "stream=codec_name,codec_type,profile,width,height,pix_fmt,r_frame_rate:format=duration,size",
      "-of",
      "json",
      file,
    ],
    { encoding: "utf8" },
  );
  const { streams, format } = JSON.parse(out);
  const video = streams.find((s) => s.codec_type === "video");
  const info = {
    codec: video.codec_name,
    profile: video.profile,
    width: video.width,
    height: video.height,
    pixFmt: video.pix_fmt,
    fps: video.r_frame_rate,
    audio: streams.some((s) => s.codec_type === "audio"),
    duration: Number(format.duration),
    bytes: Number(format.size),
  };
  const wrong = [];
  if (info.codec !== "h264" || info.profile !== "High") wrong.push("not H.264 High");
  if (info.width !== OUT.width || info.height !== OUT.height)
    wrong.push(`not ${OUT.width}×${OUT.height}`);
  if (info.pixFmt !== "yuv420p") wrong.push("not yuv420p");
  if (info.fps !== `${FPS}/1`) wrong.push(`not ${FPS} fps`);
  if (info.audio) wrong.push("has a sound track");
  if (info.bytes > MAX_BYTES) wrong.push("over 15 MB");
  if (Math.abs(info.duration - expected) > 0.5)
    wrong.push(`${info.duration.toFixed(1)} s long, not ${expected.toFixed(1)} s`);
  if (wrong.length) throw new Error(`video.mp4: ${wrong.join(", ")}`);
  return info;
}

/** Ten frames of the video on one sheet. */
function contactSheet(dir, duration) {
  const step = Math.floor((duration * FPS) / 10);
  execFileSync("ffmpeg", [
    ...FFMPEG,
    "-i",
    join(dir, "video.mp4"),
    "-vf",
    `select='eq(mod(n\\,${step})\\,${Math.floor(step / 2)})',scale=360:640,tile=5x2:padding=8:margin=8:color=white`,
    "-fps_mode",
    "passthrough",
    "-frames:v",
    "1",
    "-q:v",
    "3",
    join(dir, "contact.jpg"),
  ]);
}

// ---------- texts ----------

function writeTexts(dir, lesson, duration) {
  const texts = {
    slug: lesson.slug,
    audience: lesson.audience,
    duration_seconds: Math.round(duration),
    title_ru: lesson.title.ru,
    title_en: lesson.title.en,
    title_ky: lesson.title.ky,
    description_ru: lesson.description.ru,
    description_en: lesson.description.en,
    description_ky: lesson.description.ky,
  };
  writeFileSync(join(dir, "texts.json"), JSON.stringify(texts, null, 2) + "\n");
}

function writeScript(dir, lesson, scenes, captions, duration) {
  const at = (s) => `${(s + INTRO_S).toFixed(1).padStart(4, "0")} с`;
  const rows = [
    ...scenes.map((s) => ({ t: s.at, line: `- ${at(s.at)} — **${s.name}**` })),
    ...captions.map((c) => ({
      t: c.start + 0.001,
      line: `  - ${at(c.start)}–${at(c.end)} — подпись: «${c.lines.join(" ")}»`,
    })),
  ].sort((a, b) => a.t - b.t);
  const text = [
    `# Урок ${lesson.number} — ${lesson.title.ru}`,
    "",
    `\`${lesson.slug}\` · ${AUDIENCE[lesson.audience].toLowerCase()} · ${duration.toFixed(1)} с · записан ${new Date().toISOString().slice(0, 10)} командой \`node scripts/tutorials/${lesson.slug}.mjs\``,
    "",
    `- 00.0 с — заставка: «${lesson.title.ru}»`,
    ...rows.map((r) => r.line),
    `- ${at(duration - INTRO_S - OUTRO_S)} — финал: «${OUTRO_TEXT.replace("\n", " ")}»`,
    "",
  ];
  writeFileSync(join(dir, "script.md"), text.join("\n"));
}

function report(dir, info) {
  console.log(`→ ${dir}`);
  for (const name of readdirSync(dir).filter((n) => !n.startsWith(".")))
    console.log(
      `  ${name.padEnd(12)} ${(statSync(join(dir, name)).size / 1024).toFixed(0).padStart(6)} KB`,
    );
  console.log(
    `  video: ${info.codec} ${info.profile}, ${info.width}×${info.height}, ${info.pixFmt}, ` +
      `${FPS} fps, ${info.duration.toFixed(1)} s, ${(info.bytes / 1e6).toFixed(2)} MB`,
  );
  if (info.duration < 25 || info.duration > 60) console.log("  ! the plan asks for 25–60 seconds");
}

// ---------- checks ----------

function checkLesson(lesson) {
  const wrong = [];
  if (!Number.isInteger(lesson.number)) wrong.push("number");
  if (!/^[a-z0-9-]+$/.test(lesson.slug ?? "")) wrong.push("slug");
  if (!(lesson.audience in AUDIENCE)) wrong.push("audience");
  for (const lang of ["ru", "en", "ky"]) {
    const title = lesson.title?.[lang] ?? "";
    const description = lesson.description?.[lang] ?? "";
    if (title.length < 1 || title.length > 120) wrong.push(`title.${lang} (1–120 characters)`);
    if (description.length < 1 || description.length > 600)
      wrong.push(`description.${lang} (1–600 characters)`);
  }
  if (typeof lesson.start !== "string" || typeof lesson.record !== "function")
    wrong.push("start, record");
  if (wrong.length) throw new Error(`tutorial(): check ${wrong.join(", ")}`);
}

/** Only the local stand is recorded — never the live site. */
async function checkStand() {
  const { hostname } = new URL(APP_URL);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(hostname))
    throw new Error(`${APP_URL} is not this machine: tutorials are recorded only on the stand`);
  const up = await fetch(APP_URL, { signal: AbortSignal.timeout(15_000) }).then(
    (r) => r.ok,
    () => false,
  );
  if (!up) throw new Error(`no stand at ${APP_URL}: start scripts/tutorials/stand.sh first`);
  if (sql("select count(*) from public.profiles where username = 'aigul_travels'") !== "1")
    throw new Error("the stand has no scripts/tutorials/stand.sql data: start it with stand.sh");
}

/** E2E_CHROMIUM, else Playwright's own Chromium, else the one a cloud session has. */
function chromiumPath() {
  const named = process.env["E2E_CHROMIUM"];
  if (named) return named;
  if (existsSync(chromium.executablePath())) return undefined;
  const cloud = "/opt/pw-browsers/chromium";
  return existsSync(cloud) ? cloud : undefined;
}
