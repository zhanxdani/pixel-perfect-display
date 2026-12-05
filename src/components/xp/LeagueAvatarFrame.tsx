import type { ReactNode } from "react";
import { useT } from "@/i18n";
import { leagueColorVar, type LeagueCode } from "@/lib/leagues";
import { cn } from "@/lib/utils";
import { legendEdge } from "./LeagueBadge";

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
 * (e2e/xp-components.spec.ts); leave a few px around it in tight rows.
 */
export function LeagueAvatarFrame({ league, size, children, name, className }: Props) {
  const t = useT();
  const ring = size <= 32 ? 2 : 3;
  const gap = size <= 32 ? 1.5 : 2;
  return (
    <span
      data-league-frame={league}
      title={t.xp.league.replace("{league}", name ?? t.xp.leagues[league])}
      className={cn("relative inline-flex shrink-0 rounded-full align-middle", className)}
      style={{ width: size, height: size }}
    >
      <span className="flex size-full overflow-hidden rounded-full *:size-full">{children}</span>
      <span
        aria-hidden="true"
        data-league-ring=""
        className="pointer-events-none absolute rounded-full"
        style={{
          inset: -(ring + gap),
          borderWidth: ring,
          borderStyle: "solid",
          borderColor: leagueColorVar(league),
          ...legendEdge(league, true),
        }}
      />
    </span>
  );
}
