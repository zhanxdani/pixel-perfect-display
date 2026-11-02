/*
 * Shared recorder helpers (tutorials/README.md, «Запись»).
 *
 * The phone: iPhone 15 viewport 393×852 at 3× (1179×2556), touch, ru-RU,
 * Asia/Bishkek, light theme, the clock frozen in the tourist season. The
 * recording is a CDP screencast (PNG/JPEG frames with timestamps) assembled
 * by ffmpeg into a constant 30 fps H.264 clip — Playwright's own recordVideo
 * is too soft for text on a phone screen. Every meaningful action goes into
 * the sidecar <id>.events.json with its time from the first frame, so the
 * Remotion composition places touch indicators, zooms and captions in sync.
 */
import { spawn } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium, type Browser, type BrowserContext, type CDPSession, type Locator, type Page } from "playwright";

export const APP_URL = process.env["E2E_APP_URL"] ?? "http://127.0.0.1:5190";
const ROOT = resolve(import.meta.dirname, "..");
export const RECORDINGS = join(ROOT, "recordings");
const FRAMES = process.env["TUTORIALS_FRAMES_DIR"] ?? join(ROOT, "recordings", ".frames");
const BROWSER = process.env["TUTORIALS_CHROMIUM"] ?? "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome";

export const VIEWPORT = { width: 393, height: 852 };
export const SCALE = 3;
/** The frozen clock: a Thursday morning in the tourist season. */
export const FROZEN_TIME = "2027-06-10T09:41:00+06:00";

export type RecEvent = {
  t: number;
  type: "tap" | "type" | "scroll" | "step" | "focus";
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  label?: string;
  step?: number;
  key?: string;
};

type Frame = { file: string; ts: number };

export class Recorder {
  readonly id: string;
  readonly events: RecEvent[] = [];
  private frames: Frame[] = [];
  private firstTs: number | null = null;
  private cdp: CDPSession | null = null;
  private n = 0;
  private dir: string;
  page!: Page;
  context!: BrowserContext;
  private browser!: Browser;

  constructor(id: string) {
    this.id = id;
    this.dir = join(FRAMES, id);
  }

  /** Opens the phone, warms the given routes (vite compiles them), then starts the screencast. */
  async start(warm: string[]) {
    rmSync(this.dir, { recursive: true, force: true });
    mkdirSync(this.dir, { recursive: true });
    mkdirSync(RECORDINGS, { recursive: true });
    this.browser = await chromium.launch({
      ...(existsSync(BROWSER) ? { executablePath: BROWSER } : {}),
      args: ["--hide-scrollbars", "--force-device-scale-factor=3"],
    });
    this.context = await this.browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: SCALE,
      isMobile: true,
      hasTouch: true,
      locale: "ru-RU",
      timezoneId: "Asia/Bishkek",
      colorScheme: "light",
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    });
    await this.context.addInitScript(() => {
      // No install prompt, no update toast, no «visits» counting (InstallPrompt.tsx, pwa.ts).
      try {
        localStorage.setItem("tourricon:install-dismissed", String(Date.now()));
        localStorage.setItem("tourricon:visits", "0");
        localStorage.setItem("tourricon:sw", "off");
      } catch {
        /* storage may be unavailable */
      }
      // Hide the caret of focused fields between keystrokes? No: a caret reads as real typing.
      const style = document.createElement("style");
      style.textContent = "* { cursor: none !important; }";
      document.addEventListener("DOMContentLoaded", () => document.head.appendChild(style));
    });
    // Never write anywhere: the recording reads public data only. Reads are
    // GETs and the read-only RPCs; anything that looks like a write is refused.
    const WRITE_RPC =
      /\/rest\/v1\/rpc\/(admin_|save_|create_|delete_|set_|submit_|update_|toggle_|report_|add_|edit_|withdraw_|become_|purge_|queue_|telegram_|unlink_|mark_|reply_|claim|cancel|accept|reject|change|apply|insert|upsert|send|ping|kick|log_)/;
    await this.context.route(/\/(rest|auth|functions|storage)\/v1\//, (route) => {
      const req = route.request();
      const url = req.url();
      const method = req.method();
      if (method === "GET" || method === "HEAD" || method === "OPTIONS") return route.continue();
      if (/\/rest\/v1\/rpc\//.test(url) && !WRITE_RPC.test(url)) return route.continue();
      return route.abort();
    });
    // Third-party analytics hosts only (not the app's own src/lib/posthog.ts module).
    await this.context.route(/^https?:\/\/[^/]*(posthog\.com|sentry\.io|googletagmanager\.com)\//, (route) =>
      route.abort(),
    );
    this.page = await this.context.newPage();
    await this.page.clock.install({ time: new Date(FROZEN_TIME) });
    for (const path of warm) {
      await this.page.goto(APP_URL + path, { waitUntil: "networkidle" });
    }
    await this.page.goto("about:blank");

    this.cdp = await this.context.newCDPSession(this.page);
    this.cdp.on("Page.screencastFrame", (frame) => {
      const file = join(this.dir, `${String(this.n++).padStart(6, "0")}.jpg`);
      writeFileSync(file, Buffer.from(frame.data, "base64"));
      const ts = frame.metadata.timestamp ?? performance.now() / 1000;
      if (this.firstTs === null) {
        this.firstTs = ts;
        this.wallStart = Date.now();
      }
      this.frames.push({ file, ts });
      void this.cdp?.send("Page.screencastFrameAck", { sessionId: frame.sessionId });
    });
    await this.cdp.send("Page.startScreencast", {
      format: "jpeg",
      quality: 92,
      everyNthFrame: 1,
      maxWidth: VIEWPORT.width * SCALE,
      maxHeight: VIEWPORT.height * SCALE,
    });
  }

  /** Milliseconds since the first recorded frame (wall clock, anchored on the first frame). */
  private stamp(): number {
    if (this.wallStart === null) return 0;
    return Date.now() - this.wallStart;
  }
  private wallStart: number | null = null;

  /**
   * A step caption change; `key` names the caption in captions.ts. With a
   * `focus` element its box goes along: the composition zooms on it.
   */
  async step(step: number, key: string, focus?: Locator) {
    const box = focus ? await focus.boundingBox() : null;
    this.events.push({
      t: this.stamp(),
      type: "step",
      step,
      key,
      ...(box ? { x: box.x, y: box.y, w: box.width, h: box.height } : {}),
    });
  }

  /** The element the composition zooms on now (after any scroll), for the step `key`. */
  async focus(key: string, target: Locator) {
    const box = await target.boundingBox();
    if (!box) throw new Error(`no box for focus ${key}`);
    this.events.push({ t: this.stamp(), type: "focus", key, x: box.x, y: box.y, w: box.width, h: box.height });
  }

  /** Taps an element like a person: short pause before and after. */
  async tap(target: Locator, label?: string, { before = 350, after = 800 } = {}) {
    await this.reveal(target);
    await this.page.waitForTimeout(before);
    const box = await target.boundingBox();
    if (!box) throw new Error(`no box for ${label ?? target.toString()}`);
    this.events.push({
      t: this.stamp(),
      type: "tap",
      x: box.x,
      y: box.y,
      w: box.width,
      h: box.height,
      ...(label ? { label } : {}),
    });
    await target.tap();
    await this.page.waitForTimeout(after);
  }

  /** Types into a field at a human pace. */
  async type(target: Locator, text: string, label?: string) {
    await this.reveal(target);
    const box = await target.boundingBox();
    if (!box) throw new Error(`no box for ${label ?? target.toString()}`);
    this.events.push({
      t: this.stamp(),
      type: "type",
      x: box.x,
      y: box.y,
      w: box.width,
      h: box.height,
      ...(label ? { label } : {}),
    });
    await target.tap();
    await this.page.waitForTimeout(300);
    await target.pressSequentially(text, { delay: 70 });
    await this.page.waitForTimeout(700);
  }

  /** Scrolls smoothly until `target` is fully on screen (if it is not). */
  async reveal(target: Locator) {
    await target.first().waitFor({ state: "attached" });
    const box = await target.boundingBox();
    if (!box) return;
    const margin = 24;
    if (box.y < margin) await this.scroll(Math.round(box.y - VIEWPORT.height * 0.3), 600);
    else if (box.y + box.height > VIEWPORT.height - 140)
      await this.scroll(Math.round(box.y + box.height - VIEWPORT.height + 160), 600);
  }

  /** A smooth scroll by `dy` CSS px: the page's own smooth scrolling (about `ms` long). */
  async scroll(dy: number, ms = 700) {
    this.events.push({ t: this.stamp(), type: "scroll", y: dy });
    await this.page.evaluate((top) => window.scrollBy({ top, behavior: "smooth" }), dy);
    await this.page.waitForTimeout(ms + 300);
  }

  /** Scrolls until `target` sits around a third from the top of the screen. */
  async scrollTo(target: Locator, ms = 700) {
    const box = await target.boundingBox();
    if (!box) return;
    const dy = Math.round(box.y - VIEWPORT.height * 0.3);
    if (Math.abs(dy) > 8) await this.scroll(dy, ms);
  }

  /**
   * A horizontal swipe inside `target` (a carousel). The gesture and its
   * indicator are placed inside the visible part of the element: a slide
   * that already moved may start off screen.
   */
  async swipe(target: Locator, direction: "left" | "right" = "left", label?: string) {
    const raw = await target.boundingBox();
    if (!raw) throw new Error(`no box for ${label ?? target.toString()}`);
    const left = Math.max(0, raw.x);
    const right = Math.min(VIEWPORT.width, raw.x + raw.width);
    const box = { x: left, y: raw.y, width: right - left, height: raw.height };
    const y = box.y + box.height / 2;
    const from = direction === "left" ? box.x + box.width * 0.8 : box.x + box.width * 0.2;
    const to = direction === "left" ? box.x + box.width * 0.2 : box.x + box.width * 0.8;
    this.events.push({
      t: this.stamp(),
      type: "tap",
      x: from - 22,
      y: y - 22,
      w: 44,
      h: 44,
      label: label ?? "swipe",
    });
    const cdp = this.cdp!;
    const steps = 14;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
    for (let i = 1; i <= steps; i++) {
      const p = i / steps;
      const eased = 1 - Math.pow(1 - p, 3);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: from + (to - from) * eased, y }],
      });
      await this.page.waitForTimeout(18);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await this.page.waitForTimeout(800);
  }

  async wait(ms: number) {
    await this.page.waitForTimeout(ms);
  }

  /** Stops the screencast, assembles the clip, writes the sidecar. */
  async finish() {
    await this.page.waitForTimeout(600);
    await this.cdp?.send("Page.stopScreencast");
    await this.browser.close();
    if (this.frames.length < 2) throw new Error("no frames recorded");
    const first = this.frames[0]!.ts;
    // The concat demuxer: each frame lasts until the next one; frames are
    // then sampled to a constant 30 fps.
    const list = this.frames
      .map((f, i) => {
        const next = this.frames[i + 1];
        const dur = next ? Math.max(0.001, next.ts - f.ts) : 1 / 30;
        return `file '${f.file}'\nduration ${dur.toFixed(4)}`;
      })
      .join("\n");
    const listFile = join(this.dir, "frames.txt");
    writeFileSync(listFile, list + `\nfile '${this.frames[this.frames.length - 1]!.file}'\n`);
    const out = join(RECORDINGS, `${this.id}.mp4`);
    const durationMs = Math.round((this.frames[this.frames.length - 1]!.ts - first) * 1000);
    writeFileSync(
      join(RECORDINGS, `${this.id}.events.json`),
      JSON.stringify({ id: this.id, durationMs, viewport: VIEWPORT, events: this.events }, null, 2),
    );
    await run("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      listFile,
      "-vf",
      // 1179 px is odd: drop one column (no resampling) for yuv420p.
      "crop=1178:2556:0:0,fps=30,format=yuv420p",
      "-c:v",
      "libx264",
      "-preset",
      "slow",
      "-crf",
      "12",
      "-movflags",
      "+faststart",
      out,
    ]);
    rmSync(this.dir, { recursive: true, force: true });
    return { out, durationMs, frames: this.frames.length };
  }
}

function run(cmd: string, args: string[]) {
  return new Promise<void>((resolvePromise, reject) => {
    const p = spawn(cmd, args, { stdio: "inherit" });
    p.on("exit", (code) => (code === 0 ? resolvePromise() : reject(new Error(`${cmd} exited ${code}`))));
  });
}
