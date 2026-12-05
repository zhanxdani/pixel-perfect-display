import { useState, type FocusEvent, type KeyboardEvent } from "react";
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
  className?: string | undefined;
};

const DEFAULT_FILL = "var(--color-secondary)";
const CASING = "var(--color-foreground)";
const CORE = "var(--color-card)";
const CITIES: readonly BattleRegionCode[] = BATTLE_CITY_CODES;
const OBLASTS = BATTLE_MAP.regions.filter((r) => !CITIES.includes(r.code));
const CITY_SHAPES = BATTLE_MAP.regions.filter((r) => CITIES.includes(r.code));

/** The two border lines of a shape, drawn over its fill; never hit by a tap. */
function Casing({
  region,
  wide = 3,
  narrow = 1.25,
  color = CASING,
  outline = true,
}: {
  region: BattleMapRegion;
  wide?: number;
  narrow?: number;
  /** The wide line's colour. */
  color?: string;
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
        stroke={CORE}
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
  className,
}: KyrgyzstanMapProps) {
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
          }
        : {})}
      className={cn("outline-none", interactive && "group cursor-pointer")}
    >
      <path
        d={r.d}
        fillRule="evenodd"
        style={{ fill: fills?.[r.code] ?? DEFAULT_FILL }}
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
          <Casing region={r} wide={7} narrow={2} color="var(--color-ring)" outline={false} />
        </g>
      )}
      {highlight === r.code && (
        <path
          d={r.d}
          fill="none"
          stroke="var(--color-primary)"
          strokeWidth={3}
          strokeDasharray="6 4"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {selected === r.code && <Casing region={r} wide={6} narrow={2.5} />}
    </g>
  );

  return (
    <div data-testid="kyrgyzstan-map" className={cn("w-full max-w-3xl", className)}>
      <svg
        viewBox={BATTLE_MAP.viewBox}
        role={interactive ? "group" : "img"}
        aria-label={t.label}
        className="block h-auto w-full select-none"
        style={{ WebkitTapHighlightColor: "transparent" }}
      >
        {OBLASTS.map(shape)}
        {OBLASTS.map((r) => (
          <Casing key={r.code} region={r} />
        ))}
        {OBLASTS.map(marks)}
        {/* The cities go over the oblasts, each with its own border. */}
        {CITY_SHAPES.map((r) => (
          <g key={r.code}>
            {shape(r)}
            <Casing region={r} />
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
                fill="var(--color-foreground)"
                stroke="var(--color-card)"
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
      {/* A picture only: the regions and their labels as text for screen readers. */}
      {!interactive && (
        <ul className="sr-only">
          {BATTLE_MAP.regions.map((r) => (
            <li key={r.code}>{name(r.code)}</li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-right text-[11px] leading-tight text-muted-foreground">
        {t.attribution.split("{osm}").map((part, i) =>
          i === 0 ? (
            part
          ) : (
            <span key={i}>
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-foreground"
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
