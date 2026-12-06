import type { ReactNode } from "react";
import { useT } from "@/i18n";
import { leagueColorVar, leagueEdgeVar, type LeagueCode } from "@/lib/leagues";
import { cn } from "@/lib/utils";
import { put } from "./text";

type Props = {
  league: LeagueCode;
  /** The avatar's size in px: the frame keeps exactly this box. */
  size: number;
  children: ReactNode;
  /** The admin's name from the catalog; the dictionary's otherwise. */
  name?: string;
  className?: string;
};

/**
 * The league's ring around an avatar (spec 6, 9.2): profile, reviews, chats,
 * friends. The ring is drawn outside the avatar's box and takes no room, so
 * the avatar and the layout around it keep their size
 * (e2e/xp-components.spec.ts); leave 4–5 px around it in tight rows, and
 * wrap the avatar — inside an overflow-hidden avatar the ring is cut off.
 * The ring is the league's color between two thin edges (--league-<code>-edge,
 * ≥ 3:1 on the page; gold for the Legend). The league is also said in text for
 * screen readers.
 */
export function LeagueAvatarFrame({ league, size, children, name, className }: Props) {
  const t = useT();
  const ring = size <= 32 ? 2 : 3;
  const gap = 2;
  const label = put(t.xp.league, "league", name ?? t.xp.leagues[league]);
  return (
    <span
      data-league-frame={league}
      title={label}
      className={cn("relative inline-flex shrink-0 rounded-full align-middle", className)}
      style={{ width: size, height: size }}
    >
      <span className="flex size-full overflow-hidden rounded-full *:size-full">{children}</span>
      <span className="sr-only">{label}</span>
      <span
        aria-hidden="true"
        data-league-ring=""
        className="pointer-events-none absolute rounded-full"
        style={{
          inset: -(ring + gap),
          borderWidth: ring,
          borderStyle: "solid",
          borderColor: leagueColorVar(league),
          boxShadow: `0 0 0 1px ${leagueEdgeVar(league)}, inset 0 0 0 1px ${leagueEdgeVar(league)}`,
        }}
      />
    </span>
  );
}
