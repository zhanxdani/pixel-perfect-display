import React from "react";
import { AbsoluteFill, Easing, interpolate, useCurrentFrame } from "remotion";
import { Logo } from "../brand/Logo.tsx";
import { colors, EASE, font, radius, shadow } from "../brand/tokens.ts";
import { Background, progress } from "./motion.tsx";

/*
 * Full-frame cards: the intro (logo draw-on → the video's title), the outro
 * (result line, logo, tourricon.app), an aside card (a short note that is
 * not a recording) and the chapter card of the long cut.
 */
const ease = Easing.bezier(...EASE);

export const INTRO_FRAMES = 54;
export const OUTRO_FRAMES = 66;
export const ASIDE_FRAMES = 96;
export const CHAPTER_FRAMES = 36;

export function Intro({ title, compact = false }: { title: string; compact?: boolean }) {
  const frame = useCurrentFrame();
  const titleIn = progress(frame, 26, 14);
  const fadeOut = 1 - progress(frame, INTRO_FRAMES - 8, 8);
  return (
    <AbsoluteFill style={{ opacity: fadeOut }}>
      <Background glowY={0.5} />
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 36, padding: "0 64px" }}>
        <Logo size={compact ? 88 : 108} drawFrom={2} />
        <div
          style={{
            opacity: titleIn,
            transform: `translateY(${(1 - titleIn) * 12}px)`,
            fontFamily: font.family,
            fontWeight: 800,
            fontSize: compact ? 48 : 60,
            lineHeight: 1.12,
            letterSpacing: font.tracking,
            color: colors.foreground,
            textAlign: "center",
            maxWidth: 900,
          }}
        >
          {title}
        </div>
      </div>
    </AbsoluteFill>
  );
}

export function Outro({ line, site, compact = false }: { line: string; site: string; compact?: boolean }) {
  const frame = useCurrentFrame();
  const lineIn = progress(frame, 2, 12);
  const logoIn = progress(frame, 14, 12);
  const siteIn = progress(frame, 26, 12);
  const fadeIn = progress(frame, 0, 8);
  return (
    <AbsoluteFill style={{ opacity: fadeIn }}>
      <Background glowY={0.5} />
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 28, padding: "0 64px" }}>
        <div
          style={{
            opacity: lineIn,
            transform: `translateY(${(1 - lineIn) * 12}px)`,
            fontFamily: font.family,
            fontWeight: 800,
            fontSize: compact ? 50 : 62,
            lineHeight: 1.12,
            letterSpacing: font.tracking,
            color: colors.foreground,
            textAlign: "center",
            maxWidth: 900,
          }}
        >
          {line}
        </div>
        <div style={{ opacity: logoIn, transform: `translateY(${(1 - logoIn) * 8}px)`, marginTop: 24 }}>
          <Logo size={compact ? 72 : 88} />
        </div>
        <div
          style={{
            opacity: siteIn,
            transform: `translateY(${(1 - siteIn) * 8}px)`,
            fontFamily: font.family,
            fontWeight: 700,
            fontSize: compact ? 30 : 36,
            color: colors.primary,
            letterSpacing: "-0.01em",
          }}
        >
          {site}
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** A note that is not a recording: a glass card in the middle, 3–4 s. */
export function AsideCard({ title, text }: { title: string; text: string }) {
  const frame = useCurrentFrame();
  const p = progress(frame, 0, 12);
  const out = 1 - progress(frame, ASIDE_FRAMES - 10, 10);
  return (
    <AbsoluteFill style={{ opacity: Math.min(p, out) }}>
      <Background />
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 64px" }}>
        <div
          style={{
            transform: `translateY(${(1 - p) * 16}px)`,
            width: "100%",
            maxWidth: 900,
            padding: "44px 48px",
            borderRadius: radius["2xl"],
            background: colors.card,
            border: `1px solid ${colors.border}`,
            boxShadow: shadow.cardHover,
          }}
        >
          <div style={{ fontFamily: font.family, fontWeight: 800, fontSize: 52, lineHeight: 1.12, letterSpacing: font.tracking, color: colors.foreground }}>{title}</div>
          <div style={{ marginTop: 16, fontFamily: font.family, fontWeight: 600, fontSize: 34, lineHeight: 1.3, color: colors.mutedForeground }}>{text}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
}

/** «1 / 6 · Как зарегистрироваться» between the parts of the long cut. */
export function ChapterCard({ index, total, title }: { index: number; total: number; title: string }) {
  const frame = useCurrentFrame();
  const p = interpolate(frame, [0, 10], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: ease });
  const out = 1 - progress(frame, CHAPTER_FRAMES - 8, 8);
  return (
    <AbsoluteFill style={{ opacity: Math.min(p, out) }}>
      <Background />
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 20, padding: "0 64px" }}>
        <span style={{ fontFamily: font.family, fontWeight: 700, fontSize: 30, color: colors.primary, letterSpacing: "0.02em" }}>
          {index} / {total}
        </span>
        <div style={{ transform: `translateY(${(1 - p) * 12}px)`, fontFamily: font.family, fontWeight: 800, fontSize: 58, lineHeight: 1.12, letterSpacing: font.tracking, color: colors.foreground, textAlign: "center", maxWidth: 900 }}>
          {title}
        </div>
      </div>
    </AbsoluteFill>
  );
}
