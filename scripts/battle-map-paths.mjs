#!/usr/bin/env node
/*
 * The contours of src/lib/battleMap.ts from a projected, simplified GeoJSON
 * (docs/battle-map.md, «Как упрощали»): `node scripts/battle-map-paths.mjs
 * <mapshaper output.json>` prints the viewBox, one SVG path per region and its
 * label point, ready to paste into BATTLE_MAP. The source file itself is not
 * in the repository.
 *
 * Input: features with `shapeISO` (KG-B, KG-O, …), coordinates in km of the
 * projection (y grows to the north), `lx`/`ly` — mapshaper's inner point.
 * An optional second file holds the two cities as points with `code`
 * (bishkek, osh_city) in the same projection.
 */
import { readFileSync } from "node:fs";

const WIDTH = 1000;
const PAD = 12;

const ISO = {
  "KG-C": "chui",
  "KG-Y": "issyk_kul",
  "KG-N": "naryn",
  "KG-T": "talas",
  "KG-J": "jalal_abad",
  "KG-O": "osh",
  "KG-B": "batken",
};

const [file, citiesFile] = process.argv.slice(2);
if (!file) {
  console.error("usage: node scripts/battle-map-paths.mjs <regions.json> [cities.json]");
  process.exit(1);
}
const geo = JSON.parse(readFileSync(file, "utf8"));

const polygons = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates);

let minX = Infinity;
let minY = Infinity;
let maxX = -Infinity;
let maxY = -Infinity;
for (const f of geo.features)
  for (const poly of polygons(f.geometry))
    for (const ring of poly)
      for (const [x, y] of ring) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }

const scale = (WIDTH - 2 * PAD) / (maxX - minX);
const height = Math.round((maxY - minY) * scale + 2 * PAD);
const px = (x) => Math.round((x - minX) * scale + PAD);
const py = (y) => Math.round((maxY - y) * scale + PAD);

/** One ring: an absolute move, then relative lines; repeated points dropped. */
function ringPath(ring) {
  const pts = [];
  for (const [x, y] of ring) {
    const p = [px(x), py(y)];
    const last = pts[pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
  }
  if (pts.length > 1) {
    const [a, b] = [pts[0], pts[pts.length - 1]];
    if (a[0] === b[0] && a[1] === b[1]) pts.pop();
  }
  let d = `M${pts[0][0]} ${pts[0][1]}l`;
  let prev = pts[0];
  const parts = [];
  for (const p of pts.slice(1)) {
    parts.push(`${p[0] - prev[0]} ${p[1] - prev[1]}`);
    prev = p;
  }
  // "1 -2 3 4": a minus sign separates numbers on its own.
  d += parts.join(" ").replace(/ -/g, "-");
  return `${d}z`;
}

const out = { viewBox: `0 0 ${WIDTH} ${height}`, regions: {} };
for (const f of geo.features) {
  const code = ISO[f.properties.shapeISO];
  if (!code) throw new Error(`unknown region ${f.properties.shapeISO}`);
  const d = polygons(f.geometry)
    .flatMap((poly) => poly.map(ringPath))
    .join("");
  out.regions[code] = { d, label: [px(f.properties.lx), py(f.properties.ly)] };
}

if (citiesFile)
  for (const f of JSON.parse(readFileSync(citiesFile, "utf8")).features) {
    const [x, y] = f.geometry.coordinates;
    out.regions[f.properties.code] = { center: [px(x), py(y)] };
  }
console.log(JSON.stringify(out, null, 1));
