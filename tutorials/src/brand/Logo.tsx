import React from "react";
import { Easing, interpolate, useCurrentFrame } from "remotion";
import { colors, EASE, font } from "./tokens.ts";
import { RAM_MARK_PATHS, RAM_MARK_VIEWBOX } from "./ramMarkPaths.ts";

/*
 * The wordmark «Tourricon» (src/components/Logo.tsx): Manrope ExtraBold, the
 * double «rr» replaced by the ram-horn mark (kochkor müyüz) in the brand
 * teal. `drawFrom` animates the mark drawing on (the horns' outline runs
 * along the shapes, then the fill comes in) and the letters rising 8 px with
 * a 2-frame stagger.
 */
const NAME = "Tourricon";
const SPLIT = NAME.indexOf("rr");

export function Logo({
  size = 96,
  color = colors.foreground,
  mark = colors.primary,
  drawFrom,
  drawFrames = 22,
}: {
  /** Font size in px; the mark scales with it. */
  size?: number;
  color?: string;
  mark?: string;
  /** Frame at which the draw-on starts; omit for a static logo. */
  drawFrom?: number;
  drawFrames?: number;
}) {
  const frame = useCurrentFrame();
  const ease = Easing.bezier(...EASE);
  const t = drawFrom === undefined ? 1 : interpolate(frame - drawFrom, [0, drawFrames], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  // The fill arrives in the second half of the draw.
  const fill = drawFrom === undefined ? 1 : interpolate(t, [0.55, 1], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const before = NAME.slice(0, SPLIT);
  const after = NAME.slice(SPLIT + 2);
  const letter = (ch: string, i: number) => {
    const p =
      drawFrom === undefined
        ? 1
        : interpolate(frame - drawFrom - 10 - i * 2, [0, 12], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
    return (
      <span key={i} style={{ display: "inline-block", opacity: p, transform: `translateY(${(1 - p) * 8}px)` }}>
        {ch}
      </span>
    );
  };
  return (
    <span
      aria-label={NAME}
      style={{
        display: "inline-flex",
        alignItems: "baseline",
        fontFamily: font.family,
        fontWeight: 800,
        fontSize: size,
        letterSpacing: "-0.03em",
        lineHeight: 1,
        color,
        whiteSpace: "nowrap",
      }}
    >
      {before.split("").map(letter)}
      <svg
        viewBox={RAM_MARK_VIEWBOX}
        style={{ height: "0.74em", width: "1.25em", margin: "0 0.02em", overflow: "visible", alignSelf: "flex-end", transform: "translateY(0.02em)" }}
        aria-hidden
      >
        {RAM_MARK_PATHS.map((d, i) => (
          <path
            key={i}
            d={d}
            pathLength={1}
            fill={mark}
            fillOpacity={fill}
            stroke={mark}
            strokeWidth={drawFrom === undefined ? 0 : 3.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={1}
            strokeDashoffset={1 - t}
            style={{ transition: "none" }}
          />
        ))}
      </svg>
      {after.split("").map((ch, i) => letter(ch, i + before.length + 2))}
    </span>
  );
}
