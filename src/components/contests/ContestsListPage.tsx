import { Link } from "@tanstack/react-router";
import { Gift, Trophy, Users } from "lucide-react";
import { CardGridSkeleton } from "@/components/Skeletons";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { count, routeTo, useLang, useT } from "@/i18n";
import { useContests } from "@/lib/contests";
import type { ContestCard as Card, ContestFilter } from "@/types/contests";
import {
  CONTEST_UNITS,
  ContestCountdown,
  ContestImage,
  ContestStatusBadge,
} from "@/components/contests/ContestBits";

const TABS: ContestFilter[] = ["active", "upcoming", "finished"];

/** /contests?tab=… → the tab ("active" when absent or unknown). */
/** The contests list (/contests, /en/contests): tabs, cards, empty states. */
export function ContestsListPage({
  tab,
  onTab,
}: {
  tab: ContestFilter;
  onTab: (tab: ContestFilter) => void;
}) {
  const lang = useLang();
  const t = useT().contests;
  const contests = useContests(tab, lang);

  return (
    <div className="container-page section-y">
      <h1 className="h1-display text-foreground">{t.title}</h1>
      <p className="mt-4 max-w-2xl text-[17px] text-muted-foreground">{t.subtitle}</p>

      <Tabs value={tab} onValueChange={(v) => onTab(v as ContestFilter)} className="mt-8">
        {/* Phones: three equal columns, so the row never runs past the screen. */}
        <TabsList
          aria-label={t.tabsLabel}
          className="grid h-auto w-full grid-cols-3 rounded-[12px] p-1 sm:inline-flex sm:w-auto"
        >
          {TABS.map((x) => (
            <TabsTrigger
              key={x}
              value={x}
              className="h-10 min-w-0 rounded-[10px] px-2 text-[14px] font-semibold sm:px-4 sm:text-[15px]"
            >
              {t.tabs[x]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="mt-8">
        {contests.isPending ? (
          <CardGridSkeleton count={3} />
        ) : contests.isError ? (
          <ErrorBlock onRetry={() => void contests.refetch()} />
        ) : contests.data.length === 0 ? (
          <div className="flex flex-col items-start gap-4 rounded-[16px] border border-dashed border-border bg-card p-8">
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
              <Trophy className="h-6 w-6" />
            </span>
            <div>
              <h2 className="h3-display text-foreground">{t.empty[tab].title}</h2>
              <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.empty[tab].text}</p>
            </div>
          </div>
        ) : (
          <>
            {/* The list's heading (card titles are h3): the chosen tab. */}
            <h2 className="sr-only">{t.tabs[tab]}</h2>
            <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {contests.data.map((c, i) => (
                <li key={c.id}>
                  <ContestCard contest={c} eager={i < 3} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

export function ContestCard({ contest: c, eager = false }: { contest: Card; eager?: boolean }) {
  const lang = useLang();
  const t = useT().contests;
  return (
    <Link
      to={routeTo(lang, "/contests/$slug")}
      params={{ slug: c.slug }}
      className="group flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]"
    >
      <div className="relative aspect-video overflow-hidden bg-muted">
        <ContestImage
          url={c.cover_url}
          alt={c.title}
          sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
          eager={eager}
          className="h-full w-full transition-transform duration-300 group-hover:scale-[1.02]"
        />
        <ContestStatusBadge status={c.status} className="absolute left-3 top-3 shadow-sm" />
      </div>
      <div className="flex flex-1 flex-col gap-2 p-5">
        <h3 className="line-clamp-2 text-[17px] font-bold leading-snug text-foreground group-hover:text-primary">
          {c.title}
        </h3>
        {c.short_description ? (
          <p className="line-clamp-2 text-[14px] text-muted-foreground">{c.short_description}</p>
        ) : null}
        <ContestCountdown contest={c} className="text-[14px] font-semibold text-foreground" />
        <div className="mt-auto flex flex-col gap-1.5 pt-2 text-[14px] text-muted-foreground">
          {c.participants_count > 0 ? (
            <span className="inline-flex items-center gap-1.5">
              <Users className="h-4 w-4 shrink-0" />
              {count(lang, c.participants_count, CONTEST_UNITS.participant)}
            </span>
          ) : null}
          {c.prizes_summary ? (
            <span className="inline-flex items-start gap-1.5">
              <Gift className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="line-clamp-1">{t.prize.replace("{prize}", c.prizes_summary)}</span>
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
