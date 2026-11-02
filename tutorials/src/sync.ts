/*
 * The sidecar of a recording (recordings/<id>.events.json, written by
 * record/lib.ts) and the mapping between recording time and composition
 * frames. A video may cut, speed up or hold parts of the recording: the
 * `Timeline` describes it as segments, and every sidecar time goes through
 * the same mapping, so touch indicators, zooms and captions stay in sync.
 */
import { VIEWPORT } from "./viewport.ts";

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

export type Sidecar = {
  id: string;
  durationMs: number;
  viewport: { width: number; height: number };
  events: RecEvent[];
};

/** A box in the phone's CSS px (393×852). */
export type Box = { x: number; y: number; w: number; h: number };

export const FPS = 30;

/**
 * One piece of the recording in the output: `from`…`to` ms of the source
 * played at `speed` (1 = real time), optionally preceded by a `hold` of the
 * first frame for `holdMs`.
 */
export type Segment = { from: number; to: number; speed?: number; holdMs?: number };

export class Timeline {
  readonly segments: Segment[];
  /** Output offset (ms) of each segment's start. */
  private starts: number[] = [];
  readonly durationMs: number;

  constructor(segments: Segment[]) {
    this.segments = segments;
    let t = 0;
    for (const s of segments) {
      this.starts.push(t);
      t += (s.holdMs ?? 0) + (s.to - s.from) / (s.speed ?? 1);
    }
    this.durationMs = t;
  }

  /** The whole recording at real time. */
  static whole(durationMs: number) {
    return new Timeline([{ from: 0, to: durationMs }]);
  }

  /**
   * One segment per step: from `leadMs` before the first step to the end,
   * each step's stretch at its own speed (1 = real time, at most 1.6).
   */
  static fromSteps(sidecar: Sidecar, speeds: Record<string, number>, leadMs = 600) {
    const steps = sidecar.events.filter((e) => e.type === "step");
    if (steps.length === 0) return Timeline.whole(sidecar.durationMs);
    const segments: Segment[] = steps.map((e, i) => ({
      from: i === 0 ? Math.max(0, e.t - leadMs) : e.t,
      to: steps[i + 1]?.t ?? sidecar.durationMs,
      speed: Math.min(1.6, speeds[e.key ?? ""] ?? 1),
    }));
    return new Timeline(segments);
  }

  /** The segments with their output frame range: [{ from, duration, segment }]. */
  segmentFrames() {
    return this.segments.map((segment, i) => {
      const start = this.starts[i]!;
      const len = (segment.holdMs ?? 0) + (segment.to - segment.from) / (segment.speed ?? 1);
      return {
        segment,
        from: Math.round((start / 1000) * FPS),
        duration: Math.max(1, Math.round(((start + len) / 1000) * FPS) - Math.round((start / 1000) * FPS)),
      };
    });
  }

  get durationInFrames() {
    return Math.ceil((this.durationMs / 1000) * FPS);
  }

  /** Output time (ms) of a source time; null when the moment is cut out. */
  outOf(srcMs: number): number | null {
    for (const [i, s] of this.segments.entries()) {
      if (srcMs >= s.from && srcMs <= s.to) {
        return this.starts[i]! + (s.holdMs ?? 0) + (srcMs - s.from) / (s.speed ?? 1);
      }
    }
    return null;
  }

  /** Source time (ms) shown at an output time. */
  srcOf(outMs: number): number {
    for (const [i, s] of this.segments.entries()) {
      const start = this.starts[i]!;
      const hold = s.holdMs ?? 0;
      const len = hold + (s.to - s.from) / (s.speed ?? 1);
      if (outMs < start + len || i === this.segments.length - 1) {
        const within = Math.max(0, outMs - start - hold);
        return Math.min(s.to, s.from + within * (s.speed ?? 1));
      }
    }
    return this.segments[this.segments.length - 1]!.to;
  }

  /** The source time at an output frame. */
  srcAtFrame(frame: number) {
    return this.srcOf((frame / FPS) * 1000);
  }

  /** Output frame of a source time (rounded); null when cut out. */
  frameOf(srcMs: number): number | null {
    const out = this.outOf(srcMs);
    return out === null ? null : Math.round((out / 1000) * FPS);
  }
}

/** Events of one type with their output frame, in order; cut-out events are dropped. */
export function eventsAt(sidecar: Sidecar, timeline: Timeline, type: RecEvent["type"]) {
  return sidecar.events
    .filter((e) => e.type === type)
    .map((e) => ({ ...e, frame: timeline.frameOf(e.t) }))
    .filter((e): e is RecEvent & { frame: number } => e.frame !== null);
}

export const boxOf = (e: RecEvent): Box | null =>
  e.x !== undefined && e.y !== undefined ? { x: e.x, y: e.y, w: e.w ?? 44, h: e.h ?? 44 } : null;

export { VIEWPORT };
