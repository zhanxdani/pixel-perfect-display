import type { CSSProperties, SVGProps } from "react";
import { useT } from "@/i18n";
import { leagueColorVar, leagueFgVar, type LeagueCode } from "@/lib/leagues";
import { cn } from "@/lib/utils";

/** The league's mark: a summit; a star for «Легенда Тянь-Шаня». */
export function LeagueMark({ league, ...props }: { league: LeagueCode } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false" {...props}>
      {league === "legend" ? (
        <path d="M8 1.5l1.9 4.1 4.5.5-3.4 3 .9 4.4L8 11.3l-3.9 2.2.9-4.4-3.4-3 4.5-.5Z" />
      ) : (
        <path d="M1 13.5 6 4.5l2.7 4.8 1.6-2.4 4.7 6.6Z" />
      )}
    </svg>
  );
}

/** «Легенда Тянь-Шаня» wears a gold edge: the purple with gold of spec section 6. */
export const legendEdge = (league: LeagueCode, outer = false): CSSProperties | undefined =>
  league === "legend"
    ? {
        boxShadow: outer
          ? "0 0 0 1px var(--league-legend-gold), inset 0 0 0 1px var(--league-legend-gold)"
          : "inset 0 0 0 1px var(--league-legend-gold)",
      }
    : undefined;

type Props = {
  league: LeagueCode;
  size?: "sm" | "md";
  /** false — the mark alone, the name in title and for screen readers. */
  showName?: boolean;
  /** The admin's name from the catalog; the dictionary's otherwise. */
  name?: string;
  className?: string;
};

/**
 * The league badge (spec 6, 9.1): the league's color with its name. Text on it
 * is AA in both themes (--league-<code>-fg, e2e/xp-components.spec.ts).
 */
export function LeagueBadge({ league, size = "md", showName = true, name, className }: Props) {
  const t = useT();
  const label = name ?? t.xp.leagues[league];
  const aria = t.xp.league.replace("{league}", label);
  return (
    <span
      data-league-badge={league}
      role={showName ? undefined : "img"}
      aria-label={showName ? undefined : aria}
      title={showName ? undefined : aria}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1 rounded-full font-semibold leading-none whitespace-nowrap",
        size === "sm" ? "h-6 text-xs" : "h-7 text-sm",
        showName ? (size === "sm" ? "px-2" : "px-2.5") : size === "sm" ? "w-6" : "w-7",
        className,
      )}
      style={{
        backgroundColor: leagueColorVar(league),
        color: leagueFgVar(league),
        ...legendEdge(league),
      }}
    >
      <LeagueMark league={league} className={size === "sm" ? "size-3" : "size-3.5"} />
      {showName && <span>{label}</span>}
    </span>
  );
}
