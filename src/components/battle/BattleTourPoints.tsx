import { count, UNITS, useLang, useT } from "@/i18n";
import { useTourBattlePoints, type TourForPoints } from "@/lib/battlePoints";

/**
 * «+150 очков» over a tour's photo: what the completed tour brings in the
 * battle (src/lib/battlePoints.ts). Only with the flag «battle» and a season
 * going on. It stands over the photo (the parent is `relative`), so the card
 * is the same size with it and without; it comes after hydration and moves
 * nothing.
 */
export function BattleTourPoints({
  tour,
  raised,
  small,
}: {
  tour: TourForPoints;
  /** Over the dots of a gallery of several photos. */
  raised?: boolean;
  /** A small card on a phone (the catalog's row and tile). */
  small?: boolean;
}) {
  const lang = useLang();
  const t = useT().battle;
  const points = useTourBattlePoints()?.(tour) ?? null;
  if (points === null) return null;
  return (
    <span
      className="battle-tour-points"
      data-raised={raised ? "" : undefined}
      data-small={small ? "" : undefined}
      data-testid="tour-battle-points"
      title={t.tourPoints}
    >
      <i aria-hidden />+{count(lang, points, UNITS.point)}
    </span>
  );
}
