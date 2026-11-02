/*
 * Design tokens copied from src/styles.css (hex equivalents of the oklch
 * values). The videos use the same palette as the site: one teal accent,
 * warm off-white, lots of air.
 */
export const colors = {
  background: "#FAFAF7",
  foreground: "#16191C",
  card: "#FFFFFF",
  primary: "#0F6E74",
  primaryForeground: "#FFFFFF",
  secondary: "#E6F1F1",
  muted: "#F4F3EF",
  mutedForeground: "#61666B",
  border: "#E8E6E1",
  rating: "#E0A526",
  success: "#256B42",
  warning: "#8A5D06",
  destructive: "#B42318",
  info: "#2A64A0",
} as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 20, "2xl": 24 } as const;

export const shadow = {
  card: "0 1px 2px rgba(22,25,28,.04), 0 1px 3px rgba(22,25,28,.04)",
  cardHover: "0 4px 12px rgba(22,25,28,.08), 0 2px 4px rgba(22,25,28,.05)",
  /** The phone body: long, very soft. */
  phone: "0 40px 120px rgba(22,25,28,.18), 0 12px 32px rgba(22,25,28,.10)",
  glass: "inset 0 1px 0 rgba(255,255,255,.7), 0 8px 32px rgba(22,25,28,.12)",
} as const;

export const glass = {
  background: "rgba(250,250,247,.82)",
  border: "rgba(255,255,255,.6)",
} as const;

export const font = {
  family: '"Manrope", "Onest", ui-sans-serif, system-ui, sans-serif',
  tracking: "-0.02em",
} as const;

/** The house easing: Easing.bezier(0.22, 1, 0.36, 1). */
export const EASE = [0.22, 1, 0.36, 1] as const;

/** Canvas sizes per format. */
export const FORMATS = {
  "9:16": { width: 1080, height: 1920 },
  "4:5": { width: 1080, height: 1350 },
} as const;
export type Format = keyof typeof FORMATS;

/** Safe areas (social UI overlays). */
export const SAFE = { top: 120, bottom: 140, side: 64 } as const;
