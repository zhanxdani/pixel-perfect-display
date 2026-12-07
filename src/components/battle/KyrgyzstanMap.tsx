import {
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useLang, useT } from "@/i18n";
import {
  BATTLE_CITY_CODES,
  BATTLE_MAP,
  BATTLE_REGION_NAMES,
  type BattleMapRegion,
  type BattleRegionCode,
} from "@/lib/battleMap";
import { cn } from "@/lib/utils";

/*
 * The map of «Батл областей» (docs/battle-map.md): nine regions, each a
 * button when the map is chosen from (onSelect). Colours come from the
 * theme's tokens only; `fills` takes any CSS colour, and a token is the
 * expected one: fills={{ naryn: "var(--color-rating)" }}.
 *
 * Borders are cased — a dark line under a light one, like a road on a map —
 * so they are seen on a light fill, on a dark fill and on the page around the
 * country, in the light theme and in a dark set of the same tokens.
 */

export type KyrgyzstanMapProps = {
  /** A region's fill; the rest are var(--color-secondary). */
  fills?: Partial<Record<BattleRegionCode, string>> | undefined;
  /**
   * Short text on the region, read with its name: points, a place — a few
   * characters. One line, not wrapped: a phrase («Стань первым за …») does not
   * fit on the small regions, it goes next to the map.
   */
  labels?: Partial<Record<BattleRegionCode, string>> | undefined;
  selected?: BattleRegionCode | undefined;
  /** Makes the regions buttons. */
  onSelect?: ((code: BattleRegionCode) => void) | undefined;
  /** A region to point out (the person's own): a dashed outline. */
  highlight?: BattleRegionCode | undefined;
  /**
   * "arena": the map on the battle's dark surface (--arena…) — light borders
   * and labels, a gold dashed outline for the highlight. The default is the
   * light card.
   */
  tone?: "light" | "arena" | undefined;
  /** The mouse is over a region, or has left the map (null). Not for touches. */
  onHover?: ((code: BattleRegionCode | null) => void) | undefined;
  /**
   * Regions to light up once: «key» makes it one-shot (a new key — a new
   * flash). Each is its own SVG over the map (.battle-map-flash) and only its
   * opacity moves; the map itself is not painted again.
   */
  flashes?: { key: string; code: BattleRegionCode }[] | undefined;
  /**
   * Elements over the map (pulses, «+N»): the box of the drawing itself, so a
   * point of the viewBox is left: x / 10 %, top: y / 5.02 % (mapPoint).
   */
  overlay?: ReactNode;
  className?: string | undefined;
};

/** A point of the map's viewBox as CSS left / top of the overlay. */
export function mapPoint([x, y]: readonly [number, number]): { left: string; top: string } {
  return { left: `${x / 10}%`, top: `${(y / 502) * 100}%` };
}

const TONES = {
  light: {
    fill: "var(--color-secondary)",
    casing: "var(--color-foreground)",
    core: "var(--color-card)",
    label: "var(--color-foreground)",
    halo: "var(--color-card)",
    highlight: "var(--color-primary)",
    selected: "var(--color-foreground)",
    note: "text-muted-foreground [&_a:hover]:text-foreground",
  },
  arena: {
    fill: "var(--color-arena-3)",
    casing: "var(--color-arena)",
    core: "oklch(1 0 0 / 0.42)",
    label: "#fff",
    halo: "var(--color-arena)",
    highlight: "var(--color-battle-gold)",
    selected: "#fff",
    note: "text-arena-muted [&_a:hover]:text-arena-text",
  },
} as const;
const CITIES: readonly BattleRegionCode[] = BATTLE_CITY_CODES;
const OBLASTS = BATTLE_MAP.regions.filter((r) => !CITIES.includes(r.code));
const CITY_SHAPES = BATTLE_MAP.regions.filter((r) => CITIES.includes(r.code));

/** The two border lines of a shape, drawn over its fill; never hit by a tap. */
function Casing({
  region,
  wide = 3,
  narrow = 1.25,
  color,
  core,
  outline = true,
}: {
  region: BattleMapRegion;
  wide?: number;
  narrow?: number;
  /** The wide line's colour. */
  color: string;
  /** The narrow line's colour. */
  core: string;
  /** Marks the lines as the shape's border (e2e reads them). */
  outline?: boolean;
}) {
  return (
    <g className="pointer-events-none" data-outline={outline ? region.code : undefined}>
      <path
        d={region.d}
        fill="none"
        stroke={color}
        strokeWidth={wide}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={region.d}
        fill="none"
        stroke={core}
        strokeWidth={narrow}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </g>
  );
}

export function KyrgyzstanMap({
  fills,
  labels,
  selected,
  onSelect,
  highlight,
  tone = "light",
  onHover,
  flashes,
  overlay,
  className,
}: KyrgyzstanMapProps) {
  const c = TONES[tone];
  const lang = useLang();
  const t = useT().battleMap;
  const [focused, setFocused] = useState<BattleRegionCode | null>(null);
  const interactive = !!onSelect;

  const name = (code: BattleRegionCode) => {
    const n = BATTLE_REGION_NAMES[code][lang];
    const label = labels?.[code];
    return label ? t.withLabel.replace("{name}", n).replace("{label}", label) : n;
  };

  const onKeyDown = (code: BattleRegionCode) => (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onSelect?.(code);
  };

  const shape = (r: BattleMapRegion) => (
    <g
      key={r.code}
      data-region={r.code}
      {...(interactive
        ? {
            role: "button",
            tabIndex: 0,
            "aria-label": name(r.code),
            "aria-pressed": selected === r.code,
            onClick: () => onSelect?.(r.code),
            onKeyDown: onKeyDown(r.code),
            onFocus: (e: FocusEvent<SVGGElement>) =>
              setFocused(e.currentTarget.matches(":focus-visible") ? r.code : null),
            onBlur: () => setFocused(null),
            ...(onHover
              ? {
                  onPointerEnter: (e: PointerEvent) => e.pointerType === "mouse" && onHover(r.code),
                }
              : {}),
          }
        : {})}
      className={cn("outline-none", interactive && "group cursor-pointer")}
    >
      <path
        d={r.d}
        fillRule="evenodd"
        style={{ fill: fills?.[r.code] ?? c.fill }}
        className="transition-opacity duration-150 group-hover:opacity-85"
      />
    </g>
  );

  /**
   * The marks over a shape: the keyboard's focus, the highlight, the choice.
   * Drawn with its own layer, so an oblast's marks stay under the cities.
   */
  const marks = (r: BattleMapRegion) => (
    <g key={`marks-${r.code}`} className="pointer-events-none">
      {/* --ring is AA against the page and the light fills; the light core keeps it seen on a dark fill. */}
      {focused === r.code && (
        <g data-focus-ring={r.code}>
          <Casing
            region={r}
            wide={7}
            narrow={2}
            color={tone === "arena" ? "#fff" : "var(--color-ring)"}
            core={tone === "arena" ? "var(--color-arena)" : c.core}
            outline={false}
          />
        </g>
      )}
      {highlight === r.code && (
        <path
          d={r.d}
          fill="none"
          stroke={c.highlight}
          strokeWidth={3}
          strokeDasharray="6 4"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {selected === r.code && (
        <Casing region={r} wide={6} narrow={2.5} color={c.selected} core={c.halo} />
      )}
    </g>
  );

  return (
    <div data-testid="kyrgyzstan-map" className={cn("w-full max-w-3xl", className)}>
      <div className="relative">
        <svg
          viewBox={BATTLE_MAP.viewBox}
          role={interactive ? "group" : "img"}
          aria-label={t.label}
          className="block h-auto w-full select-none"
          style={{ WebkitTapHighlightColor: "transparent" }}
          onPointerLeave={onHover ? () => onHover(null) : undefined}
        >
          {OBLASTS.map(shape)}
          {OBLASTS.map((r) => (
            <Casing key={r.code} region={r} color={c.casing} core={c.core} />
          ))}
          {OBLASTS.map(marks)}
          {/* The cities go over the oblasts, each with its own border. */}
          {CITY_SHAPES.map((r) => (
            <g key={r.code}>
              {shape(r)}
              <Casing region={r} color={c.casing} core={c.core} />
              {marks(r)}
            </g>
          ))}

          <g aria-hidden className="pointer-events-none">
            {BATTLE_MAP.regions.map((r) => {
              const label = labels?.[r.code];
              if (!label) return null;
              return (
                <text
                  key={r.code}
                  x={r.label[0]}
                  y={r.label[1]}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={36}
                  fontWeight={700}
                  fill={c.label}
                  stroke={c.halo}
                  strokeWidth={9}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                >
                  {label}
                </text>
              );
            })}
          </g>
        </svg>
        {/* Over the drawing, not in it: a flash fades without the map being painted again. */}
        {flashes?.map((f) => {
          const r = BATTLE_MAP.regions.find((x) => x.code === f.code);
          return r ? (
            <svg key={f.key} viewBox={BATTLE_MAP.viewBox} className="battle-map-flash" aria-hidden>
              <path d={r.d} fillRule="evenodd" />
            </svg>
          ) : null;
        })}
        {overlay ? (
          <div className="battle-map-over" aria-hidden>
            {overlay}
          </div>
        ) : null}
      </div>
      {/* A picture only: the regions and their labels as text for screen readers. */}
      {!interactive && (
        <ul className="sr-only">
          {BATTLE_MAP.regions.map((r) => (
            <li key={r.code}>{name(r.code)}</li>
          ))}
        </ul>
      )}
      <p className={cn("mt-1 text-right text-[11px] leading-tight", c.note)}>
        {t.attribution.split("{osm}").map((part, i) =>
          i === 0 ? (
            part
          ) : (
            <span key={i}>
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2"
              >
                OpenStreetMap
              </a>
              {part}
            </span>
          ),
        )}
      </p>
    </div>
  );
}
