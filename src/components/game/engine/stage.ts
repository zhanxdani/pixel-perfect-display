import {
  ACESFilmicToneMapping,
  DirectionalLight,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
  type Mesh,
} from "three";
import { makeSound } from "./sound";

/**
 * What every game of the site needs round its own scene: the loop, the pause
 * when nobody looks, the size, a simpler picture for a slow phone, the end.
 */
export abstract class Stage {
  state: "loading" | "ready" | "running" | "paused" | "falling" | "over" = "loading";
  protected renderer: WebGLRenderer;
  protected scene = new Scene();
  protected camera = new PerspectiveCamera(55, 1, 0.1, 900);
  /** Its shadows are what a slow phone goes without. */
  protected sun = new DirectionalLight("#fff", 2.6);
  protected sound = makeSound();
  protected clock = 0;
  protected gone = false;
  private raf = 0;
  private last = 0;
  private slow = { ms: 16, frames: 0, scale: 1, before: 0, done: false };
  private stop: (() => void)[] = [];

  constructor(
    protected canvas: HTMLCanvasElement,
    private onPaused: () => void,
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
  }

  protected abstract advance(dt: number): void;
  protected abstract draw(dt: number): void;

  /** The scene is built: show it. */
  protected open() {
    this.resize();
    const seen = new ResizeObserver(() => this.resize());
    seen.observe(this.canvas.parentElement ?? this.canvas);
    // Told even in a pause: «3, 2, 1» must not end while nobody looks.
    const away = () => (this.state === "paused" ? this.onPaused() : this.pause());
    const hidden = () => document.hidden && away();
    const back = () => this.redraw();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("blur", away);
    this.canvas.addEventListener("webglcontextlost", away);
    this.canvas.addEventListener("webglcontextrestored", back);
    this.stop.push(
      () => seen.disconnect(),
      () => document.removeEventListener("visibilitychange", hidden),
      () => window.removeEventListener("blur", away),
      () => this.canvas.removeEventListener("webglcontextlost", away),
      () => this.canvas.removeEventListener("webglcontextrestored", back),
    );
    this.state = "ready";
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  pause() {
    if (this.state !== "running") return;
    this.state = "paused";
    this.onPaused();
  }

  resume() {
    if (this.state !== "paused") return;
    this.state = "running";
    this.last = performance.now();
  }

  setSound(v: boolean) {
    this.sound.set(v);
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    for (const f of this.stop) f();
    this.sound.dispose();
    this.scene.traverse((o) => (o as Mesh).geometry?.dispose());
    this.renderer.dispose();
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const passed = (now - this.last) / 1000;
    const dt = Math.min(0.1, passed);
    this.last = now;
    if (this.state === "paused") return;
    this.pace(Math.min(1, passed));
    this.clock += dt;
    this.advance(dt);
    this.draw(dt);
  };

  /**
   * Fewer points on a slow phone, in two steps; the second takes the shadows too.
   * If they gave nothing, the browser itself goes at 30 frames a second (an
   * iPhone saving its battery) and the full picture comes back.
   */
  private pace(passed: number) {
    const s = this.slow;
    s.ms += (passed * 1000 - s.ms) * 0.05;
    if (s.done || ++s.frames < 90) return;
    s.frames = 0;
    if (s.ms <= 23) return;
    if (s.scale > 0.65) {
      s.before ||= s.ms;
      s.scale *= 0.8;
    } else {
      s.done = true;
      if (s.ms < s.before * 0.85) return;
      s.scale = 1;
    }
    this.sun.castShadow = s.scale > 0.65;
    this.resize();
  }

  private resize() {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.slow.scale);
    this.renderer.setSize(box.width, box.height, false);
    this.camera.aspect = box.width / box.height;
    this.camera.updateProjectionMatrix();
    this.redraw();
  }

  /** A new size clears the picture, and in a pause no frame would draw it again. */
  private redraw() {
    if (this.state === "paused") this.draw(0);
  }
}
