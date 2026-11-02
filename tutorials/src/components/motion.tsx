import React from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { colors, EASE, font, glass, radius, shadow } from "../brand/tokens.ts";
import type { Box } from "../sync.ts";

/*
 * The motion language shared by every video (tutorials/README.md): the
 * touch indicator, the focus zoom, the highlight halo, the step chip with
 * its caption, the progress bar. Everything eases with the house bezier or
 * a heavily damped spring; nothing bounces more than once.
 */
export const ease = Easing.bezier(...EASE);

const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** 0→1 over `frames` from `from`, with the house easing. */
export function progress(frame: number, from: number, frames: number) {
  return interpolate(frame - from, [0, frames], [0, 1], { ...clamp, easing: ease });
}

/** Maps a phone CSS-px box to canvas px, given the screen's origin and scale. */
export function toCanvas(box: Box, origin: { x: number; y: number; scale: number }) {
  return {
    x: origin.x + box.x * origin.scale,
    y: origin.y + box.y * origin.scale,
    w: box.w * origin.scale,
    h: box.h * origin.scale,
  };
}

/* ---------------- TouchIndicator ---------------- */

/**
 * A 44 px circle in the brand teal (22 % fill, 2 px white ring) appears 4
 * frames before the tap, presses to 0.85 and sends a ripple to 2.2× that
 * fades over 12 frames. `at` is the tap's frame; the indicator is placed at
 * the center of the element's box (canvas px).
 */
export function TouchIndicator({ at, x, y, size = 44 }: { at: number; x: number; y: number; size?: number }) {
  const frame = useCurrentFrame();
  const rel = frame - (at - 4);
  if (rel < 0 || rel > 22) return null;
  const appear = interpolate(rel, [0, 4], [0, 1], clamp);
  const press = rel < 4 ? 1 : rel < 8 ? interpolate(rel, [4, 8], [1, 0.85], { ...clamp, easing: ease }) : interpolate(rel, [8, 16], [0.85, 1], { ...clamp, easing: ease });
  const fade = interpolate(rel, [14, 22], [1, 0], clamp);
  const ripple = interpolate(rel, [4, 16], [1, 2.2], { ...clamp, easing: ease });
  const rippleOpacity = interpolate(rel, [4, 16], [0.5, 0], clamp);
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: x - size / 2,
          top: y - size / 2,
          width: size,
          height: size,
          borderRadius: "50%",
          border: `2px solid ${colors.primary}`,
          opacity: rippleOpacity * (rel >= 4 ? 1 : 0),
          transform: `scale(${ripple})`,
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: x - size / 2,
          top: y - size / 2,
          width: size,
          height: size,
          borderRadius: "50%",
          background: `${colors.primary}38`,
          boxShadow: "0 0 0 2px rgba(255,255,255,.95), 0 2px 10px rgba(22,25,28,.18)",
          opacity: appear * fade,
          transform: `scale(${appear * press})`,
          pointerEvents: "none",
        }}
      />
    </>
  );
}

/** A soft pulsing ring on a field while something is typed into it. */
export function TypingRing({ from, to, box }: { from: number; to: number; box: { x: number; y: number; w: number; h: number } }) {
  const frame = useCurrentFrame();
  if (frame < from - 4 || frame > to + 8) return null;
  const inOut = Math.min(progress(frame, from - 4, 8), 1 - progress(frame, to, 8));
  const pulse = 0.5 + 0.5 * Math.sin(((frame - from) / 30) * Math.PI * 2);
  return (
    <div
      style={{
        position: "absolute",
        left: box.x - 6,
        top: box.y - 6,
        width: box.w + 12,
        height: box.h + 12,
        borderRadius: radius.md + 4,
        boxShadow: `0 0 0 ${2 + pulse}px ${colors.primary}${pulse > 0.5 ? "AA" : "77"}`,
        opacity: inOut,
        pointerEvents: "none",
      }}
    />
  );
}

/* ---------------- Highlight ---------------- */

/** A rounded halo (#E6F1F1 → 60 % + 2 px primary outline) around an element, 10 frames in. */
export function Highlight({ from, to, box, pad = 8, r = radius.md }: { from: number; to: number; box: { x: number; y: number; w: number; h: number }; pad?: number; r?: number }) {
  const frame = useCurrentFrame();
  if (frame < from || frame > to + 10) return null;
  const p = Math.min(progress(frame, from, 10), 1 - progress(frame, to, 10));
  return (
    <div
      style={{
        position: "absolute",
        left: box.x - pad,
        top: box.y - pad,
        width: box.w + pad * 2,
        height: box.h + pad * 2,
        borderRadius: r + pad / 2,
        background: `rgba(230,241,241,${0.6 * p})`,
        boxShadow: `0 0 0 2px ${colors.primary}`,
        opacity: p,
        mixBlendMode: "multiply",
        pointerEvents: "none",
      }}
    />
  );
}

/* ---------------- FocusZoom ---------------- */

export type Zoom = { from: number; to: number; box: Box; scale?: number | undefined };

/**
 * The camera push-in on the phone: the whole phone group scales 1.25–1.45×
 * around the target and drifts so the target sits nearer the middle. In
 * ≈14 frames, out ≈12 (a spring with damping 200). Returns the transform
 * for the phone group's wrapper. The target is in canvas px.
 */
export function useFocusZoom(
  zooms: Zoom[],
  origin: { x: number; y: number; scale: number },
  canvas: { width: number; height: number },
  /**
   * The phone body's edges (canvas px): the zoom never lifts the top above
   * `top - 24` and never pushes the right edge past the canvas. `lockX`
   * (4:5, captions beside the phone) keeps the phone from drifting sideways.
   */
  bounds: { top: number; right: number; lockX?: boolean } = { top: 0, right: 0 },
) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  for (const z of zooms) {
    if (frame < z.from - 2 || frame > z.to + 14) continue;
    const zoom = z.scale ?? 1.35;
    const inP = spring({ frame: frame - z.from, fps, config: { damping: 200, stiffness: 120 }, durationInFrames: 14 });
    const outP = frame > z.to ? spring({ frame: frame - z.to, fps, config: { damping: 200, stiffness: 140 }, durationInFrames: 12 }) : 0;
    const k = Math.max(0, Math.min(1, inP) - outP);
    if (k <= 0.001) continue;
    const b = toCanvas(z.box, origin);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const s = 1 + (zoom - 1) * k;
    // Move the target toward the canvas center, but only part of the way.
    let tx = bounds.lockX ? 0 : (canvas.width / 2 - cx) * 0.6 * k;
    let ty = (canvas.height * 0.55 - cy) * 0.6 * k;
    // An edge after scaling about (cx, cy) sits at c + (edge - c) * s + t.
    const minTy = bounds.top - 24 - (cy + (bounds.top - cy) * s);
    if (ty < minTy) ty = minTy;
    const maxTx = canvas.width - 24 - (cx + (bounds.right - cx) * s);
    if (bounds.right && tx > maxTx) tx = maxTx;
    return { transform: `translate(${tx}px, ${ty}px) scale(${s})`, transformOrigin: `${cx}px ${cy}px`, active: true as const };
  }
  return { transform: "none", transformOrigin: "50% 50%", active: false as const };
}

/* ---------------- StepChip + Caption ---------------- */

export type CaptionText = { title: string; subtitle?: string | undefined; note?: string | undefined; step: number };

/**
 * The step chip and the caption. On a change the old text slides up 12 px
 * and fades (8 frames), the new one comes from 12 px below (10 frames, a
 * 2-frame stagger between title and subtitle).
 */
export function Captions({
  items,
  total,
  stepLabel,
  width,
  compact = false,
}: {
  /** Captions with the frame they start at, in order. */
  items: { frame: number; text: CaptionText }[];
  total: number;
  /** «Шаг {n} из {total}». */
  stepLabel: (n: number, total: number) => string;
  width: number;
  compact?: boolean;
}) {
  const frame = useCurrentFrame();
  let idx = -1;
  for (let i = 0; i < items.length; i++) if (frame >= items[i]!.frame) idx = i;
  if (idx < 0) return null;
  const cur = items[idx]!;
  const prev = idx > 0 ? items[idx - 1] : null;
  const since = frame - cur.frame;
  const titleSize = compact ? 48 : 58;
  const subSize = compact ? 30 : 36;
  const block = (text: CaptionText, p: number, dir: 1 | -1) => (
    <div style={{ position: "absolute", left: 0, right: 0, top: 0 }}>
      <div style={{ opacity: p, transform: `translateY(${(1 - p) * 12 * dir}px)` }}>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            height: 44,
            padding: "0 16px",
            borderRadius: 999,
            background: colors.primary,
            color: colors.primaryForeground,
            fontFamily: font.family,
            fontWeight: 700,
            fontSize: 22,
            letterSpacing: "0.01em",
          }}
        >
          {stepLabel(text.step, total)}
        </span>
      </div>
      <div style={{ marginTop: 18, opacity: p, transform: `translateY(${(1 - p) * 12 * dir}px)` }}>
        <div style={{ fontFamily: font.family, fontWeight: 800, fontSize: titleSize, lineHeight: 1.12, letterSpacing: font.tracking, color: colors.foreground }}>
          {text.title}
        </div>
      </div>
      {text.subtitle ? (
        <div style={{ marginTop: 10, opacity: progress(since, 2, 10) * p, transform: `translateY(${(1 - p) * 12 * dir}px)` }}>
          <div style={{ fontFamily: font.family, fontWeight: 600, fontSize: subSize, lineHeight: 1.25, color: colors.mutedForeground }}>{text.subtitle}</div>
        </div>
      ) : null}
      {text.note ? (
        <div style={{ marginTop: 14, opacity: progress(since, 6, 10) * p }}>
          <span
            style={{
              display: "inline-block",
              padding: "10px 16px",
              borderRadius: radius.lg,
              background: glass.background,
              border: `1px solid ${glass.border}`,
              boxShadow: shadow.glass,
              fontFamily: font.family,
              fontWeight: 600,
              fontSize: 26,
              color: colors.foreground,
            }}
          >
            {text.note}
          </span>
        </div>
      ) : null}
    </div>
  );
  const inP = progress(frame, cur.frame, 10);
  const outP = prev && since < 8 ? 1 - progress(frame, cur.frame, 8) : 0;
  return (
    <div style={{ position: "relative", width, height: 260 }}>
      {prev && outP > 0 ? block(prev.text, outP, -1) : null}
      {block(cur.text, inP, 1)}
    </div>
  );
}

/* ---------------- ProgressBar ---------------- */

/** A thin 4 px line in the brand teal that grows with time. */
export function ProgressBar({ width, from, to, y }: { width: number; from: number; to: number; y: number }) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [from, to], [0, 1], clamp);
  return (
    <div style={{ position: "absolute", left: 0, top: y, width, height: 4, borderRadius: 2, background: colors.border }}>
      <div style={{ width: `${p * 100}%`, height: "100%", borderRadius: 2, background: colors.primary }} />
    </div>
  );
}

/* ---------------- Background ---------------- */

/** The canvas: #FAFAF7 with a very soft radial teal glow behind the phone. */
export function Background({ glowY = 0.55 }: { glowY?: number }) {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: `radial-gradient(60% 40% at 50% ${glowY * 100}%, ${colors.secondary} 0%, rgba(230,241,241,0) 70%), ${colors.background}`,
      }}
    />
  );
}
