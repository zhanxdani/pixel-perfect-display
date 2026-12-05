import type { SVGProps } from "react";
import { useT } from "@/i18n";
import {
  EXPERIENCED_FROM,
  leagueAtLeast,
  leagueColorVar,
  leagueEdgeVar,
  leagueFgVar,
  type LeagueCode,
  type LeagueDef,
} from "@/lib/leagues";
import { cn } from "@/lib/utils";
import { put } from "./text";

// Each league its own mark, so the leagues differ without color and without
// the name (a mark-only badge, a touch screen with no tooltip): one, two and
// three summits, a sparkle, a gem, a star.
const MARKS: Record<LeagueCode, string> = {
  bronze: "M2 13.5 8 3.5l6 10Z",
  silver: "M1 13.5 5.5 5l2.6 4.6L10.5 6l4.5 7.5Z",
  gold: "M.5 13.5 4 7.5l1.6 2.6L8 4l2.4 6.1L12 7.5l3.5 6Z",
  platinum:
    "M8 1.5c.6 3.4 2.9 5.9 6.5 6.5-3.6.6-5.9 3.1-6.5 6.5-.6-3.4-2.9-5.9-6.5-6.5 3.6-.6 5.9-3.1 6.5-6.5Z",
  diamond: "M4.5 2.5h7l3 4-6.5 7.5L1.5 6.5Z",
  legend: "M8 1.5l1.9 4.1 4.5.5-3.4 3 .9 4.4L8 11.3l-3.9 2.2.9-4.4-3.4-3 4.5-.5Z",
};

/** The league's mark (filled, currentColor). */
export function LeagueMark({ league, ...props }: { league: LeagueCode } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false" {...props}>
      <path d={MARKS[league]} />
    </svg>
  );
}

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
 * The league badge (spec 6, 9.1): the league's color with its mark and name.
 * Text on it is AA in both themes (--league-<code>-fg); a thin edge
 * (--league-<code>-edge, gold for the Legend) keeps pale leagues visible.
 */
export function LeagueBadge({ league, size = "md", showName = true, name, className }: Props) {
  const t = useT();
  const label = name ?? t.xp.leagues[league];
  const aria = put(t.xp.league, "league", label);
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
        boxShadow: `inset 0 0 0 1px ${leagueEdgeVar(league)}`,
      }}
    >
      <LeagueMark league={league} className={size === "sm" ? "size-3" : "size-3.5"} />
      {showName && <span>{label}</span>}
    </span>
  );
}

/**
 * «Опытный турист» (spec 6, 10.3): next to the traveller's name in the
 * organizer's booking, from Gold up by the catalog's order; nothing below.
 */
export function ExperiencedBadge({
  league,
  leagues,
  className,
}: {
  league: LeagueCode;
  leagues: readonly LeagueDef[];
  className?: string;
}) {
  const t = useT();
  if (!leagueAtLeast(league, EXPERIENCED_FROM, leagues)) return null;
  return (
    <span
      data-experienced=""
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2 text-xs font-medium whitespace-nowrap text-foreground",
        className,
      )}
    >
      <LeagueMark
        league={league}
        className="size-3"
        // The edge is ≥ 3:1 on the page; the Legend's edge is gold, its purple reads better.
        style={{ color: league === "legend" ? leagueColorVar(league) : leagueEdgeVar(league) }}
      />
      {t.xp.experienced}
    </span>
  );
}
