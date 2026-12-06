import { Link, useRouterState } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { BattleIcon } from "@/components/battle/BattleIcon";
import { put } from "@/components/xp/text";
import {
  count,
  formatNumberIn,
  routeTo,
  stripLang,
  UNITS,
  useLang,
  useT,
  type Dict,
  type SiteLang,
} from "@/i18n";
import { useLive } from "@/hooks/use-live";
import { daysLeft, seasonName } from "@/lib/battle";
import { liveFeed, useBattleFeed } from "@/lib/battleFeed";
import { useFlag } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

/**
 * Is the battle's button shown: both flags on (docs/flags.md) — «battle», the
 * battle itself, and «battle_nav», the administrator's switch of the button.
 */
export function useBattleNav(): boolean {
  const battle = useFlag("battle");
  const nav = useFlag("battle_nav");
  return battle && nav;
}

/** «осталось 12 дней» / «последний день». */
function leftText(t: Dict["battle"], lang: SiteLang, endsAt: string): string {
  const days = daysLeft(endsAt);
  return days <= 1 ? t.lastDay : put(t.left, "days", count(lang, days, UNITS.day));
}

/**
 * The header's tab «Батл» (computers): a dark pill of the arena with the
 * icon. While a season is going on its badge says LIVE and, a few seconds
 * later, how many people are in the battle, and back — a crossfade inside a
 * badge of one width. No season — no badge. A passive reader of the feed: one
 * read, no polling of its own.
 */
export function BattleNavTab({ overPhoto }: { overPhoto: boolean }) {
  const lang = useLang();
  const t = useT();
  const path = stripLang(useRouterState({ select: (s) => s.location.pathname }));
  const q = useBattleFeed();
  const feed = liveFeed(q.data);
  // Until the answer comes the badge keeps its place, unseen: the tabs next to it do not move.
  const pending = q.data === undefined && !q.isError;
  const { ref } = useLive<HTMLAnchorElement>();
  const people = feed ? feed.participants : 0;
  return (
    <Link
      ref={ref}
      to={routeTo(lang, "/battle")}
      data-testid="battle-nav-tab"
      data-badge={feed || pending ? "" : undefined}
      data-over-photo={overPhoto || undefined}
      aria-current={path === "/battle" ? "page" : undefined}
      className="battle-tab text-[14px] lg:text-[15px]"
    >
      <BattleIcon className="h-[19px] w-[19px]" />
      {t.nav.battle}
      {feed || pending ? (
        <span
          className={feed ? "battle-badge" : "battle-badge invisible"}
          data-testid={feed ? "battle-nav-badge" : undefined}
          aria-hidden={feed ? undefined : true}
          data-swap={people > 0 ? "" : undefined}
        >
          <span className="battle-badge-live">
            <i className="battle-dot" aria-hidden />
            {t.battle.live.badge}
          </span>
          {people > 0 ? (
            <span className="battle-badge-count" data-testid="battle-nav-count">
              <i className="battle-dot" aria-hidden />
              <span aria-hidden>{formatNumberIn(lang, people)}</span>
              <span className="sr-only">
                {put(t.battle.live.inBattle, "count", count(lang, people, UNITS.participant))}
              </span>
            </span>
          ) : null}
        </span>
      ) : null}
    </Link>
  );
}

/**
 * The battle in a phone's menu: its own card of the arena — the icon, the
 * season, LIVE with the number of participants, and one short line: the
 * leader and how long is left. One tap to /battle.
 */
export function BattleMenuCard({ className }: { className?: string | undefined }) {
  const lang = useLang();
  const t = useT();
  const q = useBattleFeed();
  const feed = liveFeed(q.data);
  // Until the answer comes the badge keeps its place, unseen: the tabs next to it do not move.
  const pending = q.data === undefined && !q.isError;
  const { ref } = useLive<HTMLAnchorElement>();
  const first = feed?.regions.find((r) => r.place === 1 && r.points > 0);
  const line = feed
    ? [
        first ? put(t.battle.live.leader, "region", t.battle.short[first.code]) : null,
        leftText(t.battle, lang, feed.season.ends_at),
      ]
        .filter(Boolean)
        .join(" · ")
    : t.battle.live.lead;
  return (
    <Link
      ref={ref}
      to={routeTo(lang, "/battle")}
      data-testid="battle-menu-card"
      className={cn(
        "battle-arena press flex min-h-[68px] items-center gap-3 overflow-hidden rounded-[16px] px-3.5 py-3",
        className,
      )}
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-white/10 text-white">
        <BattleIcon className="h-[22px] w-[22px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-bold leading-snug text-white">
          {t.battle.title}
        </span>
        <span className="line-clamp-2 text-[13px] leading-snug text-arena-muted">
          {feed && !first ? `${seasonName(feed.season, lang)} · ${line}` : line}
        </span>
      </span>
      {feed ? (
        <span className="battle-live-chip shrink-0">
          <i className="battle-dot" aria-hidden />
          {feed.participants > 0 ? (
            <>
              <span aria-hidden>{formatNumberIn(lang, feed.participants)}</span>
              <span className="sr-only">
                {put(
                  t.battle.live.inBattle,
                  "count",
                  count(lang, feed.participants, UNITS.participant),
                )}
              </span>
            </>
          ) : (
            t.battle.live.badge
          )}
        </span>
      ) : (
        <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-arena-muted" />
      )}
    </Link>
  );
}
