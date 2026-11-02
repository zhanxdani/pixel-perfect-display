import React from "react";
import { colors, font } from "../brand/tokens.ts";

/*
 * A status bar drawn over the recording's top edge (the site reserves no
 * space for one in a browser recording): 9:41, signal, battery. Dark on the
 * light pages; `light` for a dark first screen.
 */
export function StatusBar({ scale, light = false, band = false }: { scale: number; light?: boolean; band?: boolean }) {
  const c = light ? "#FFFFFF" : colors.foreground;
  const h = 44 * scale;
  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        top: 0,
        height: h,
        background: band ? colors.background : "transparent",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: `0 ${24 * scale}px 0 ${28 * scale}px`,
        fontFamily: font.family,
        fontWeight: 700,
        fontSize: 15 * scale,
        color: c,
        pointerEvents: "none",
      }}
    >
      <span style={{ letterSpacing: "-0.01em" }}>9:41</span>
      <span style={{ display: "flex", alignItems: "center", gap: 6 * scale }}>
        <svg width={18 * scale} height={12 * scale} viewBox="0 0 18 12" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <rect key={i} x={i * 4.6} y={12 - (i + 1) * 3} width={3.2} height={(i + 1) * 3} rx={0.8} fill={c} />
          ))}
        </svg>
        <svg width={26 * scale} height={12 * scale} viewBox="0 0 26 12" aria-hidden>
          <rect x={0.5} y={0.5} width={22} height={11} rx={3} fill="none" stroke={c} strokeOpacity={0.4} />
          <rect x={2} y={2} width={17} height={8} rx={1.6} fill={c} />
          <rect x={23.5} y={3.5} width={2} height={5} rx={1} fill={c} fillOpacity={0.5} />
        </svg>
      </span>
    </div>
  );
}
