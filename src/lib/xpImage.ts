import { encode } from "uqr";
import { RAM_MARK_PATHS, RAM_MARK_VIEWBOX } from "@/components/ramMarkPaths";
import { dictionary, formatNumberIn, type SiteLang } from "@/i18n";
import { resolveLeagueColors, type AchievementRarity, type LeagueCode } from "@/lib/leagues";

/**
 * Pictures «поделиться» of experience and the battle (docs/xp-share.md),
 * drawn in the browser like src/lib/quizImage.ts: an achievement, a new
 * league, my region in the battle, the results of a season. Three formats:
 * a story (1080×1920), a post (1080×1080) and a link preview (1200×630). On
 * every one: the logo, tourricon.com/battle and the QR of the person's
 * invitation (ref) — drawn here, like the QR of «Друзья», never by a service.
 *
 * Text is fitted with measureText: it gets smaller, wraps and, as a last
 * resort, ends with «…», but never leaves the safe area. layoutXpImage gives
 * the layout itself — what is drawn where — and is what the tests check.
 */

export type XpImageFormat = "story" | "post" | "og";

export const XP_IMAGE_SIZES: Record<XpImageFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  post: { width: 1080, height: 1080 },
  og: { width: 1200, height: 630 },
};

export type XpRarity = AchievementRarity;
type Rarity = AchievementRarity;

export type XpImageMap = { viewBox: string; regions: { code: string; d: string }[] };

export type AchievementImageOptions = {
  format: XpImageFormat;
  lang: SiteLang;
  code: string;
  name: string;
  shareText: string;
  rarity: Rarity;
  nick: string;
  league: LeagueCode;
  inviteUrl: string;
};

export type LeagueImageOptions = {
  format: XpImageFormat;
  lang: SiteLang;
  league: LeagueCode;
  leagueName: string;
  total: number;
  nextThreshold: number | null;
  nick: string;
  inviteUrl: string;
};

export type BattleImageOptions = {
  format: XpImageFormat;
  lang: SiteLang;
  regionCode: string;
  regionName: string;
  place: number;
  seasonName: string;
  nick: string;
  inviteUrl: string;
  map?: XpImageMap | undefined;
};

export type SeasonResultImageOptions = {
  format: XpImageFormat;
  lang: SiteLang;
  seasonName: string;
  places: { regionName: string; points: number }[];
  map?: XpImageMap | undefined;
};

/* ---------------- Colours ---------------- */

// The league's colour on a picture is its token of the dark theme
// (--league-<code>-edge, src/styles.css, src/lib/leagues.ts): the pictures are
// dark, and that edge is made to stand out on a dark page. `base` below is
// only the fallback for a browser whose canvas does not take the token's
// oklch(); `deep` is the picture's own background, not a token.
const LEAGUE_COLORS: Record<LeagueCode, { base: string; deep: string }> = {
  bronze: { base: "#D08A55", deep: "#4A2A16" },
  silver: { base: "#C3CBD5", deep: "#2F3743" },
  gold: { base: "#E8B13A", deep: "#5A3E07" },
  platinum: { base: "#D7E3EA", deep: "#24404F" },
  diamond: { base: "#54CDEB", deep: "#083F57" },
  legend: { base: "#E8B13A", deep: "#2A0F4A" },
};

// The fallback of --rarity-<rarity> (dark theme), as above.
const RARITY_COLORS: Record<Rarity, string> = {
  common: "#B9C7C5",
  rare: "#5CC2E6",
  epic: "#B987F0",
  legendary: "#E8B13A",
};

/** The dark theme's tokens, read once per picture from a hidden `.dark` element. */
function darkTokens(): { league: (c: LeagueCode) => string; rarity: (r: Rarity) => string } {
  const fallback = {
    league: (c: LeagueCode) => (LEAGUE_COLORS[c] ?? LEAGUE_COLORS.bronze).base,
    rarity: (r: Rarity) => RARITY_COLORS[r] ?? RARITY_COLORS.common,
  };
  if (typeof document === "undefined" || !document.body) return fallback;
  const el = document.createElement("div");
  el.className = "dark";
  el.hidden = true;
  document.body.appendChild(el);
  const ctx = document.createElement("canvas").getContext("2d");
  // A colour the canvas takes, or the fallback: fillStyle ignores what it cannot parse.
  const usable = (value: string, or: string) => {
    if (!value || !ctx) return or;
    ctx.fillStyle = "#010203";
    ctx.fillStyle = value;
    return ctx.fillStyle === "#010203" ? or : value;
  };
  const cs = getComputedStyle(el);
  const leagues = new Map<string, string>();
  const rarities = new Map<string, string>();
  const read = {
    league: (c: LeagueCode) => {
      if (!leagues.has(c))
        leagues.set(c, usable(resolveLeagueColors(c, el).edge, fallback.league(c)));
      return leagues.get(c)!;
    },
    rarity: (r: Rarity) => {
      if (!rarities.has(r))
        rarities.set(r, usable(cs.getPropertyValue(`--rarity-${r}`).trim(), fallback.rarity(r)));
      return rarities.get(r)!;
    },
  };
  // Read now, while the element is on the page.
  for (const c of Object.keys(LEAGUE_COLORS) as LeagueCode[]) read.league(c);
  for (const r of Object.keys(RARITY_COLORS) as Rarity[]) read.rarity(r);
  el.remove();
  return read;
}

// The site's teal (src/lib/quizImage.ts) for the battle and the season.
const TEAL: [string, string] = ["#0F6E74", "#083E42"];
const WHITE = "#FFFFFF";
const SOFT = "#E3F1EF";
const GOLD = "#E8B13A";

const FONT = 'Manrope, "Manrope Fallback", ui-sans-serif, system-ui, sans-serif';
const font = (weight: number, size: number) => `${weight} ${Math.round(size)}px ${FONT}`;

const BATTLE_URL = "https://tourricon.com/battle";
const BATTLE_LABEL = "tourricon.com/battle";

/* ---------------- Layout ---------------- */

export type XpBox = { x: number; y: number; w: number; h: number };

type TextItem = {
  type: "text";
  role: string;
  lines: string[];
  font: string;
  size: number;
  lineHeight: number;
  align: "left" | "center";
  color: string;
  box: XpBox;
};
type QrItem = { type: "qr"; role: "qr"; value: string; box: XpBox };
type LogoItem = { type: "logo"; role: "logo"; size: number; box: XpBox };
type MedalItem = { type: "medal"; role: "badge"; color: string; deep: string; box: XpBox };
type EmblemItem = { type: "emblem"; role: "badge"; color: string; deep: string; box: XpBox };
type PlaceItem = { type: "place"; role: "badge"; place: number; box: XpBox };
type BarItem = { type: "bar"; role: "progress"; ratio: number; color: string; box: XpBox };
type MapItem = {
  type: "map";
  role: "map";
  map: XpImageMap;
  highlight: string | null;
  scale: number;
  offset: [number, number];
  origin: [number, number];
  box: XpBox;
};

export type XpLayoutItem =
  TextItem | QrItem | LogoItem | MedalItem | EmblemItem | PlaceItem | BarItem | MapItem;

export type XpImageLayout = {
  width: number;
  height: number;
  /** Nothing is drawn outside it but the background. */
  safe: XpBox;
  background: [string, string];
  items: XpLayoutItem[];
};

/** Every format: the safe area, the logo, the QR, the picture in the middle, the scale of text. */
const FRAMES: Record<
  XpImageFormat,
  { safe: XpBox; logo: number; qr: number; visual: number; scale: number; gap: number }
> = {
  // Stories: the top and bottom 250 px are under the app's own header and reply bar.
  story: {
    safe: { x: 90, y: 250, w: 900, h: 1420 },
    logo: 60,
    qr: 230,
    visual: 460,
    scale: 1,
    gap: 44,
  },
  post: {
    safe: { x: 64, y: 60, w: 952, h: 960 },
    logo: 46,
    qr: 172,
    visual: 250,
    scale: 0.74,
    gap: 26,
  },
  og: {
    safe: { x: 56, y: 48, w: 1088, h: 534 },
    logo: 42,
    qr: 150,
    visual: 0,
    scale: 0.6,
    gap: 18,
  },
};

/** A block of text in the stack: sizes are for a story, scaled for other formats. */
type Block =
  | {
      kind: "text";
      role: string;
      text: string;
      weight: number;
      size: number;
      /** The smallest size, in pixels of the picture, whatever the format. */
      min: number;
      maxLines: number;
      color: string;
      gap?: number;
    }
  | { kind: "bar"; ratio: number; color: string; height: number; gap?: number };

type Visual =
  | { type: "medal"; color: string; deep: string }
  | { type: "emblem"; color: string; deep: string }
  | { type: "place"; place: number }
  | { type: "map"; map: XpImageMap; highlight: string | null };

type Scene = {
  background: [string, string];
  visual: Visual;
  blocks: Block[];
  qr: string;
  cta: string;
};

/** Words, and a word wider than the line broken by letters. */
/** Letters as the eye sees them: «❄️» or a flag is one, never cut in two. */
function graphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl)
    return Array.from(new Intl.Segmenter().segment(text), (g) => g.segment);
  return Array.from(text);
}

function wrapHard(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  // Ordinary spaces only: the non-breaking ones inside «12 840» keep a number whole.
  const words = text
    .trim()
    .split(/[ \t\r\n]+/)
    .filter(Boolean);
  const lines: string[] = [];
  let line = "";
  const push = (w: string) => {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= maxWidth) {
      line = next;
      return;
    }
    if (line) lines.push(line);
    line = "";
    if (ctx.measureText(w).width <= maxWidth) {
      line = w;
      return;
    }
    // The word alone is too wide: as many letters as fit, line after line.
    let part = "";
    for (const ch of graphemes(w)) {
      if (ctx.measureText(part + ch).width > maxWidth && part) {
        lines.push(part);
        part = ch;
      } else part += ch;
    }
    line = part;
  };
  for (const w of words) push(w);
  if (line) lines.push(line);
  return lines;
}

/** The largest size from size down to min at which the text fits maxLines; at min, cut with «…». */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  weight: number,
  size: number,
  min: number,
  maxLines: number,
): { size: number; lines: string[] } {
  // From the size down by 2, and min itself last: a fractional start never skips it.
  const sizes: number[] = [];
  for (let s = Math.max(size, min); s > min; s -= 2) sizes.push(s);
  sizes.push(min);
  let lines: string[] = [];
  for (const s of sizes) {
    ctx.font = font(weight, s);
    lines = wrapHard(ctx, text, maxWidth);
    if (lines.length <= maxLines) return { size: s, lines };
  }
  // Too long even at min: the first maxLines lines, the last one ending with «…».
  lines = lines.slice(0, maxLines);
  const last = graphemes(lines[maxLines - 1] ?? "");
  while (last.length && ctx.measureText(`${last.join("")}…`).width > maxWidth) last.pop();
  lines[maxLines - 1] = `${last.join("").trimEnd()}…`;
  return { size: min, lines };
}

/** Text laid out top-down in a column; null when it does not fit the height. */
function stack(
  ctx: CanvasRenderingContext2D,
  blocks: Block[],
  col: XpBox,
  align: "left" | "center",
  scale: number,
  shrink: number,
  oneLine: boolean,
): { items: XpLayoutItem[]; height: number } | null {
  const items: XpLayoutItem[] = [];
  let y = 0;
  for (const [i, b] of blocks.entries()) {
    if (i > 0) y += (b.gap ?? 20) * scale * shrink;
    if (b.kind === "bar") {
      const h = Math.max(8, b.height * scale * shrink);
      const w = Math.min(col.w, 760 * scale);
      const x = align === "center" ? col.x + (col.w - w) / 2 : col.x;
      items.push({
        type: "bar",
        role: "progress",
        ratio: b.ratio,
        color: b.color,
        box: { x, y, w, h },
      });
      y += h;
      continue;
    }
    const fitted = fitText(
      ctx,
      b.text,
      col.w,
      b.weight,
      b.size * scale * shrink,
      b.min,
      oneLine ? 1 : b.maxLines,
    );
    ctx.font = font(b.weight, fitted.size);
    const w = Math.max(...fitted.lines.map((l) => ctx.measureText(l).width));
    const lineHeight = Math.round(fitted.size * 1.22);
    const h = lineHeight * fitted.lines.length;
    const x = align === "center" ? col.x + (col.w - w) / 2 : col.x;
    items.push({
      type: "text",
      role: b.role,
      lines: fitted.lines,
      font: font(b.weight, fitted.size),
      size: fitted.size,
      lineHeight,
      align,
      color: b.color,
      box: { x, y, w, h },
    });
    y += h;
  }
  if (y > col.h) return null;
  return { items, height: y };
}

/** The stack at the largest size that fits; whatever it takes, it ends inside the column. */
function fitStack(
  ctx: CanvasRenderingContext2D,
  blocks: Block[],
  col: XpBox,
  align: "left" | "center",
  scale: number,
): XpLayoutItem[] {
  let result: { items: XpLayoutItem[]; height: number } | null = null;
  for (let shrink = 1; shrink > 0.45 && !result; shrink -= 0.06)
    result = stack(ctx, blocks, col, align, scale, shrink, false);
  if (!result) result = stack(ctx, blocks, col, align, scale, 0.45, true);
  // Still too tall (a tiny column): the blocks from the end go, the first ones stay.
  let kept = blocks;
  while (!result && kept.length > 1) {
    kept = kept.slice(0, -1);
    result = stack(ctx, kept, col, align, scale, 0.45, true);
  }
  if (!result) return [];
  // Centred in the column's height.
  const dy = col.y + (col.h - result.height) / 2;
  for (const it of result.items) it.box.y += dy;
  return result.items;
}

/** The logo's width at a size: «Tou», the ram of «rr», «icon» (src/components/Logo.tsx). */
function logoParts(ctx: CanvasRenderingContext2D, size: number) {
  ctx.font = font(800, size);
  const a = ctx.measureText("Tou").width;
  const ram = size * 1.25;
  const gap = size * 0.02;
  const b = ctx.measureText("icon").width;
  return { a, ram, gap, b, width: a + gap + ram + gap + b };
}

function mapPlacement(map: XpImageMap, area: XpBox) {
  const [vx, vy, vw, vh] = map.viewBox.split(/[\s,]+/).map(Number) as [
    number,
    number,
    number,
    number,
  ];
  const scale = Math.min(area.w / (vw || 1), area.h / (vh || 1));
  const w = (vw || 1) * scale;
  const h = (vh || 1) * scale;
  const x = area.x + (area.w - w) / 2;
  const y = area.y + (area.h - h) / 2;
  return {
    scale,
    origin: [vx || 0, vy || 0] as [number, number],
    offset: [x, y] as [number, number],
    box: { x, y, w, h },
  };
}

function visualItem(v: Visual, area: XpBox): XpLayoutItem {
  if (v.type === "map") {
    const p = mapPlacement(v.map, area);
    return { type: "map", role: "map", map: v.map, highlight: v.highlight, ...p };
  }
  // The others are round or square: the largest square in the middle.
  const s = Math.min(area.w, area.h);
  const box = { x: area.x + (area.w - s) / 2, y: area.y + (area.h - s) / 2, w: s, h: s };
  if (v.type === "medal")
    return { type: "medal", role: "badge", color: v.color, deep: v.deep, box };
  if (v.type === "emblem")
    return { type: "emblem", role: "badge", color: v.color, deep: v.deep, box };
  return { type: "place", role: "badge", place: v.place, box };
}

function layoutScene(
  ctx: CanvasRenderingContext2D,
  format: XpImageFormat,
  scene: Scene,
): XpImageLayout {
  const { width, height } = XP_IMAGE_SIZES[format];
  const f = FRAMES[format];
  const s = f.safe;
  const items: XpLayoutItem[] = [];
  const footerBlocks = (cta: string): Block[] => [
    {
      kind: "text",
      role: "url",
      text: BATTLE_LABEL,
      weight: 800,
      size: 46,
      min: 18,
      maxLines: 1,
      color: WHITE,
    },
    {
      kind: "text",
      role: "cta",
      text: cta,
      weight: 500,
      size: 34,
      min: 16,
      maxLines: 2,
      color: SOFT,
      gap: 10,
    },
  ];

  if (format === "og") {
    // Two columns: the text on the left, the picture and the QR on the right.
    const rightW = 360;
    const leftW = s.w - rightW - 48;
    const logo = logoParts(ctx, f.logo);
    items.push({
      type: "logo",
      role: "logo",
      size: f.logo,
      box: { x: s.x, y: s.y, w: logo.width, h: f.logo },
    });
    const footerH = 96;
    const footer = fitStack(
      ctx,
      footerBlocks(scene.cta),
      { x: s.x, y: s.y + s.h - footerH, w: leftW, h: footerH },
      "left",
      0.62,
    );
    items.push(...footer);
    const top = s.y + f.logo + f.gap;
    const footerTop = Math.min(...footer.map((i) => i.box.y), s.y + s.h - footerH);
    items.push(
      ...fitStack(
        ctx,
        scene.blocks,
        { x: s.x, y: top, w: leftW, h: footerTop - f.gap - top },
        "left",
        f.scale,
      ),
    );
    const rx = s.x + s.w - rightW;
    items.push({
      type: "qr",
      role: "qr",
      value: scene.qr,
      box: { x: s.x + s.w - f.qr, y: s.y + s.h - f.qr, w: f.qr, h: f.qr },
    });
    items.push(visualItem(scene.visual, { x: rx, y: s.y, w: rightW, h: s.h - f.qr - f.gap }));
    return { width, height, safe: s, background: scene.background, items };
  }

  // A story and a post: one column, centred.
  const logo = logoParts(ctx, f.logo);
  items.push({
    type: "logo",
    role: "logo",
    size: f.logo,
    box: { x: s.x + (s.w - logo.width) / 2, y: s.y, w: logo.width, h: f.logo },
  });
  const qrBox = { x: s.x, y: s.y + s.h - f.qr, w: f.qr, h: f.qr };
  items.push({ type: "qr", role: "qr", value: scene.qr, box: qrBox });
  const fx = qrBox.x + f.qr + 36 * f.scale;
  items.push(
    ...fitStack(
      ctx,
      footerBlocks(scene.cta),
      { x: fx, y: qrBox.y, w: s.x + s.w - fx, h: f.qr },
      "left",
      f.scale,
    ),
  );

  const top = s.y + f.logo + f.gap;
  const bottom = qrBox.y - f.gap;
  const textTop = top + f.visual + f.gap;
  const text = fitStack(
    ctx,
    scene.blocks,
    { x: s.x, y: textTop, w: s.w, h: bottom - textTop },
    "center",
    f.scale,
  );
  // The picture and the text stand together in the middle, not apart.
  const textBottom = Math.max(textTop, ...text.map((i) => i.box.y + i.box.h));
  const textStart = Math.min(textTop + (bottom - textTop) / 2, ...text.map((i) => i.box.y));
  const shiftText = textTop - textStart;
  const used = f.visual + f.gap + (textBottom - textStart);
  const dy = Math.max(0, (bottom - top - used) / 2);
  for (const it of text) it.box.y += shiftText + dy;
  items.push(visualItem(scene.visual, { x: s.x, y: top + dy, w: s.w, h: f.visual }));
  items.push(...text);
  return { width, height, safe: s, background: scene.background, items };
}

/* ---------------- The four pictures ---------------- */

type Kind = "achievement" | "league" | "battle" | "season";
type OptionsOf<K extends Kind> = K extends "achievement"
  ? AchievementImageOptions
  : K extends "league"
    ? LeagueImageOptions
    : K extends "battle"
      ? BattleImageOptions
      : SeasonResultImageOptions;

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));

function nickBlock(nick: string): Block {
  // One line whatever its length: the font gets smaller first.
  return {
    kind: "text",
    role: "nick",
    text: `@${nick}`,
    weight: 700,
    size: 48,
    min: 16,
    maxLines: 1,
    color: WHITE,
    gap: 34,
  };
}

function scene<K extends Kind>(kind: K, o: OptionsOf<K>): Scene {
  const t = dictionary(o.lang).xpShare.image;
  const num = (n: number) => formatNumberIn(o.lang, n);
  switch (kind) {
    case "achievement": {
      const a = o as AchievementImageOptions;
      const tokens = darkTokens();
      const league = {
        base: tokens.league(a.league),
        deep: (LEAGUE_COLORS[a.league] ?? LEAGUE_COLORS.bronze).deep,
      };
      const rarity = tokens.rarity(a.rarity);
      return {
        background: [league.deep, "#0B1416"],
        visual: { type: "medal", color: rarity, deep: league.deep },
        qr: a.inviteUrl,
        cta: t.cta,
        blocks: [
          {
            kind: "text",
            role: "kicker",
            text: [t.newAchievement, t.rarity[a.rarity]].filter(Boolean).join(" · "),
            weight: 700,
            size: 34,
            min: 16,
            maxLines: 2,
            color: rarity,
          },
          {
            kind: "text",
            role: "name",
            text: a.name,
            weight: 800,
            size: 88,
            min: 26,
            maxLines: 2,
            color: WHITE,
            gap: 16,
          },
          {
            kind: "text",
            role: "text",
            text: a.shareText,
            weight: 500,
            size: 44,
            min: 18,
            maxLines: 4,
            color: SOFT,
            gap: 22,
          },
          nickBlock(a.nick),
          {
            kind: "text",
            role: "league",
            text: `● ${t.leagues[a.league] ?? a.league}`,
            weight: 700,
            size: 36,
            min: 16,
            maxLines: 1,
            color: league.base,
            gap: 8,
          },
        ],
      };
    }
    case "league": {
      const l = o as LeagueImageOptions;
      const c = {
        base: darkTokens().league(l.league),
        deep: (LEAGUE_COLORS[l.league] ?? LEAGUE_COLORS.bronze).deep,
      };
      const next = l.nextThreshold;
      return {
        background: [c.deep, "#0B1416"],
        visual: { type: "emblem", color: c.base, deep: c.deep },
        qr: l.inviteUrl,
        cta: t.cta,
        blocks: [
          {
            kind: "text",
            role: "kicker",
            text: t.newLeague,
            weight: 700,
            size: 34,
            min: 16,
            maxLines: 1,
            color: c.base,
          },
          {
            kind: "text",
            role: "name",
            text: fill(t.iAmNow, { league: l.leagueName }),
            weight: 800,
            size: 88,
            min: 26,
            maxLines: 3,
            color: WHITE,
            gap: 16,
          },
          {
            kind: "bar",
            ratio: next ? Math.max(0, Math.min(1, l.total / next)) : 1,
            color: c.base,
            height: 26,
            gap: 34,
          },
          {
            kind: "text",
            role: "progress-text",
            text: next
              ? fill(t.progress, { total: num(l.total), next: num(next) })
              : fill(t.top, { total: num(l.total) }),
            weight: 600,
            size: 40,
            min: 16,
            maxLines: 2,
            color: SOFT,
            gap: 16,
          },
          nickBlock(l.nick),
        ],
      };
    }
    case "battle": {
      const b = o as BattleImageOptions;
      return {
        background: TEAL,
        visual: b.map
          ? { type: "map", map: b.map, highlight: b.regionCode }
          : { type: "place", place: b.place },
        qr: b.inviteUrl,
        cta: t.cta,
        blocks: [
          {
            kind: "text",
            role: "kicker",
            text: t.iAmFor,
            weight: 700,
            size: 40,
            min: 16,
            maxLines: 1,
            color: GOLD,
          },
          {
            kind: "text",
            role: "name",
            text: b.regionName,
            weight: 800,
            size: 88,
            min: 26,
            maxLines: 3,
            color: WHITE,
            gap: 10,
          },
          {
            kind: "text",
            role: "text",
            text: fill(t.place, { place: b.place, season: b.seasonName }),
            weight: 600,
            size: 42,
            min: 18,
            maxLines: 3,
            color: SOFT,
            gap: 22,
          },
          nickBlock(b.nick),
        ],
      };
    }
    case "season": {
      const r = o as SeasonResultImageOptions;
      const [first, ...rest] = r.places;
      const rows = rest.slice(0, r.format === "story" ? 6 : 2);
      return {
        background: TEAL,
        // Without region codes in the places nothing is highlighted: the whole map is the season's.
        visual: r.map
          ? { type: "map", map: r.map, highlight: null }
          : { type: "medal", color: GOLD, deep: TEAL[1] },
        qr: BATTLE_URL,
        cta: t.cta,
        blocks: [
          {
            kind: "text",
            role: "kicker",
            text: t.battle,
            weight: 700,
            size: 36,
            min: 16,
            maxLines: 1,
            color: GOLD,
          },
          {
            kind: "text",
            role: "name",
            text: fill(t.seasonResults, { season: r.seasonName }),
            weight: 800,
            size: 76,
            min: 24,
            maxLines: 3,
            color: WHITE,
            gap: 12,
          },
          ...(first
            ? [
                {
                  kind: "text" as const,
                  role: "winner",
                  text: fill(t.winner, { region: first.regionName, points: num(first.points) }),
                  weight: 800,
                  size: 52,
                  min: 18,
                  maxLines: 3,
                  color: GOLD,
                  gap: 30,
                },
              ]
            : []),
          ...rows.map((p, i) => ({
            kind: "text" as const,
            role: `place-${i + 2}`,
            text: fill(t.row, { n: i + 2, region: p.regionName, points: num(p.points) }),
            weight: 600,
            size: 40,
            min: 16,
            maxLines: 2,
            color: SOFT,
            gap: 12,
          })),
        ],
      };
    }
  }
  throw new Error(`unknown picture: ${String(kind)}`);
}

/** All the text of a picture: the fonts it needs are loaded before measuring. */
function textOf(sc: Scene): string {
  return [
    BATTLE_LABEL,
    sc.cta,
    "Touricon",
    ...sc.blocks.map((b) => (b.kind === "text" ? b.text : "")),
  ].join(" ");
}

async function loadFonts(text: string) {
  if (typeof document === "undefined" || !document.fonts) return;
  const sample = text || "Tourricon";
  const wanted = [500, 600, 700, 800].map((w) =>
    document.fonts.load(`${w} 40px Manrope`, sample).catch(() => []),
  );
  // A font that does not come within 3 s is not waited for: the fallback is measured and drawn alike.
  await Promise.race([Promise.all(wanted), new Promise((r) => setTimeout(r, 3000))]);
}

function measureContext(): CanvasRenderingContext2D {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 4;
  return c.getContext("2d")!;
}

/** The layout of a picture: what is drawn where. Used by the draw functions and the tests. */
export async function layoutXpImage<K extends Kind>(
  kind: K,
  o: OptionsOf<K>,
): Promise<XpImageLayout> {
  const sc = scene(kind, o);
  await loadFonts(textOf(sc));
  return layoutScene(measureContext(), o.format, sc);
}

/* ---------------- Drawing ---------------- */

function roundRect(ctx: CanvasRenderingContext2D, b: XpBox, r: number) {
  ctx.beginPath();
  ctx.moveTo(b.x + r, b.y);
  ctx.arcTo(b.x + b.w, b.y, b.x + b.w, b.y + b.h, r);
  ctx.arcTo(b.x + b.w, b.y + b.h, b.x, b.y + b.h, r);
  ctx.arcTo(b.x, b.y + b.h, b.x, b.y, r);
  ctx.arcTo(b.x, b.y, b.x + b.w, b.y, r);
  ctx.closePath();
}

/** Mountains: the glyph inside the medal and the emblem, in a unit square. */
function mountains(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  color: string,
) {
  ctx.save();
  ctx.translate(cx - s / 2, cy - s / 2);
  ctx.scale(s, s);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 0.86);
  ctx.lineTo(0.36, 0.26);
  ctx.lineTo(0.52, 0.52);
  ctx.lineTo(0.66, 0.36);
  ctx.lineTo(1, 0.86);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.beginPath();
  ctx.moveTo(0.36, 0.26);
  ctx.lineTo(0.45, 0.41);
  ctx.lineTo(0.39, 0.38);
  ctx.lineTo(0.33, 0.43);
  ctx.lineTo(0.28, 0.39);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawItem(ctx: CanvasRenderingContext2D, it: XpLayoutItem) {
  const b = it.box;
  switch (it.type) {
    case "text": {
      ctx.font = it.font;
      ctx.fillStyle = it.color;
      ctx.textAlign = it.align;
      ctx.textBaseline = "middle";
      const x = it.align === "center" ? b.x + b.w / 2 : b.x;
      it.lines.forEach((line, i) =>
        ctx.fillText(line, x, b.y + i * it.lineHeight + it.lineHeight / 2),
      );
      return;
    }
    case "logo": {
      const p = logoParts(ctx, it.size);
      ctx.font = font(800, it.size);
      ctx.fillStyle = WHITE;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      const base = b.y + it.size * 0.86;
      ctx.fillText("Tou", b.x, base);
      // The ram of «rr»: its viewBox bottom (y = 67) is the baseline.
      const [vx, vy, vw, vh] = RAM_MARK_VIEWBOX.split(" ").map(Number) as [
        number,
        number,
        number,
        number,
      ];
      const h = it.size * 0.74;
      const k = Math.min(p.ram / vw, h / vh);
      ctx.save();
      ctx.translate(b.x + p.a + p.gap, base - vh * k);
      ctx.scale(k, k);
      ctx.translate(-vx, -vy);
      for (const d of RAM_MARK_PATHS) ctx.fill(new Path2D(d));
      ctx.restore();
      ctx.fillText("icon", b.x + p.a + p.gap + p.ram + p.gap, base);
      return;
    }
    case "qr": {
      // Whole pixels per cell, centred, with the standard quiet zone of 4 cells: no blur to misread.
      const qr = encode(it.value, { ecc: "M", border: 4 });
      ctx.fillStyle = WHITE;
      roundRect(ctx, b, b.w * 0.04);
      ctx.fill();
      const cell = Math.max(1, Math.floor(b.w / qr.size));
      const x0 = Math.round(b.x + (b.w - cell * qr.size) / 2);
      const y0 = Math.round(b.y + (b.h - cell * qr.size) / 2);
      ctx.fillStyle = "#000000";
      qr.data.forEach((row, y) =>
        row.forEach((dark, x) => {
          if (dark) ctx.fillRect(x0 + x * cell, y0 + y * cell, cell, cell);
        }),
      );
      return;
    }
    case "medal": {
      const cx = b.x + b.w / 2;
      // The disc and the ribbons below it end inside the box (0.02 + 2.72 × 0.34 < 1).
      const r = b.w * 0.34;
      const cy = b.y + r + b.h * 0.02;
      // Ribbons, then the disc.
      ctx.fillStyle = it.color;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(cx + side * r * 0.25, cy + r * 0.6);
        ctx.lineTo(cx + side * r * 0.85, cy + r * 1.55);
        ctx.lineTo(cx + side * r * 0.55, cy + r * 1.45);
        ctx.lineTo(cx + side * r * 0.4, cy + r * 1.72);
        ctx.lineTo(cx + side * r * -0.15, cy + r * 0.75);
        ctx.closePath();
        ctx.globalAlpha = 0.75;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = it.deep;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.82, 0, Math.PI * 2);
      ctx.fill();
      mountains(ctx, cx, cy, r * 1.05, it.color);
      return;
    }
    case "emblem": {
      // A shield in the league's colour.
      const cx = b.x + b.w / 2;
      const w = b.w * 0.7;
      const h = b.h * 0.86;
      const top = b.y + (b.h - h) / 2;
      const g = ctx.createLinearGradient(0, top, 0, top + h);
      g.addColorStop(0, it.color);
      g.addColorStop(1, it.deep);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(cx, top);
      ctx.lineTo(cx + w / 2, top + h * 0.14);
      ctx.lineTo(cx + w / 2, top + h * 0.5);
      ctx.quadraticCurveTo(cx + w / 2, top + h * 0.86, cx, top + h);
      ctx.quadraticCurveTo(cx - w / 2, top + h * 0.86, cx - w / 2, top + h * 0.5);
      ctx.lineTo(cx - w / 2, top + h * 0.14);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = Math.max(4, b.w * 0.02);
      ctx.strokeStyle = it.color;
      ctx.stroke();
      mountains(ctx, cx, top + h * 0.48, w * 0.62, WHITE);
      return;
    }
    case "place": {
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const r = b.w * 0.42;
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = TEAL[1];
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const label = String(it.place);
      let size = r * 1.1;
      ctx.font = font(800, size);
      while (ctx.measureText(label).width > r * 1.5 && size > 10) ctx.font = font(800, (size -= 4));
      ctx.fillText(label, cx, cy + size * 0.04);
      return;
    }
    case "bar": {
      ctx.fillStyle = "rgba(255,255,255,0.18)";
      roundRect(ctx, b, b.h / 2);
      ctx.fill();
      if (it.ratio > 0) {
        ctx.fillStyle = it.color;
        roundRect(ctx, { ...b, w: Math.max(b.h, b.w * it.ratio) }, b.h / 2);
        ctx.fill();
      }
      return;
    }
    case "map": {
      ctx.save();
      ctx.translate(it.offset[0], it.offset[1]);
      ctx.scale(it.scale, it.scale);
      ctx.translate(-it.origin[0], -it.origin[1]);
      ctx.lineJoin = "round";
      ctx.lineWidth = 2.5 / it.scale;
      // Opaque fills, so an inset (Bishkek over Chui) never blends with what is under it;
      // the lit region last, so no neighbour covers it.
      const lit = it.map.regions.filter((r) => r.code === it.highlight);
      const rest = it.map.regions.filter((r) => r.code !== it.highlight);
      for (const r of [...rest, ...lit]) {
        const path = new Path2D(r.d);
        const on = r.code === it.highlight;
        ctx.fillStyle = it.highlight === null ? "#9C8F45" : on ? GOLD : "#2B7A7F";
        ctx.fill(path);
        ctx.strokeStyle =
          on || it.highlight === null ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.55)";
        ctx.stroke(path);
      }
      ctx.restore();
      return;
    }
  }
}

function render(layout: XpImageLayout): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = layout.width;
  canvas.height = layout.height;
  const ctx = canvas.getContext("2d")!;
  const bg = ctx.createLinearGradient(0, 0, layout.width * 0.35, layout.height);
  bg.addColorStop(0, layout.background[0]);
  bg.addColorStop(1, layout.background[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, layout.width, layout.height);
  for (const it of layout.items) drawItem(ctx, it);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no image"))), "image/png"),
  );
}

async function draw<K extends Kind>(kind: K, o: OptionsOf<K>): Promise<Blob> {
  return render(await layoutXpImage(kind, o));
}

/** An achievement: its badge, name and text «поделиться», the nick and the league. */
export function drawAchievementImage(o: AchievementImageOptions): Promise<Blob> {
  return draw("achievement", o);
}

/** A new league: its colour, «Я теперь Золото», the progress to the next one. */
export function drawLeagueImage(o: LeagueImageOptions): Promise<Blob> {
  return draw("league", o);
}

/** My region in the battle: «Я за …», my place, the season, the map with the region lit. */
export function drawBattleImage(o: BattleImageOptions): Promise<Blob> {
  return draw("battle", o);
}

/** The results of a season: the winner and the places of the regions (for Tourricon's own pages). */
export function drawSeasonResultImage(o: SeasonResultImageOptions): Promise<Blob> {
  return draw("season", o);
}

/** A picture as a file to share or download: tourricon-<kind>-<key>-<format>.png. */
export function xpImageFile(blob: Blob, kind: string, key: string, format: XpImageFormat): File {
  const safe = (s: string) => s.replace(/[^a-z0-9_-]+/gi, "_");
  return new File([blob], `tourricon-${safe(kind)}-${safe(key)}-${format}.png`, {
    type: "image/png",
  });
}
