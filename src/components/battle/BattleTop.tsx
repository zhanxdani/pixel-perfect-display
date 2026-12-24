import { Link } from "@tanstack/react-router";
import { EyeOff } from "lucide-react";
import { PersonAvatar } from "@/components/social/SocialBits";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { LeagueBadge } from "@/components/xp/LeagueBadge";
import { put } from "@/components/xp/text";
import { formatNumberIn, routeTo, useT, type SiteLang } from "@/i18n";
import { regionName, type BattleOpen, type BattleRegion, type BattleTopRow } from "@/lib/battle";
import { cn } from "@/lib/utils";

const MEDALS = ["🥇", "🥈", "🥉"] as const;

/**
 * «Лучшие» (spec 8.4): everyone, or one region (the map's choice, or «Моя
 * область»). A hidden participant is «Скрытый участник», without a nick,
 * face, league or town; the town only when the person shows it.
 */
export function BattleTop({
  lang,
  b,
  region,
  myRegion,
  onRegion,
}: {
  lang: SiteLang;
  b: BattleOpen;
  region: BattleRegion | null;
  myRegion: BattleRegion | null;
  onRegion: (code: BattleRegion | null) => void;
}) {
  const t = useT().battle.top;
  const shown = region ? b.regions.find((r) => r.code === region) : undefined;
  const tab = !region ? "all" : region === myRegion ? "mine" : "region";
  const items = [
    { value: "all" as const, label: t.all },
    ...(myRegion ? [{ value: "mine" as const, label: t.mine }] : []),
    ...(region && region !== myRegion && shown
      ? [{ value: "region" as const, label: regionName(shown, lang) }]
      : []),
  ];

  return (
    <section
      className="rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
      aria-labelledby="battle-top-title"
      data-testid="battle-top"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="battle-top-title" className="text-[18px] font-bold text-foreground">
          {shown ? put(t.region, "region", regionName(shown, lang)) : t.title}
        </h2>
      </div>
      {items.length > 1 && (
        <div className="mt-3">
          <SegmentedTabs
            value={tab}
            onChange={(v) => onRegion(v === "all" ? null : v === "mine" ? myRegion : region)}
            items={items}
          />
        </div>
      )}
      {b.top.length === 0 ? (
        <p className="mt-3 text-[15px] text-muted-foreground">{t.empty}</p>
      ) : (
        <ol className="mt-2 flex flex-col divide-y divide-border">
          {b.top.map((row) => (
            <TopRow key={`${row.place}`} lang={lang} row={row} b={b} withRegion={!region} />
          ))}
        </ol>
      )}
    </section>
  );
}

function TopRow({
  lang,
  row,
  b,
  withRegion,
}: {
  lang: SiteLang;
  row: BattleTopRow;
  b: BattleOpen;
  withRegion: boolean;
}) {
  const t = useT().battle.top;
  const r = b.regions.find((x) => x.code === row.region);
  const sub = [withRegion && r ? regionName(r, lang) : null, row.city].filter(Boolean).join(" · ");
  return (
    <li
      className={cn(
        "flex items-center gap-3 py-2.5",
        row.me && "-mx-2 rounded-[10px] bg-secondary px-2",
      )}
      data-top-row={row.place}
      data-hidden={row.hidden || undefined}
      data-me={row.me || undefined}
    >
      <span className="w-7 shrink-0 text-center text-[16px] font-bold tabular-nums text-muted-foreground">
        {row.place <= 3 ? (
          <span aria-label={String(row.place)}>{MEDALS[row.place - 1]}</span>
        ) : (
          row.place
        )}
      </span>
      {row.hidden ? (
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <EyeOff aria-hidden className="h-4 w-4" />
        </span>
      ) : (
        <PersonAvatar
          person={{ username: row.nick, avatar_url: row.avatar_url }}
          className="h-9 w-9 shrink-0"
        />
      )}
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {row.hidden || !row.nick ? (
            <span className="text-[15px] font-semibold text-muted-foreground">{t.hidden}</span>
          ) : (
            <Link
              to={routeTo(lang, "/u/$username")}
              params={{ username: row.nick }}
              className="truncate text-[15px] font-semibold text-foreground hover:text-primary"
            >
              @{row.nick}
            </Link>
          )}
          {row.me && <span className="text-[13px] text-muted-foreground">({t.you})</span>}
          {!row.hidden && row.league && <LeagueBadge league={row.league} size="sm" />}
        </span>
        {sub && <span className="block truncate text-[13px] text-muted-foreground">{sub}</span>}
      </span>
      <span className="shrink-0 text-[15px] font-bold tabular-nums text-foreground">
        {formatNumberIn(lang, row.points)}
      </span>
    </li>
  );
}
