import { loadFont } from "@remotion/fonts";
import { continueRender, delayRender, staticFile } from "remotion";

/*
 * Manrope from the site's own files (src/assets/fonts, copied to
 * public/fonts by scripts/copy-fonts.mjs), split by unicode range like the
 * site's @font-face; Onest only for «ң» in Kyrgyz. Variable font files: one
 * face covers weights 500–800.
 */
const RANGES: Record<string, string> = {
  "manrope-cyrillic-ext.woff2": "U+0460-052F, U+1C80-1C8A, U+20B4, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F",
  "manrope-cyrillic.woff2": "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116",
  "manrope-latin-ext.woff2":
    "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF",
  "manrope-latin.woff2":
    "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
};

let loading: Promise<void> | null = null;

export function loadBrandFonts(): Promise<void> {
  loading ??= Promise.all([
    ...Object.entries(RANGES).map(([file, unicodeRange]) =>
      loadFont({
        family: "Manrope",
        url: staticFile(`fonts/${file}`),
        weight: "200 800",
        unicodeRange,
        display: "block",
      }),
    ),
    loadFont({ family: "Onest", url: staticFile("fonts/onest-ng.woff2"), weight: "100 900", unicodeRange: "U+04A2-04A3", display: "block" }),
  ]).then(() => undefined);
  return loading;
}

/** Holds the render until the fonts are in (call once per composition root). */
export function useBrandFonts() {
  const handle = delayRender("Manrope");
  void loadBrandFonts().then(() => continueRender(handle));
}
