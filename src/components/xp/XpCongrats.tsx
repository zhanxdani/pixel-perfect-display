import { useEffect, useState } from "react";
import { useOwnPart } from "@/hooks/use-page-part";
import { useAuth } from "@/lib/auth";
import { CONGRATS_KINDS, useMyXp, useXpOn } from "@/lib/xp";

// The dialog with its badges and icons is not in every page's bundle: loaded
// only when there is something to congratulate on (docs/seo.md, «Скорость»).
const loadDialog = () => import("@/components/xp/LeagueUpDialog").then((m) => m.LeagueUpDialog);

/** Did not load: the events stay unseen, and the next page load congratulates. */
function Congrats({ entryIds }: { entryIds: Set<number> }) {
  const { Part: LeagueUpDialog } = useOwnPart(loadDialog);
  return LeagueUpDialog ? <LeagueUpDialog entryIds={entryIds} /> : null;
}

/** A visit ends when the person has not touched the site for this long: the next touch begins another. */
const VISIT_IDLE_MS = 4 * 60 * 60 * 1000;
/** How often a touch is written down. */
const TOUCH_EVERY_MS = 60_000;

type Entry = { uid: string; ids: Set<number>; /** The last touch. */ at: number };

/** The visit's events, kept for the tab (sessionStorage): a reload does not start a visit. */
const ENTRY_KEY = "xp-congrats-entry";

/** The visit going on in this tab: null — none, or it ended (nobody was here for hours). */
function readEntry(): Entry | null {
  try {
    const raw = window.sessionStorage.getItem(ENTRY_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { uid?: unknown; ids?: unknown; at?: unknown };
    if (typeof v.uid !== "string" || !Array.isArray(v.ids) || typeof v.at !== "number") return null;
    if (Date.now() - v.at > VISIT_IDLE_MS) return null;
    return {
      uid: v.uid,
      ids: new Set(v.ids.filter((n): n is number => typeof n === "number")),
      at: v.at,
    };
  } catch {
    return null;
  }
}

function writeEntry(e: Entry | null) {
  try {
    if (e)
      window.sessionStorage.setItem(
        ENTRY_KEY,
        JSON.stringify({ uid: e.uid, ids: [...e.ids], at: e.at }),
      );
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
 * (a new tab, the Mini App opened again), after signing in, or at the first
 * touch after hours away: a tab open for days, the usual thing on a phone,
 * has its visits too (health audit HA-0066). A reload is the same visit. What
 * happens during the visit (joining the battle unlocks an achievement) waits
 * for the next one, rather than covering the page the person is busy on.
 */
export function XpCongrats() {
  const on = useXpOn();
  const { user, loading } = useAuth();
  const uid = user?.id ?? null;
  const my = useMyXp(on);
  const [entry, setEntry] = useState<Entry | null>(null);
  // When the visit going on began: its events are from an answer read after that.
  const [began, setBegan] = useState(0);
  useEffect(() => {
    if (loading) return;
    if (!uid) {
      // Signed out: the next sign-in is a new visit.
      writeEntry(null);
      if (entry) setEntry(null);
      return;
    }
    if (!my.data || my.dataUpdatedAt < began) return;
    if (entry?.uid === uid && entry.at >= began) return;
    const stored = readEntry();
    const next =
      stored?.uid === uid
        ? stored
        : { uid, ids: new Set(my.data.unseen_events.map((e) => e.id)), at: Date.now() };
    writeEntry(next);
    setEntry(next);
  }, [loading, uid, my.data, my.dataUpdatedAt, entry, began]);

  // The person's touches: they keep the visit going; the first one after hours
  // away begins a new visit, with the events as they are now.
  const { refetch } = my;
  useEffect(() => {
    if (!entry) return;
    let last = entry.at;
    let ended = false;
    const touch = () => {
      if (ended || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - last < TOUCH_EVERY_MS) return;
      ended = now - last > VISIT_IDLE_MS;
      last = now;
      if (ended) {
        writeEntry(null);
        setBegan(now);
        void refetch();
      } else writeEntry({ ...entry, at: now });
    };
    const events = ["pointerdown", "keydown", "visibilitychange"] as const;
    for (const e of events) document.addEventListener(e, touch, { capture: true, passive: true });
    return () => {
      for (const e of events) document.removeEventListener(e, touch, { capture: true });
    };
  }, [entry, refetch]);

  const ids = entry && entry.uid === uid ? entry.ids : null;
  if (
    !on ||
    !ids ||
    !my.data?.unseen_events.some((e) => ids.has(e.id) && CONGRATS_KINDS.has(e.kind))
  )
    return null;
  return <Congrats entryIds={ids} />;
}
