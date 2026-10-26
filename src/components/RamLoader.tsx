import { useId } from "react";
import { RAM_MARK_PATHS, RAM_MARK_VIEWBOX } from "@/components/ramMarkPaths";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

/*
 * The logo's «rr» with its horns growing (docs/living-home.md, «Загрузка»):
 * the stems stand, each horn appears along its curl — a mask turns around the
 * curl's centre, from the stem up and over — holds, fades and grows again.
 * With reduced motion the horns only fade in and out. ram-* keyframes in styles.css.
 */

const [LEFT_STEM, RIGHT_STEM, RIGHT_HORN, LEFT_HORN] = RAM_MARK_PATHS as [
  string,
  string,
  string,
  string,
];
/** Centres of the curls in the mark's coordinates; the left one mirrors the right. */
const RIGHT_CURL = { x: 88, y: 19 };
const LEFT_CURL = { x: 14, y: 19 };
/**
 * The mask turns twice around a curl's centre: first the outer part of the
 * horn (a ring from INNER to OUTER), then the curl at its centre (a disk of
 * INNER), so the curl's tip never shows before the horn has grown to it. A
 * ring or disk is a circle's stroke: r in the middle, stroke-width its depth.
 */
const INNER = 14;
const OUTER = 46;
/** Where the turn starts: towards the stem (screen angles, clockwise). */
const START_DEG = 140;
export function RamGrowing({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const sweep = (cx: number, cy: number, mirrored: boolean) => {
    const transform = mirrored
      ? `translate(${2 * cx} 0) scale(-1 1) rotate(${START_DEG} ${cx} ${cy})`
      : `rotate(${START_DEG} ${cx} ${cy})`;
    return (
      <>
        <circle
          cx={cx}
          cy={cy}
          r={(INNER + OUTER) / 2}
          fill="none"
          stroke="#fff"
          strokeWidth={OUTER - INNER}
          pathLength={100}
          className="ram-sweep"
          transform={transform}
        />
        <circle
          cx={cx}
          cy={cy}
          r={INNER / 2}
          fill="none"
          stroke="#fff"
          strokeWidth={INNER + 0.5}
          pathLength={100}
          className="ram-sweep-curl"
          transform={transform}
        />
      </>
    );
  };
  return (
    <svg
      viewBox={RAM_MARK_VIEWBOX}
      fill="currentColor"
      aria-hidden="true"
      className={cn("shrink-0 overflow-visible", className)}
    >
      <defs>
        <mask id={`${id}-r`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="160" height="100">
          {sweep(RIGHT_CURL.x, RIGHT_CURL.y, false)}
        </mask>
        <mask id={`${id}-l`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="160" height="100">
          {sweep(LEFT_CURL.x, LEFT_CURL.y, true)}
        </mask>
      </defs>
      <path d={LEFT_STEM} />
      <path d={RIGHT_STEM} />
      <g className="ram-horns">
        <path d={RIGHT_HORN} mask={`url(#${id}-r)`} />
        <path d={LEFT_HORN} mask={`url(#${id}-l)`} />
      </g>
    </svg>
  );
}

/**
 * A page that takes long to load (the router's pending component, after
 * 700 ms): the growing horns and «Загрузка…» in the middle of the screen,
 * over the page under the header — the page may still be scrolled down
 * where the link was.
 */
export function PageLoader() {
  const t = useT();
  return (
    <div className="min-h-[60svh]">
      <div
        role="status"
        className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-background text-primary"
      >
        <RamGrowing className="h-14 w-24" />
        <span className="text-[14px] font-medium text-muted-foreground">{t.common.loading}</span>
      </div>
    </div>
  );
}
