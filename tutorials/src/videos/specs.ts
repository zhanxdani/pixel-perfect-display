import t2 from "../../recordings/T2-TourCard.events.json" with { type: "json" };
import type { VideoId } from "../captions.ts";
import { Timeline, type Sidecar } from "../sync.ts";

/*
 * The videos: each one's sidecar, how its recording is cut (speeds per
 * step, at most 1.6× and never on typing) and which steps zoom. Plain data,
 * no JSX: scripts/render.ts reads it too (for the .srt captions).
 */
export type TutorialSpec = {
  id: VideoId;
  sidecar: Sidecar;
  timeline: Timeline;
  /** Steps that zoom on their box (step events with a box): key → zoom scale. */
  zoomSteps?: Record<string, number>;
  /** How long a zoom holds (output frames) after its step starts. */
  zoomHold?: number;
  withAside?: boolean;
  statusBarLight?: boolean;
};

const T2_SIDECAR = t2 as Sidecar;

export const T2: TutorialSpec = {
  id: "T2-TourCard",
  sidecar: T2_SIDECAR,
  // Reading parts at real time, the long scrolls a little faster.
  timeline: Timeline.fromSteps(T2_SIDECAR, { card: 1.15, gallery: 1.1, facts: 1, program: 1.4, reviews: 1.2 }),
  zoomSteps: { facts: 1.3 },
  zoomHold: 60,
};

export const SPECS: TutorialSpec[] = [T2];
