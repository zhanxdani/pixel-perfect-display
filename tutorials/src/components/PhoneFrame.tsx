import React from "react";
import { colors, shadow } from "../brand/tokens.ts";
import { VIEWPORT } from "../viewport.ts";

/*
 * A generic modern phone drawn in CSS: a dark body with a 56 px corner
 * radius, a 10 px bezel, a pill camera cutout and a long, very soft shadow.
 * No brand marks. The children (the recording) fill the screen, clipped to
 * the screen radius. `screenWidth` sets the size; the screen keeps the
 * recording's 393:852 aspect.
 */
export const BEZEL = 10;
export const BODY_RADIUS = 56;

/** The status band above the recording, in phone CSS px (the site reserves no safe area). */
export const STATUS_BAND = 44;

export function phoneGeometry(screenWidth: number) {
  const scale = screenWidth / VIEWPORT.width;
  const band = Math.round(STATUS_BAND * scale);
  const screenHeight = Math.round(VIEWPORT.height * scale) + band;
  return {
    screenWidth,
    screenHeight,
    /** Canvas px of the status band at the top of the screen. */
    band,
    bodyWidth: screenWidth + BEZEL * 2,
    bodyHeight: screenHeight + BEZEL * 2,
    /** Canvas px per phone CSS px. */
    scale,
  };
}

export function PhoneFrame({
  screenWidth,
  children,
  style,
}: {
  screenWidth: number;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  const g = phoneGeometry(screenWidth);
  return (
    <div
      style={{
        position: "relative",
        width: g.bodyWidth,
        height: g.bodyHeight,
        borderRadius: BODY_RADIUS,
        background: colors.foreground,
        boxShadow: shadow.phone,
        ...style,
      }}
    >
      {/* A hairline highlight on the body's edge. */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          borderRadius: BODY_RADIUS,
          boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,.10), inset 0 1px 0 rgba(255,255,255,.18)",
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: BEZEL,
          top: BEZEL,
          width: g.screenWidth,
          height: g.screenHeight,
          borderRadius: BODY_RADIUS - BEZEL,
          overflow: "hidden",
          background: colors.background,
          // Keeps the rounded clip crisp in Chrome while the parent scales.
          transform: "translateZ(0)",
        }}
      >
        {children}
      </div>
      {/* The camera pill. */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: BEZEL + 14,
          width: Math.round(g.screenWidth * 0.26),
          height: 30,
          transform: "translateX(-50%)",
          borderRadius: 999,
          background: colors.foreground,
          boxShadow: "inset 0 0 0 1px rgba(255,255,255,.06)",
        }}
      />
    </div>
  );
}
