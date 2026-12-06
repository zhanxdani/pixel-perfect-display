import { Link } from "@tanstack/react-router";
import { Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { accountPath } from "@/components/account/paths";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatNumberIn, useLang, useT } from "@/i18n";
import { track } from "@/lib/analytics";
import { isLeagueCode, type AchievementRarity } from "@/lib/leagues";
import {
  achievementShareText,
  useMarkXpEventsSeen,
  useMyXp,
  useXpCatalog,
  useXpOn,
  type XpEvent,
} from "@/lib/xp";
import { AchievementBadge } from "./AchievementBadge";
import { LeagueBadge } from "./LeagueBadge";
import { put } from "./text";
import { XpShareSheet, type XpShareSubject } from "./XpShare";

/** The events a traveller is congratulated on; league_down is only marked seen. */
const KINDS = new Set(["league_up", "league_down", "achievement_unlocked"]);

/**
 * The congratulation on a new league or achievement (spec 6, «поздравление при
 * следующем входе»; task 9), once: from get_my_xp's unseen_events, marked
 * seen (mark_xp_events_seen) when closed, so the next visit does not show it
 * again. On every page for the signed-in traveller, behind the flag «battle».
 * Quiet events (the experience counted back, docs/xp.md) never come here.
 * Showing it sends «league_up» / «achievement_unlocked» to analytics.
 *
 * «Поделиться» opens the picture for stories (XpShareSheet: drawLeagueImage
 * for a league, drawAchievementImage for the first achievement) over it.
 */
export function LeagueUpDialog({
  entryIds,
}: {
  /** The events unseen when this visit began (XpCongrats): only these are congratulated on. */
  entryIds: ReadonlySet<number>;
}) {
  const on = useXpOn();
  const my = useMyXp(on);
  const catalog = useXpCatalog(on && !!my.data?.unseen_events.length);
  const mark = useMarkXpEventsSeen();
  const lang = useLang();
  const dict = useT();
  const t = dict.xp.congrats;
  const [closed, setClosed] = useState<number[]>([]);
  const [sharing, setSharing] = useState(false);

  const events = useMemo(
    () =>
      (my.data?.unseen_events ?? [])
        .filter((e) => entryIds.has(e.id) && KINDS.has(e.kind) && !closed.includes(e.id))
        .sort((a, b) => a.id - b.id),
    [my.data?.unseen_events, closed, entryIds],
  );
  // The league: only when the last change of league was up, to the league the
  // person has now — up and then down again (a correction) is no news.
  const last = [...events]
    .reverse()
    .find((e) => e.kind === "league_up" || e.kind === "league_down");
  const up = last?.kind === "league_up" ? last : undefined;
  const to = up?.payload["to"];
  const league = isLeagueCode(to) && to === my.data?.league ? to : null;
  const hasAchievements = events.some((e) => e.kind === "achievement_unlocked");
  const achievements = events
    .filter((e) => e.kind === "achievement_unlocked")
    .map((e) => catalog.data?.achievements.find((a) => a.code === e.payload["code"]))
    .filter((a) => !!a);
  // Something to congratulate on: a league up, or an achievement the catalog
  // knows — with achievements, once the catalog is read (or could not be).
  const open = on && !!(league || achievements.length) && !(hasAchievements && catalog.isPending);

  // Analytics once per shown event.
  const sent = useRef(new Set<number>());
  useEffect(() => {
    if (!open) return;
    for (const e of events) {
      if (sent.current.has(e.id)) continue;
      sent.current.add(e.id);
      if (e.kind === "league_up") track("league_up", { league: String(e.payload["to"] ?? "") });
      if (e.kind === "achievement_unlocked")
        track("achievement_unlocked", { code: String(e.payload["code"] ?? "") });
    }
  }, [open, events]);

  // Seen: what was shown or has nothing to show. Achievements stay unseen while
  // the catalog could not be read — shown on a later visit, not lost.
  const close = () => {
    const ids = events
      .filter((e: XpEvent) => e.kind !== "achievement_unlocked" || catalog.isSuccess)
      .map((e) => e.id);
    setClosed((c) => [...c, ...ids]);
    if (ids.length) mark.mutate(ids);
  };

  // Nothing to congratulate on (a league down, an achievement switched off since):
  // seen at once, so the next unseen ones are not held back behind them.
  const silent = on && events.length > 0 && !open && (!hasAchievements || catalog.isSuccess);
  useEffect(() => {
    if (silent) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per batch of events
  }, [silent]);

  const total = Number(up?.payload["total"] ?? my.data?.total ?? 0);
  const leagueName = league
    ? (catalog.data?.leagues.find((l) => l.code === league)?.names[lang] ?? dict.xp.leagues[league])
    : "";
  const title = league
    ? put(t.league, "league", leagueName)
    : achievements.length === 1
      ? put(t.achievement, "name", achievements[0]!.names[lang])
      : t.achievements;

  const leagueIndex = catalog.data?.leagues.findIndex((l) => l.code === league) ?? -1;
  const share: XpShareSubject | null = league
    ? {
        kind: "league",
        league,
        leagueName,
        total,
        nextThreshold:
          leagueIndex >= 0 ? (catalog.data?.leagues[leagueIndex + 1]?.threshold ?? null) : null,
      }
    : achievements[0]
      ? {
          kind: "achievement",
          achievement: achievements[0],
          league: my.data?.league ?? "bronze",
        }
      : null;

  return (
    <>
      {/* While «Поделиться» is open over it, the congratulation stays (it is closed by its own buttons). */}
      <Dialog open={open} onOpenChange={(o) => !o && !sharing && close()}>
        <DialogContent className="max-w-[420px] rounded-[16px]" data-testid="xp-congrats">
          <DialogHeader className="items-center text-center">
            {league ? <LeagueBadge league={league} size="md" className="mb-2" /> : null}
            <DialogTitle className="h3-display text-foreground">{title}</DialogTitle>
            <DialogDescription className="text-[15px]">
              {league
                ? put(t.leagueText, "xp", formatNumberIn(lang, total))
                : achievements.map((a) => achievementShareText(a, lang)).join(" ")}
            </DialogDescription>
          </DialogHeader>
          {achievements.length ? (
            <ul className="flex flex-wrap justify-center gap-3">
              {achievements.map((a) => (
                <li key={a.code} className="flex w-24 flex-col items-center gap-1.5 text-center">
                  <AchievementBadge
                    code={a.code}
                    rarity={a.rarity as AchievementRarity}
                    title={a.names[lang]}
                    size="md"
                  />
                  <span className="text-[13px] font-semibold leading-tight text-foreground">
                    {a.names[lang]}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <DialogFooter className="gap-2 sm:justify-center">
            <Link
              to={accountPath(lang, "xp")}
              onClick={close}
              className="inline-flex h-11 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              {t.more}
            </Link>
            {share ? (
              <button
                type="button"
                onClick={() => setSharing(true)}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
              >
                <Share2 className="h-4 w-4 text-primary" aria-hidden />
                {dict.xp.share.button}
              </button>
            ) : null}
            <button
              type="button"
              onClick={close}
              className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              {t.ok}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {share ? <XpShareSheet subject={share} open={sharing} onOpenChange={setSharing} /> : null}
    </>
  );
}
