import type { ReactNode } from "react";
import type { LeagueCode } from "@/lib/leagues";
import { LeagueAvatarFrame } from "./LeagueAvatarFrame";

/**
 * The league's frame around an avatar when the league is known (the flag
 * «battle» on, the person visible to the viewer — docs/xp.md, «Где видна
 * лига»); the avatar as it is otherwise. In lists the leagues come in one
 * request: useXpLeagues, useReviewLeagues, useOrganizerBookingLeagues.
 */
export function LeagueFrameIf({
  league,
  size,
  children,
  className,
}: {
  league: LeagueCode | null | undefined;
  /** The avatar's size in px (the frame keeps it). */
  size: number;
  children: ReactNode;
  className?: string;
}) {
  if (!league) return <>{children}</>;
  return (
    <LeagueAvatarFrame league={league} size={size} {...(className ? { className } : {})}>
      {children}
    </LeagueAvatarFrame>
  );
}
