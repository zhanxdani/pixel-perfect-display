/*
 * The region schematic of the catalog (docs/catalog.md, «Схема регионов»):
 * Kyrgyzstan's seven regions as rounded tiles roughly where they are — Talas
 * in the north-west, Chuy, Issyk-Kul in the north-east, Jalal-Abad, Naryn,
 * Batken and Osh in the south — and the two cities as pills inside their
 * regions. A drawing, not a map: places have no coordinates.
 */

export type RegionTile =
  "talas" | "chuy" | "issyk" | "jalal" | "naryn" | "osh" | "batken" | "bishkek" | "osh_city";

/** Tiles of the schematic, in % of its box (drawn at 350 × 204). */
export const TILE_BOXES: Record<Exclude<RegionTile, "bishkek" | "osh_city">, Box> = {
  talas: box(8, 8, 94, 72),
  chuy: box(108, 8, 112, 72),
  issyk: box(226, 8, 116, 72),
  jalal: box(30, 86, 124, 54),
  naryn: box(160, 86, 182, 54),
  batken: box(8, 146, 94, 50),
  osh: box(108, 146, 160, 50),
};

/**
 * The cities: pills inside their regions (left / top in %), clear of the
 * region's name and count — Bishkek under Chuy's, Osh to the right of its.
 */
export const CITY_PILLS: Record<"bishkek" | "osh_city", { left: string; top: string }> = {
  bishkek: { left: pct(116, 350), top: pct(52, 204) },
  osh_city: { left: pct(178, 350), top: pct(158, 204) },
};

/** Which tiles touch: for «nearby» hints when a region has few tours. */
export const NEIGHBOURS: Record<RegionTile, RegionTile[]> = {
  talas: ["chuy", "jalal"],
  chuy: ["bishkek", "issyk", "talas", "naryn", "jalal"],
  bishkek: ["chuy"],
  issyk: ["chuy", "naryn"],
  jalal: ["talas", "chuy", "naryn", "osh"],
  naryn: ["issyk", "chuy", "jalal", "osh"],
  osh: ["osh_city", "jalal", "batken", "naryn"],
  osh_city: ["osh"],
  batken: ["osh"],
};

type Box = { left: string; top: string; width: string; height: string };

function pct(v: number, of: number) {
  return `${((v / of) * 100).toFixed(2)}%`;
}

function box(x: number, y: number, w: number, h: number): Box {
  return { left: pct(x, 350), top: pct(y, 204), width: pct(w, 350), height: pct(h, 204) };
}

/**
 * The tile of a region from the reference data: by its slug, else by its
 * Russian name. Admins create regions by hand, so both are checked; a region
 * that matches nothing is listed under the schematic.
 */
export function regionTile(r: { slug?: string | null; name_ru: string }): RegionTile | null {
  const name = r.name_ru.trim().toLowerCase();
  const slug = (r.slug ?? "").toLowerCase();
  if (/^(г\.?\s*|город\s+)?ош$/.test(name) || slug === "osh-city") return "osh_city";
  if (name.includes("ошск") || slug === "osh" || slug === "osh-region") return "osh";
  if (name.includes("бишкек") || slug === "bishkek") return "bishkek";
  if (name.includes("чуй") || slug.startsWith("chu")) return "chuy";
  if (name.includes("иссык") || name.includes("ысык") || slug.startsWith("issyk")) return "issyk";
  if (name.includes("талас") || slug.startsWith("talas")) return "talas";
  if (name.includes("джалал") || name.includes("жалал") || slug.startsWith("jalal")) return "jalal";
  if (name.includes("нарын") || slug.startsWith("naryn")) return "naryn";
  if (name.includes("баткен") || slug.startsWith("batken")) return "batken";
  return null;
}

/** «Чуйская область» → «Чуйская», «Chuy Region» → «Chuy», «Чүй облусу» → «Чүй». */
export function shortRegionName(name: string): string {
  return name.replace(/\s+(область|облусу|region|oblast)$/i, "").trim() || name;
}
