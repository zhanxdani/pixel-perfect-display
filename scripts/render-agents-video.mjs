#!/usr/bin/env node
/*
 * Renders the «AI Agents Building» video (docs/agents-demo.md) from the dev
 * server, frame by frame, on a virtual clock. The overlay, CSS animations
 * and transitions, timers and the page's own videos all move by exactly
 * 1/fps per frame, however long a screenshot takes, so the take is smooth
 * and at true speed at any frame rate from 20 fps up. ffmpeg joins the
 * frames into an H.264 MP4.
 *
 *   npm run dev   # the overlay runs on the dev server (or a `vite build --mode demo`)
 *   node scripts/render-agents-video.mjs --format wide --out public/media/agents/ai-agents-16x9.mp4 \
 *     --poster public/media/agents/ai-agents-16x9.jpg
 *   node scripts/render-agents-video.mjs --format tall --crf 29 --out public/media/agents/ai-agents-9x16.mp4 \
 *     --poster public/media/agents/ai-agents-9x16.jpg
 *
 * Options (`--name value` or `--name=value`):
 *   --format wide|tall  wide — 1920×1080, a laptop; tall — 1080×1920, a 432×768 phone at 2.5×
 *   --url               the page (http://localhost:8080/)
 *   --fps               frames per second (90; at least 20: the overlay caps a frame at 50 ms)
 *   --seconds           length of the take (31)
 *   --crf               x264 quality (26; lower is sharper and heavier)
 *   --out, --poster     the MP4 and an optional poster JPEG; their folders are created
 *   --poster-at         the poster's moment in seconds (22.5: the agents polishing the hero)
 *   --frames            where the JPEG frames go (a temporary folder); only this script's
 *                       f00000.jpg… files there are ever deleted
 * Needs Playwright with its Chromium (`npm i -D playwright` or the e2e
 * folder's install) and ffmpeg on the PATH.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

/* ---------------- options ---------------- */

const OPTIONS = ["format", "url", "fps", "seconds", "crf", "out", "poster", "poster-at", "frames"];
const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith("--")) fail(`unexpected «${a}»: options are --name value or --name=value`);
  const eq = a.indexOf("=");
  const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
  const value = eq > 0 ? a.slice(eq + 1) : process.argv[++i];
  if (!OPTIONS.includes(name)) fail(`unknown option --${name} (${OPTIONS.join(", ")})`);
  if (value === undefined || value === "" || value.startsWith("--"))
    fail(`--${name} needs a value`);
  args[name] = value;
}

function fail(message) {
  console.error(`render-agents-video: ${message}`);
  process.exit(1);
}

function number(name, fallback, min, max) {
  const n = Number(args[name] ?? fallback);
  if (!Number.isFinite(n) || n < min || n > max)
    fail(`--${name} must be between ${min} and ${max}`);
  return n;
}

const CONTEXTS = {
  wide: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  tall: {
    viewport: { width: 432, height: 768 },
    deviceScaleFactor: 2.5,
    isMobile: true,
    hasTouch: true,
  },
};
const format = args.format ?? "wide";
if (!(format in CONTEXTS)) fail(`--format must be wide or tall, not «${format}»`);
const url = args.url ?? "http://localhost:8080/";
const fps = number("fps", 90, 20, 240);
const seconds = number("seconds", 31, 0.1, 600);
const crf = String(number("crf", 26, 0, 51));
const posterAt = number("poster-at", 22.5, 0, 600);
const out = args.out ?? `ai-agents-${format === "tall" ? "9x16" : "16x9"}.mp4`;
const frames = args.frames ?? join(tmpdir(), `agents-frames-${format}`);

// Missing ffmpeg or an output folder should not cost a whole take.
const probe = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" });
if (probe.error || probe.status !== 0) fail("ffmpeg was not found on the PATH");
mkdirSync(dirname(out), { recursive: true });
if (args.poster) mkdirSync(dirname(args.poster), { recursive: true });
mkdirSync(frames, { recursive: true });
for (const name of readdirSync(frames))
  if (/^f\d{5}\.jpg$/.test(name)) unlinkSync(join(frames, name));

/** Playwright from the project, the e2e folder or NODE_PATH. */
function playwright() {
  const here = createRequire(import.meta.url);
  try {
    return here("playwright");
  } catch {
    return createRequire(new URL("../e2e/package.json", import.meta.url))("@playwright/test");
  }
}

/* ---------------- the virtual clock (runs in the page) ---------------- */

/**
 * Runs before the page's own scripts. Until __vtStart() everything is real;
 * after it, time moves only in __vtStep(ms): performance.now, frames of
 * requestAnimationFrame, setTimeout / setInterval, the document's CSS
 * animations and transitions, and playing videos (held at playback rate 0
 * and moved by seeking, so the page still sees them playing).
 */
function installVirtualClock() {
  const vt = {
    on: false,
    t: 0,
    raf: new Map(),
    rafSeq: 0,
    timers: new Map(),
    timerSeq: 1e7,
    seen: new WeakSet(), // animations already on the virtual clock
    video: new WeakMap(), // each playing video's virtual time
  };
  const realNow = performance.now.bind(performance);
  const realRaf = window.requestAnimationFrame.bind(window);
  const realCaf = window.cancelAnimationFrame.bind(window);
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);
  const realSetInterval = window.setInterval.bind(window);
  const realClearInterval = window.clearInterval.bind(window);

  performance.now = () => (vt.on ? vt.t : realNow());
  window.requestAnimationFrame = (cb) => {
    if (!vt.on) return realRaf(cb);
    vt.raf.set(++vt.rafSeq, cb);
    return vt.rafSeq;
  };
  window.cancelAnimationFrame = (id) => {
    if (!vt.raf.delete(id)) realCaf(id);
  };
  const addTimer = (cb, ms, rest, repeat) => {
    const every = Math.max(repeat ? 1 : 0, Number(ms) || 0);
    vt.timers.set(++vt.timerSeq, { at: vt.t + every, cb, rest, every: repeat ? every : 0 });
    return vt.timerSeq;
  };
  window.setTimeout = (cb, ms, ...rest) =>
    vt.on && typeof cb === "function"
      ? addTimer(cb, ms, rest, false)
      : realSetTimeout(cb, ms, ...rest);
  window.setInterval = (cb, ms, ...rest) =>
    vt.on && typeof cb === "function"
      ? addTimer(cb, ms, rest, true)
      : realSetInterval(cb, ms, ...rest);
  window.clearTimeout = (id) => {
    if (!vt.timers.delete(id)) realClearTimeout(id);
  };
  window.clearInterval = (id) => {
    if (!vt.timers.delete(id)) realClearInterval(id);
  };

  // Scroll-driven animations follow the scroll by themselves.
  const animations = () => document.getAnimations().filter((a) => a.timeline === document.timeline);
  /** Every animation is now held, and known to the clock. */
  const hold = () => {
    for (const a of animations()) {
      if (a.playState === "running") a.pause();
      vt.seen.add(a);
    }
  };

  window.__vtStart = () => {
    vt.on = true;
    vt.t = realNow();
    hold();
  };

  /** Ends what is left of the real-time pre-roll: no half-faded frame opens the take. */
  window.__vtSettle = () => {
    for (const a of document.getAnimations()) {
      const end = a.effect ? a.effect.getComputedTiming().endTime : Infinity;
      if (Number.isFinite(end)) {
        try {
          a.finish();
        } catch {
          // not finishable: left as it is
        }
      }
    }
    hold();
  };

  window.__vtStep = (ms) => {
    vt.t += ms;
    for (const a of animations()) {
      if (a.playState === "idle") continue;
      if (!vt.seen.has(a)) {
        // Started between two steps (a React commit, an observer, an event): it ran on
        // the real clock while the last frame was being taken. On the virtual one it
        // starts now.
        vt.seen.add(a);
        a.pause();
        a.currentTime = 0;
      } else if (a.playState === "finished") continue;
      if (a.playState === "running") a.pause();
      const end = a.effect ? a.effect.getComputedTiming().endTime : Infinity;
      const now = typeof a.currentTime === "number" ? a.currentTime : 0;
      if (now + ms >= end) {
        try {
          a.finish();
        } catch {
          // an endless animation never gets here
        }
      } else a.currentTime = now + ms;
    }
    for (let guard = 0; guard < 1000; guard++) {
      let next = null;
      for (const entry of vt.timers)
        if (entry[1].at <= vt.t && (!next || entry[1].at < next[1].at)) next = entry;
      if (!next) break;
      const [id, timer] = next;
      if (timer.every) timer.at += timer.every;
      else vt.timers.delete(id);
      try {
        timer.cb(...timer.rest);
      } catch (e) {
        console.error(e);
      }
    }
    // Videos: playing at rate 0, moved by seeking. A seek is only worth it once
    // the time is 1/60 s off (well under a frame of a 24–30 fps clip).
    const seeks = [];
    for (const v of document.querySelectorAll("video")) {
      if (v.paused || !(v.duration > 0)) {
        vt.video.delete(v);
        continue;
      }
      if (v.playbackRate !== 0) v.playbackRate = 0;
      const was = vt.video.get(v);
      let t =
        (was === undefined || Math.abs(was - v.currentTime) > 0.5 ? v.currentTime : was) +
        ms / 1000;
      if (t >= v.duration) t = v.loop ? t % v.duration : v.duration;
      vt.video.set(v, t);
      if (Math.abs(t - v.currentTime) < 1 / 60) continue;
      seeks.push(
        new Promise((resolve) => {
          const done = () => {
            realClearTimeout(timer);
            resolve();
          };
          const timer = realSetTimeout(done, 1500);
          v.addEventListener("seeked", done, { once: true });
          v.currentTime = t;
        }),
      );
    }
    const callbacks = [...vt.raf.values()];
    vt.raf.clear();
    for (const cb of callbacks) {
      try {
        cb(vt.t);
      } catch (e) {
        console.error(e);
      }
    }
    hold(); // started in this frame: they wait for the next step
    return Promise.all(seeks); // the frame is taken once the videos show the new time
  };
}

/* ---------------- the take ---------------- */

const { chromium } = playwright();
const browser = await chromium.launch();
const context = await browser.newContext(CONTEXTS[format]);
await context.addInitScript(installVirtualClock);
const page = await context.newPage();
page.on("pageerror", (e) => console.warn("page:", e.message.split("\n")[0]));

// Warm-up: photos and fonts in the cache before the take.
await page.goto(url, { waitUntil: "networkidle", timeout: 120_000 });
await page.evaluate(async () => {
  for (let y = 0; y < document.documentElement.scrollHeight; y += 500) {
    window.scrollTo(0, y);
    await new Promise((r) => setTimeout(r, 150));
  }
  window.scrollTo(0, 0);
});
await page.waitForTimeout(1500);
await page.goto(url + (url.includes("?") ? "&" : "?") + "demo=1", {
  waitUntil: "networkidle",
  timeout: 120_000,
});
// The overlay is a lazy chunk: R must reach it, or it would start later, mid-take.
await page.waitForSelector(".ad-root.is-on", { state: "attached", timeout: 60_000 });
await page.waitForTimeout(1500);
await page.evaluate(() => {
  document.documentElement.style.cursor = "none";
  window.__vtStart();
});
await page.keyboard.press("KeyR"); // the overlay starts over, on the virtual clock
await page.evaluate(() => window.__vtSettle());

const videoTimes = () =>
  page.evaluate(() =>
    [...document.querySelectorAll("video")].map((v) => +v.currentTime.toFixed(2)),
  );
const videosBefore = await videoTimes();
const total = Math.round(fps * seconds);
const started = Date.now();
for (let i = 0; i < total; i++) {
  await page.evaluate((ms) => window.__vtStep(ms), 1000 / fps);
  // page.screenshot keeps the device scale (the phone's 2.5×: 1080×1920)
  const shot = await page.screenshot({
    type: "jpeg",
    quality: 92,
    animations: "allow",
    caret: "initial",
  });
  writeFileSync(join(frames, `f${String(i).padStart(5, "0")}.jpg`), shot);
  if (i % (fps * 5) === 0)
    console.log(`${format}: frame ${i}/${total}, ${Math.round((Date.now() - started) / 1000)} s`);
}
// A playing video moves with the take (a paused one, e.g. off screen, does not).
console.log(
  `${format}: page videos ${videosBefore.join(", ")} s → ${(await videoTimes()).join(", ")} s`,
);
await browser.close();

/* ---------------- encoding ---------------- */

const ffmpeg = (...a) => {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: "inherit" });
  if (r.error) fail(`ffmpeg could not run: ${r.error.message}`);
  if (r.status !== 0) fail(`ffmpeg failed (frames kept in ${frames}): ${a.join(" ")}`);
};
ffmpeg(
  ...["-framerate", String(fps), "-i", join(frames, "f%05d.jpg")],
  ...[
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    crf,
    "-profile:v",
    "high",
    "-pix_fmt",
    "yuv420p",
  ],
  ...["-r", String(fps), "-movflags", "+faststart", out],
);
console.log(`${format}: ${out}`);
if (args.poster) {
  const at = Math.min(total - 1, Math.round(posterAt * fps));
  ffmpeg("-i", join(frames, `f${String(at).padStart(5, "0")}.jpg`), "-q:v", "5", args.poster);
  console.log(`${format}: ${args.poster}`);
}
