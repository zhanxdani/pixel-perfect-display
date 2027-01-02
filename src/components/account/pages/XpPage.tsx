import { Link, Navigate } from "@tanstack/react-router";
import { ClipboardList } from "lucide-react";
import { accountPath } from "@/components/account/paths";
import { SectionTitle } from "@/components/account/EmptyState";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import { PersonAvatar } from "@/components/social/SocialBits";
import { AchievementBadge } from "@/components/xp/AchievementBadge";
import { LeagueAvatarFrame } from "@/components/xp/LeagueAvatarFrame";
import { LeagueBadge } from "@/components/xp/LeagueBadge";
import { MyRewards } from "@/components/xp/MyRewards";
import { XpProgress } from "@/components/xp/XpProgress";
import { XpShareButton } from "@/components/xp/XpShare";
import { put } from "@/components/xp/text";
import {
  count,
  formatDateIn,
  formatNumberIn,
  localePath,
  routeTo,
  UNITS,
  useLang,
  useT,
  type SiteLang,
} from "@/i18n";
import { useAuth } from "@/lib/auth";
import { GAME_PATHS, useMyGame } from "@/lib/game";
import { useFlag, useSiteFlagsQuery } from "@/lib/siteFlags";
import {
  leagueDefs,
  useMyXp,
  useXpCatalog,
  useXpOn,
  type MyXp,
  type XpCatalog,
  type XpLeague,
  type XpRule,
} from "@/lib/xp";
import { cn } from "@/lib/utils";

const CARD = "rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:p-6";
const H2 = "h3-display text-foreground";

/**
 * «Опыт и награды» — /account/xp, /en/account/xp, /ky/account/xp (spec 9.3;
 * task 9 of the XP plan), behind the flag «battle»: the total, the league and
 * the line to the next, the leagues with their rewards and «ты здесь», the
 * achievements (earned with their date and «Поделиться», the rest with their condition) and
 * «Как заработать опыт» from get_xp_catalog. Never the ledger: the traveller
 * sees the total only (docs/xp.md).
 */
export function XpPage() {
  const lang = useLang();
  const dict = useT();
  const t = dict.xp.page;
  const on = useXpOn();
  // Read, or given up on: an empty page is no answer.
  const flagsAsked = !useSiteFlagsQuery().isPending;
  const my = useMyXp(on);
  const catalog = useXpCatalog(on);

  // The flag off: no such page — back to the cabinet once the flags are known.
  if (!on) return flagsAsked ? <Navigate to={accountPath(lang, "home")} replace /> : null;

  return (
    <div className="flex flex-col gap-6">
      <SectionTitle>{t.title}</SectionTitle>
      {my.isPending || catalog.isPending ? (
        <ListSkeleton count={3} thumb={false} />
      ) : my.isError || catalog.isError || !my.data || !catalog.data ? (
        <ErrorBlock
          onRetry={() => {
            void my.refetch();
            void catalog.refetch();
          }}
        />
      ) : (
        <>
          <Summary xp={my.data} catalog={catalog.data} />
          {/* «Мои награды» (task 10): the eSIM discount and the tours with a discount for my league. */}
          <MyRewards />
          <ClaimsLink />
          <Leagues xp={my.data} catalog={catalog.data} />
          <Achievements xp={my.data} catalog={catalog.data} />
          <HowToEarn rules={catalog.data.rules} lang={lang} />
        </>
      )}
    </div>
  );
}

function Summary({ xp, catalog }: { xp: MyXp; catalog: XpCatalog }) {
  const lang = useLang();
  const t = useT().xp;
  const { profile } = useAuth();
  const name =
    catalog.leagues.find((l) => l.code === xp.league)?.names[lang] ?? t.leagues[xp.league];
  return (
    <section className={cn(CARD, "flex items-center gap-5")} data-testid="xp-summary">
      <LeagueAvatarFrame league={xp.league} size={64} name={name}>
        <PersonAvatar person={profile} textClassName="text-[20px]" />
      </LeagueAvatarFrame>
      <div className="min-w-0 flex-1">
        <LeagueBadge league={xp.league} name={name} />
        <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
          <span className="text-[28px] font-bold leading-tight text-foreground">
            {put(t.me.xp, "xp", formatNumberIn(lang, xp.total))}
          </span>
          <span className="text-[14px] text-muted-foreground">{t.page.total}</span>
        </p>
        <XpProgress total={xp.total} leagues={leagueDefs(catalog)} className="mt-3 max-w-[420px]" />
      </div>
    </section>
  );
}

/** «Мои заявки на походы» (task 6) — with the flag «xp_claims». */
function ClaimsLink() {
  const lang = useLang();
  const t = useT().xp.page;
  const on = useFlag("xp_claims");
  if (!on) return null;
  return (
    <a
      href={localePath(lang, "/account/xp/claims")}
      className="inline-flex h-11 items-center gap-2 self-start rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
    >
      <ClipboardList className="h-4 w-4 text-primary" aria-hidden />
      {t.claims}
    </a>
  );
}

function perksOf(l: XpLeague, t: ReturnType<typeof useT>["xp"]["page"]["perks"]): string[] {
  const out: string[] = [];
  if (l.perks.esim_percent > 0) out.push(put(t.esim, "percent", String(l.perks.esim_percent)));
  if (l.perks.organizer_discounts) out.push(t.organizer);
  if (l.perks.experienced_badge) out.push(t.experienced);
  if (l.perks.special_frame) out.push(t.frame);
  return out.length ? out : [t.base];
}

function Leagues({ xp, catalog }: { xp: MyXp; catalog: XpCatalog }) {
  const lang = useLang();
  const t = useT().xp.page;
  return (
    <section className={CARD} aria-labelledby="xp-leagues-title">
      <h2 id="xp-leagues-title" className={H2}>
        {t.leagues}
      </h2>
      <ul className="mt-4 flex flex-col divide-y divide-border">
        {catalog.leagues.map((l) => {
          const here = l.code === xp.league;
          return (
            <li
              key={l.code}
              data-league-row={l.code}
              aria-current={here ? "true" : undefined}
              className={cn(
                "flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3",
                here && "-mx-3 rounded-[12px] border-y-0 bg-secondary px-3",
              )}
            >
              <LeagueBadge league={l.code} name={l.names[lang]} size="sm" />
              <span className="text-[14px] text-muted-foreground tabular-nums">
                {put(t.from, "xp", formatNumberIn(lang, l.threshold))}
              </span>
              {here ? (
                <span className="rounded-full bg-primary px-2 py-0.5 text-[12px] font-bold text-primary-foreground">
                  {t.here}
                </span>
              ) : null}
              <span className="basis-full text-[14px] text-foreground sm:ml-auto sm:basis-auto sm:text-right">
                {perksOf(l, t.perks).join(" · ")}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Achievements({ xp, catalog }: { xp: MyXp; catalog: XpCatalog }) {
  const lang = useLang();
  const t = useT().xp;
  const got = new Map(xp.achievements.map((a) => [a.code, a.unlocked_at]));
  const earned = catalog.achievements.filter((a) => got.has(a.code));
  const locked = catalog.achievements.filter((a) => !got.has(a.code));
  return (
    <section className={CARD} aria-labelledby="xp-ach-title" data-testid="xp-achievements">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="xp-ach-title" className={H2}>
          {t.page.achievements}
        </h2>
        <span className="text-[14px] text-muted-foreground">
          {put(
            put(t.me.achievementsCount, "n", String(earned.length)),
            "total",
            String(catalog.achievements.length),
          )}
        </span>
      </div>
      <ul className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {[...earned, ...locked].map((a) => {
          const at = got.get(a.code);
          return (
            <li key={a.code} className="flex items-center gap-3 rounded-[12px] p-2">
              <AchievementBadge
                code={a.code}
                rarity={a.rarity}
                locked={!at}
                title={at ? a.names[lang] : a.descriptions[lang]}
                name={a.names[lang]}
                size="md"
              />
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-[15px] font-semibold leading-snug",
                    at ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {a.names[lang]}
                </p>
                <p className="text-[13px] text-muted-foreground">
                  {at ? put(t.me.unlockedOn, "date", formatDateIn(lang, at)) : a.descriptions[lang]}
                </p>
                {at ? (
                  <XpShareButton
                    subject={{ kind: "achievement", achievement: a, league: xp.league }}
                    label={`${t.share.button}: ${a.names[lang]}`}
                    className="-ml-3 mt-0.5"
                  />
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** A rule's label with its params: {min_days} → 2; places [300, 150, 75] → «300 / 150 / 75». */
function ruleLabel(text: string, params: Record<string, unknown>): string {
  return text.replace(/\{(\w+)\}/g, (all, key: string) => {
    const v = params[key];
    if (Array.isArray(v)) return v.join(" / ");
    return v === undefined || v === null ? all : String(v);
  });
}

function HowToEarn({ rules, lang }: { rules: XpRule[]; lang: SiteLang }) {
  const t = useT().xp.page;
  // The hikes «по заявке» only while there is where to send one (flag «xp_claims»).
  const claims = useFlag("xp_claims");
  const known = rules.filter((r) => t.rules[r.code]);
  const groups = [
    { key: "earn", title: t.earnAuto, list: known.filter((r) => r.kind === "earn") },
    {
      key: "claim",
      title: t.earnClaims,
      list: claims ? known.filter((r) => r.kind === "claim") : [],
    },
  ].filter((g) => g.list.length);
  return (
    <section className={CARD} aria-labelledby="xp-earn-title" data-testid="xp-earn">
      <h2 id="xp-earn-title" className={H2}>
        {t.earn}
      </h2>
      {groups.map((g) => (
        <div key={g.key} className="mt-4">
          <h3 className="text-[14px] font-semibold text-muted-foreground">{g.title}</h3>
          <ul className="mt-2 flex flex-col divide-y divide-border">
            {g.list.map((r) => (
              <li
                key={r.code}
                data-rule={r.code}
                className="flex items-baseline justify-between gap-4 py-2.5 text-[15px]"
              >
                <span className="text-foreground">{ruleLabel(t.rules[r.code]!, r.params)}</span>
                <span className="shrink-0 font-semibold text-primary tabular-nums">
                  {put(t.amount, "xp", formatNumberIn(lang, r.amount))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <GameRule lang={lang} />
    </section>
  );
}

/** The games (docs/game.md): what their points give, and the ways to them. */
function GameRule({ lang }: { lang: SiteLang }) {
  const { game: t, otara } = useT();
  const on = useFlag("game");
  const { data } = useMyGame("jailoo", on);
  if (!on || !data?.day_xp || !data.points_per_xp) return null;
  return (
    <div
      className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-secondary p-4"
      data-testid="xp-game"
    >
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-foreground">{t.both}</p>
        <p className="mt-0.5 text-[14px] text-muted-foreground">
          {t.account.rule
            .replace("{points}", count(lang, data.points_per_xp, UNITS.point))
            .replace("{max}", formatNumberIn(lang, data.day_xp))}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {(["jailoo", "otara"] as const).map((game) => (
          <Link
            key={game}
            to={routeTo(lang, GAME_PATHS[game])}
            className="inline-flex h-11 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            {(game === "otara" ? otara : t).title}
          </Link>
        ))}
      </div>
    </div>
  );
}
