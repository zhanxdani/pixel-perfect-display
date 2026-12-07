import { lazy, Suspense, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { CONGRATS_KINDS, useMyXp, useXpOn } from "@/lib/xp";

// The dialog with its badges and icons is not in every page's bundle: loaded
// only when there is something to congratulate on (docs/seo.md, «Скорость»).
const LeagueUpDialog = lazy(() =>
  import("@/components/xp/LeagueUpDialog").then((m) => ({ default: m.LeagueUpDialog })),
);

type Entry = { uid: string; ids: Set<number> };

/** The visit's events, kept for the tab (sessionStorage): a reload does not start a visit. */
const ENTRY_KEY = "xp-congrats-entry";

function readEntry(): Entry | null {
  try {
    const raw = window.sessionStorage.getItem(ENTRY_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { uid?: unknown; ids?: unknown };
    if (typeof v.uid !== "string" || !Array.isArray(v.ids)) return null;
    return { uid: v.uid, ids: new Set(v.ids.filter((n): n is number => typeof n === "number")) };
  } catch {
    return null;
  }
}

function writeEntry(e: Entry | null) {
  try {
    if (e)
      window.sessionStorage.setItem(ENTRY_KEY, JSON.stringify({ uid: e.uid, ids: [...e.ids] }));
    else window.sessionStorage.removeItem(ENTRY_KEY);
  } catch {
    // No storage (a private window): each page load is a visit, as before.
  }
}

/**
 * On every page for the signed-in traveller (src/routes/__root.tsx): the
 * congratulation on a new league or achievement (docs/xp.md, «Поздравление»),
 * behind the flag «battle». «При следующем входе» (spec 6): only the events
 * already unseen when this visit began — the first get_my_xp in this tab
 * (a new tab, the Mini App opened again) or after signing in; a reload is the
 * same visit. What happens during the visit (joining the battle unlocks an
 * achievement) waits for the next one, rather than covering the page the
 * person is busy on.
 */
export function XpCongrats() {
  const on = useXpOn();
  const { user, loading } = useAuth();
  const uid = user?.id ?? null;
  const my = useMyXp(on);
  const [entry, setEntry] = useState<Entry | null>(null);
  useEffect(() => {
    if (loading) return;
    if (!uid) {
      // Signed out: the next sign-in is a new visit.
      writeEntry(null);
      if (entry) setEntry(null);
      return;
    }
    if (!my.data || entry?.uid === uid) return;
    const stored = readEntry();
    const next =
      stored?.uid === uid ? stored : { uid, ids: new Set(my.data.unseen_events.map((e) => e.id)) };
    writeEntry(next);
    setEntry(next);
  }, [loading, uid, my.data, entry]);

  const ids = entry && entry.uid === uid ? entry.ids : null;
  if (
    !on ||
    !ids ||
    !my.data?.unseen_events.some((e) => ids.has(e.id) && CONGRATS_KINDS.has(e.kind))
  )
    return null;
  return (
    <Suspense fallback={null}>
      <LeagueUpDialog entryIds={ids} />
    </Suspense>
  );
}
