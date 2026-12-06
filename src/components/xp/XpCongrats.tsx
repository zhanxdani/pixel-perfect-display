import { lazy, Suspense } from "react";
import { useMyXp, useXpOn } from "@/lib/xp";

// The dialog with its badges and icons is not in every page's bundle: loaded
// only when there is something to congratulate on (docs/seo.md, «Скорость»).
const LeagueUpDialog = lazy(() =>
  import("@/components/xp/LeagueUpDialog").then((m) => ({ default: m.LeagueUpDialog })),
);

/**
 * On every page for the signed-in traveller (src/routes/__root.tsx): the
 * congratulation on a new league or achievement once there are unseen events
 * (docs/xp.md, «Поздравление»), behind the flag «battle».
 */
export function XpCongrats() {
  const on = useXpOn();
  const my = useMyXp(on);
  if (!on || !my.data?.unseen_events.length) return null;
  return (
    <Suspense fallback={null}>
      <LeagueUpDialog />
    </Suspense>
  );
}
