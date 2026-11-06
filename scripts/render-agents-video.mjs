#!/usr/bin/env node
/*
 * Renders the «AI Agents Building» video (docs/agents-demo.md) from the dev
 * server, frame by frame, on a virtual clock: the overlay, CSS animations and
 * transitions, timers and the page's own videos all move exactly 1/fps per
 * frame however long a screenshot takes, so any frame rate comes out smooth
 * and at true speed. ffmpeg joins the frames into an H.264 MP4.
 *
 *   npm run dev   # the overlay runs on the dev server (or a `vite build --mode demo`)
 *   node scripts/render-agents-video.mjs --format wide --out public/media/agents/ai-agents-16x9.mp4 \
 *     --poster public/media/agents/ai-agents-16x9.jpg
 *   node scripts/render-agents-video.mjs --format tall --out public/media/agents/ai-agents-9x16.mp4 \
 *     --poster public/media/agents/ai-agents-9x16.jpg
 *
 * Options: --url (http://localhost:8080/), --fps (90), --seconds (31),
 * --crf (26, lower is sharper and heavier), --poster-at (12 s), --frames <dir>.
 * Formats: wide — 1920×1080, a laptop; tall — 1080×1920, a 432×768 phone at 2.5×.
 * Needs Playwright with its Chromium (`npm i -D playwright` or the e2e
 * folder's install) and ffmpeg on the PATH.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .flatMap((a, i, all) => (a.startsWith("--") ? [[a.slice(2), all[i + 1]]] : [])),
);
const format = args.format === "tall" ? "tall" : "wide";
const url = args.url ?? "http://localhost:8080/";
const fps = Number(args.fps ?? 90);
const seconds = Number(args.seconds ?? 31);
const crf = String(args.crf ?? 26);
const out = args.out ?? `ai-agents-${format === "tall" ? "9x16" : "16x9"}.mp4`;
const frames = args.frames ?? join(tmpdir(), `agents-frames-${format}`);

/** Playwright from the project, the e2e folder or NODE_PATH. */
function playwright() {
  const here = createRequire(import.meta.url);
  try {
    return here("playwright");
  } catch {
    return createRequire(new URL("../e2e/package.json", import.meta.url))("@playwright/test");
  }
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

/**
 * Runs in the page before its own scripts. Until __vtStart() everything is
 * real; after it, time moves only in __vtStep(ms): performance.now, frames
 * of requestAnimationFrame, setTimeout / setInterval, the document's CSS
 * animations; playing videos get the playback rate that matches.
 */
function installVirtualClock() {
  const vt = {
    on: false,
    t: 0,
    real: 0,
    raf: new Map(),
    rafSeq: 0,
    timers: new Map(),
    timerSeq: 1e7,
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
  const holdNew = () => {
    for (const a of animations()) if (a.playState === "running") a.pause();
  };

  window.__vtStart = () => {
    vt.on = true;
    vt.t = realNow();
    vt.real = realNow();
    holdNew();
  };

  window.__vtStep = (ms) => {
    vt.t += ms;
    for (const a of animations()) {
      if (a.playState === "finished" || a.playState === "idle") continue;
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
    const real = realNow();
    const rate = Math.min(16, Math.max(0.0625, ms / Math.max(1, real - vt.real)));
    vt.real = real;
    for (const v of document.querySelectorAll("video")) if (!v.paused) v.playbackRate = rate;
    const callbacks = [...vt.raf.values()];
    vt.raf.clear();
    for (const cb of callbacks) {
      try {
        cb(vt.t);
      } catch (e) {
        console.error(e);
      }
    }
    holdNew(); // started in this frame: they wait for the next step
  };
}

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

rmSync(frames, { recursive: true, force: true });
mkdirSync(frames, { recursive: true });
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
// The page's own videos should have moved about as many seconds as the take.
console.log(
  `${format}: page videos ${videosBefore.join(", ")} s → ${(await videoTimes()).join(", ")} s`,
);
await browser.close();

const ffmpeg = (...a) => {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${a.join(" ")}`);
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
  const at = Math.min(total - 1, Math.round(Number(args["poster-at"] ?? 12) * fps));
  ffmpeg(
    "-i",
    join(frames, `f${String(at).padStart(5, "0")}.jpg`),
    "-vf",
    "scale=iw/2:-2",
    "-q:v",
    "4",
    args.poster,
  );
  console.log(`${format}: ${args.poster}`);
}
