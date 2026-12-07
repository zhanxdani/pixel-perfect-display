/*
 * «+150 очков» on a tour card (docs/battle.md, «Плашка на карточках туров»):
 * what a completed tour brings by the rules of experience (docs/xp.md,
 * «Сверка»; _xp_auto_earned) — and so to the traveller's region in the battle.
 * Counted from what is already in the page: the rules of get_xp_catalog (one
 * read for every card, kept for 10 minutes) and the card's own data. Shown
 * only while a season is going on (get_battle_feed, the read the header makes).
 */
import { useMemo } from "react";
import { liveFeed, useBattleFeed } from "@/lib/battleFeed";
import { useFlag } from "@/lib/siteFlags";
import { useXpCatalog, type XpRule } from "@/lib/xp";

/** What the rules need to know of a tour; a card has it all. */
export type TourForPoints = { duration_hours: number | null };

/**
 * The points every traveller gets for the tour: «tour_completed», and
 * «tour_multiday» when the tour is longer than (min_days − 1) days — the same
 * test as _xp_tour_facts makes for a tour with a duration. Rules that are
 * switched off are not in the catalog and give nothing. Not counted, because a
 * card does not know it: the highest point of the route («tour_altitude») and
 * the days of a tour without a duration; nor what depends on the person — a
 * new region, a review, achievements. So the number is never more than the
 * tour gives. null — nothing to show.
 */
export function tourBattlePoints(rules: XpRule[], tour: TourForPoints): number | null {
  const rule = (code: string) => rules.find((r) => r.code === code && r.kind === "earn");
  const completed = rule("tour_completed");
  if (!completed || completed.amount <= 0) return null;
  let points = completed.amount;
  const multiday = rule("tour_multiday");
  if (multiday && tour.duration_hours !== null) {
    const days = Number(multiday.params["min_days"] ?? 2);
    const minDays = Math.max(Number.isFinite(days) ? days : 2, 1);
    if (tour.duration_hours > 24 * (minDays - 1)) points += Math.max(0, multiday.amount);
  }
  return points;
}

/**
 * The counter for the cards of a page, or null: the flag «battle» is off, no
 * season is going on, or the rules are not read yet.
 */
export function useTourBattlePoints(): ((tour: TourForPoints) => number | null) | null {
  const on = useFlag("battle");
  const season = !!liveFeed(useBattleFeed({ enabled: on }).data);
  const rules = useXpCatalog(on && season).data?.rules;
  return useMemo(
    () => (on && season && rules ? (tour: TourForPoints) => tourBattlePoints(rules, tour) : null),
    [on, season, rules],
  );
}
