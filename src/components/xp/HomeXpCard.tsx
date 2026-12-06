import { Link } from "@tanstack/react-router";
import { ArrowRight, Swords } from "lucide-react";
import { accountPath } from "@/components/account/paths";
import { Bone } from "@/components/Skeletons";
import { PersonAvatar } from "@/components/social/SocialBits";
import { formatNumberIn, localePath, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { regionName, useBattle, type Battle } from "@/lib/battle";
import { leagueDefs, useMyXp, useXpCatalog, useXpOn, type MyXp } from "@/lib/xp";
import { cn } from "@/lib/utils";
import { LeagueAvatarFrame } from "./LeagueAvatarFrame";
import { LeagueBadge } from "./LeagueBadge";
import { XpProgress } from "./XpProgress";
import { put } from "./text";

/**
 * The slot's height, the same for the signed-in card, the guest's promo and
 * the placeholder before either is known: the feed under it never moves
 * (spec 9.1, «место зарезервировано»). The contents fit it at 320 px in every
 * language (titles and texts clamped to two lines); nothing grows it.
 */
const SLOT = "h-[184px] sm:h-[120px]";
const BOX =
  "flex h-full overflow-hidden rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:px-5";

/**
 * The card above the home feed (spec 9.1; task 9 of the XP plan), behind the
 * flag «battle». Signed in: the avatar in the league's frame, «Золото · 1 420
 * XP», the line to the next league and the battle — «Нарынская область · 7-й в
 * области» when joined (get_battle, task 8), «Выйди на батл за свою область»
 * otherwise. A guest:
 * «Собирай опыт, открывай скидки» → /battle. The page is drawn on the server
 * without knowing who is signed in, so the slot is kept at one height and
 * filled once the browser knows.
 */
export function HomeXpCard() {
  const on = useXpOn();
  const { user, loading } = useAuth();
  const my = useMyXp(on);
  const catalog = useXpCatalog(on && !!user);
  // My region and place (task 8): the same read as /battle's, so one cache for both.
  const battle = useBattle(user?.id ?? null, null, null, undefined, on && !!user);
  const lang = useLang();
  if (!on) return null;

  let body;
  if (loading || (user && (my.isPending || catalog.isPending || battle.isPending)))
    body = <Placeholder />;
  else if (!user) body = <Promo />;
  // The experience could not be read: the invitation to the battle rather than an empty slot.
  else if (my.isError) body = <Promo />;
  // A database without the XP core (the read answers null): nothing to show, the slot stays quiet.
  else if (!my.data) body = null;
  else
    body = (
      <Mine
        xp={my.data}
        leagues={leagueDefs(catalog.data)}
        name={catalog.data?.leagues.find((l) => l.code === my.data?.league)?.names[lang]}
        battle={battle.data}
      />
    );

  return (
    <div className="container-page pt-4 md:pt-6">
      <div className={SLOT} data-testid="home-xp-slot">
        {body}
      </div>
    </div>
  );
}

function Placeholder() {
  return (
    <div className={cn(BOX, "items-center gap-4")} aria-hidden>
      <Bone className="size-12 shrink-0 rounded-full" />
      <div className="flex flex-1 flex-col gap-2">
        <Bone className="h-4 w-40" />
        <Bone className="h-2 w-full max-w-[360px]" />
      </div>
    </div>
  );
}

const LEAGUES_SHOWN = ["bronze", "gold", "legend"] as const;

function Promo() {
  const lang = useLang();
  const t = useT().xp.me;
  return (
    <section
      className={cn(BOX, "flex-col justify-center gap-2 sm:flex-row sm:items-center sm:gap-5")}
      data-testid="home-xp-promo"
      aria-labelledby="home-xp-promo-title"
    >
      {/* From 640 px the badges stand first; on a phone they share the button's row. */}
      <div className="hidden shrink-0 items-center gap-1 sm:flex" aria-hidden>
        {LEAGUES_SHOWN.map((l) => (
          <LeagueBadge key={l} league={l} showName={false} size="md" />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <h2
          id="home-xp-promo-title"
          className="line-clamp-2 text-[17px] font-bold leading-snug text-foreground"
        >
          {t.promoTitle}
        </h2>
        <p className="mt-1 line-clamp-2 text-[14px] leading-5 text-muted-foreground">
          {t.promoText}
        </p>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3">
        <a
          href={localePath(lang, "/battle")}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[12px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.promoCta}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </a>
        <div className="flex items-center gap-1 sm:hidden" aria-hidden>
          {LEAGUES_SHOWN.map((l) => (
            <LeagueBadge key={l} league={l} showName={false} size="sm" />
          ))}
        </div>
      </div>
    </section>
  );
}

function Mine({
  xp,
  leagues,
  name: catalogName,
  battle,
}: {
  xp: MyXp;
  leagues: ReturnType<typeof leagueDefs>;
  /** The league's name from the catalog (the admin may rename it). */
  name: string | undefined;
  /** get_battle: joined — «Нарынская область · 7-й в области»; not — «Выйди на батл…». */
  battle: Battle | undefined;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.xp.me;
  const { profile } = useAuth();
  const name = catalogName ?? dict.xp.leagues[xp.league];
  const me = battle?.open ? battle.me : null;
  const region =
    me?.joined && battle?.open ? battle.regions.find((r) => r.code === me.region) : undefined;
  const mine =
    me?.joined && region
      ? {
          region: regionName(region, lang),
          place: me.region_place ? put(t.regionPlace, "place", String(me.region_place)) : null,
        }
      : null;
  return (
    <section
      className={cn(BOX, "flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-6")}
      data-testid="home-xp-card"
      aria-label={t.card}
    >
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <LeagueAvatarFrame league={xp.league} size={48}>
          <PersonAvatar person={profile} textClassName="text-[15px]" />
        </LeagueAvatarFrame>
        <div className="min-w-0 flex-1">
          <Link
            to={accountPath(lang, "xp")}
            className="flex items-center gap-2 text-[16px] font-bold leading-snug text-foreground hover:text-primary"
          >
            <LeagueBadge league={xp.league} showName={false} size="sm" />
            <span className="truncate">
              {put(put(t.line, "league", name), "xp", formatNumberIn(lang, xp.total))}
            </span>
          </Link>
          <XpProgress total={xp.total} leagues={leagues} className="mt-2 max-w-[360px]" />
        </div>
      </div>
      {/* Spec 9.1: the region and my place in it, or the invitation to the battle. */}
      <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-center sm:gap-1.5">
        <p className="line-clamp-2 text-[13px] text-muted-foreground sm:max-w-[220px] sm:text-right">
          {mine ? (
            <>
              <span className="font-semibold text-foreground">{mine.region}</span>
              {mine.place ? ` · ${mine.place}` : null}
            </>
          ) : (
            t.battleCta
          )}
        </p>
        <a
          href={localePath(lang, "/battle")}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[12px] bg-primary px-3.5 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          <Swords className="h-4 w-4" aria-hidden />
          {t.battle}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </a>
      </div>
    </section>
  );
}
