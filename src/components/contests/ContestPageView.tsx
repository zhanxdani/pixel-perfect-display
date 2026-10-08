import { Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Gift, MessageCircle, Pin, Trophy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  AuthLinks,
  AuthorAvatar,
  ContestCountdown,
  ContestImage,
  ContestStatusBadge,
  EntryStatusBadge,
  InstagramHandle,
  LikeButton,
  Panel,
  entryPhoto,
  formatBishkek,
} from "@/components/contests/ContestBits";
import { InstagramHandleForm } from "@/components/contests/InstagramHandleForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Bone, CardGridSkeleton } from "@/components/Skeletons";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatNumberIn, useLang, useT } from "@/i18n";
import { trackContestView } from "@/lib/analytics";
import { gallerySeed, submitReasonText, useContestEntries, useContestPage } from "@/lib/contests";
import { cn } from "@/lib/utils";
import type {
  ContestDetails,
  ContestEntry,
  ContestMe,
  ContestPage,
  ContestSort,
} from "@/types/contests";

/** The contest page (/contests/:slug, /en/contests/:slug). */
export function ContestPageView({ slug, initial }: { slug: string; initial?: ContestPage | null }) {
  const lang = useLang();
  const t = useT().contests;
  const page = useContestPage(slug, lang, initial);

  useEffect(() => {
    if (page.data) trackContestView(slug, page.data.contest.status);
  }, [page.data, slug]);

  if (page.isPending) {
    return (
      <div className="container-page py-8 md:py-12">
        <Bone className="aspect-[21/9] w-full rounded-[16px]" />
        <CardGridSkeleton count={4} className="mt-10" />
      </div>
    );
  }
  if (page.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void page.refetch()} />
      </div>
    );
  }
  if (!page.data) {
    return (
      <div className="container-page section-y">
        <h1 className="h2-display text-foreground">{t.notFound.title}</h1>
        <p className="mt-4 text-[17px] text-muted-foreground">{t.notFound.text}</p>
        <Link
          to={lang === "en" ? "/en/contests" : "/contests"}
          className="mt-8 inline-flex h-12 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.notFound.back}
        </Link>
      </div>
    );
  }

  const { contest: c, me, winners } = page.data;
  return (
    <div className="container-page py-6 md:py-10">
      <Link
        to={lang === "en" ? "/en/contests" : "/contests"}
        className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {t.notFound.back}
      </Link>

      <ContestHeader contest={c} />

      {winners && winners.length > 0 ? <Winners winners={winners} slug={c.slug} /> : null}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          {c.short_description ? (
            <p className="text-[17px] text-foreground">{c.short_description}</p>
          ) : null}
          <Timeline contest={c} />
          <PrizesAndRules contest={c} />
        </div>
        <ActionArea contest={c} me={me} />
      </div>

      <Gallery contest={c} />
    </div>
  );
}

/* ---------------- Header ---------------- */

function ContestHeader({ contest: c }: { contest: ContestDetails }) {
  return (
    <header className="relative mt-3 overflow-hidden rounded-[16px] bg-muted">
      <div className="aspect-[4/3] sm:aspect-[21/9]">
        <ContestImage
          url={c.cover_url}
          alt=""
          sizes="(min-width: 1200px) 1200px, 100vw"
          widths={[800, 1600, 2400]}
          eager
          className="h-full w-full"
        />
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-start gap-3 p-5 md:p-8">
        <ContestStatusBadge status={c.status} />
        <h1 className="h1-display max-w-3xl text-card">{c.title}</h1>
        <ContestCountdown contest={c} className="text-[16px] font-semibold text-card/90" />
      </div>
    </header>
  );
}

/* ---------------- Stages ---------------- */

function Timeline({ contest: c }: { contest: ContestDetails }) {
  const lang = useLang();
  const t = useT().contests;
  const current =
    c.status === "announced"
      ? 0
      : c.status === "accepting"
        ? 1
        : c.status === "voting"
          ? 2
          : c.status === "judging" || c.status === "finished"
            ? 3
            : -1;
  const date = (iso: string | null) => (iso ? formatBishkek(lang, iso, true) : null);
  const range = (a: string | null, b: string | null) =>
    a && b ? `${formatBishkek(lang, a)} — ${formatBishkek(lang, b, true)}` : (date(a) ?? date(b));
  const steps = [
    { label: t.stages.announced, when: date(c.announced_at) },
    { label: t.stages.accepting, when: range(c.entries_open_at, c.entries_close_at) },
    { label: t.stages.voting, when: range(c.voting_open_at, c.voting_close_at) },
    { label: t.stages.results, when: date(c.results_published_at ?? c.results_due_at) },
  ];
  return (
    <Panel>
      <h2 className="sr-only">{t.stagesLabel}</h2>
      <ol className="flex flex-col gap-4 md:flex-row md:gap-0">
        {steps.map((s, i) => {
          const done = i < current;
          const now = i === current;
          return (
            <li
              key={s.label}
              aria-current={now ? "step" : undefined}
              className="relative flex gap-3 md:flex-1 md:flex-col md:gap-2 md:pr-4"
            >
              {i < steps.length - 1 ? (
                <span
                  aria-hidden
                  className={cn(
                    "absolute left-[13px] top-7 h-[calc(100%-4px)] w-0.5 md:left-7 md:top-[13px] md:h-0.5 md:w-[calc(100%-28px)]",
                    done ? "bg-primary" : "bg-border",
                  )}
                />
              ) : null}
              <span
                className={cn(
                  "relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-[13px] font-bold",
                  done
                    ? "border-primary bg-primary text-primary-foreground"
                    : now
                      ? "border-primary bg-card text-primary"
                      : "border-border bg-card text-muted-foreground",
                )}
              >
                {done ? <Check className="h-4 w-4" /> : i + 1}
              </span>
              <div className="min-w-0">
                <p
                  className={cn(
                    "text-[15px] font-semibold",
                    now ? "text-primary" : done ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {s.label}
                </p>
                {s.when ? <p className="text-[13px] text-muted-foreground">{s.when}</p> : null}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="mt-4 text-[13px] text-muted-foreground">{t.timeNote}</p>
    </Panel>
  );
}

/* ---------------- Prizes and rules ---------------- */

const RULES_PREVIEW = 600;

function PrizesAndRules({ contest: c }: { contest: ContestDetails }) {
  const t = useT().contests;
  const [full, setFull] = useState(false);
  if (!c.prizes && !c.rules) return null;
  const long = (c.rules?.length ?? 0) > RULES_PREVIEW;
  return (
    <>
      {c.prizes ? (
        <Panel>
          <h2 className="h3-display flex items-center gap-2 text-foreground">
            <Gift className="h-5 w-5 text-primary" />
            {t.prizes}
          </h2>
          <p className="mt-3 whitespace-pre-line text-[16px] text-foreground">{c.prizes}</p>
        </Panel>
      ) : null}
      {c.rules ? (
        <Panel className="py-1 md:py-1">
          <Accordion type="single" collapsible>
            <AccordionItem value="rules" id="rules" className="border-b-0">
              <AccordionTrigger className="text-[17px] font-bold hover:no-underline">
                {t.rules}
              </AccordionTrigger>
              <AccordionContent>
                <p className="whitespace-pre-line text-[15px] text-foreground">
                  {long ? `${c.rules.slice(0, RULES_PREVIEW).trimEnd()}…` : c.rules}
                </p>
                <button
                  type="button"
                  onClick={() => setFull(true)}
                  className="mt-3 inline-flex min-h-10 items-center text-[15px] font-semibold text-primary hover:underline"
                >
                  {t.rulesFull}
                </button>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
          <RulesDialog rules={c.rules} open={full} onClose={() => setFull(false)} />
        </Panel>
      ) : null}
    </>
  );
}

export function RulesDialog({
  rules,
  open,
  onClose,
}: {
  rules: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const t = useT().contests;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-[640px] overflow-y-auto rounded-[16px]">
        <DialogHeader className="text-left">
          <DialogTitle className="text-[20px]">{t.rulesTitle}</DialogTitle>
          <DialogDescription className="sr-only">{t.rulesTitle}</DialogDescription>
        </DialogHeader>
        <p className="whitespace-pre-line text-[15px] text-foreground">{rules}</p>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- What I can do ---------------- */

/** What the visitor can do; first on phones, a sticky column on desktops. */
function ActionArea({ contest: c, me }: { contest: ContestDetails; me: ContestMe }) {
  const lang = useLang();
  const t = useT().contests;

  if (!me.signed_in) {
    if (c.status !== "accepting" && c.status !== "voting")
      return <aside className="hidden lg:block" />;
    return (
      <aside className="order-first lg:sticky lg:top-28 lg:order-none">
        <Panel>
          <p className="text-[16px] font-semibold text-foreground">{t.action.guest}</p>
          <AuthLinks className="mt-4" />
        </Panel>
      </aside>
    );
  }

  const reason = me.submit_reason;
  const showReason =
    reason &&
    reason !== "contest_instagram_required" &&
    !(reason === "contest_not_accepting" && c.status !== "accepting") &&
    !(reason === "contest_entry_limit" && me.entries.length > 0);

  const blocks = [
    me.entries.length > 0 ? (
      <div key="mine">
        <p className="text-[15px] font-semibold text-foreground">
          {me.entries.length > 1 ? t.action.yourEntries : t.action.yourEntry}
        </p>
        <ul className="mt-3 flex flex-col gap-3">
          {me.entries.map((e) => (
            <li key={e.id} className="flex items-center gap-3">
              <ContestImage
                url={entryPhoto(e)}
                alt=""
                sizes="56px"
                widths={[200]}
                className="h-14 w-14 shrink-0 rounded-[10px]"
              />
              <div className="min-w-0 flex-1">
                <Link
                  to={
                    lang === "en"
                      ? "/en/contests/$slug/entries/$entryId"
                      : "/contests/$slug/entries/$entryId"
                  }
                  params={{ slug: c.slug, entryId: e.id }}
                  className="block truncate text-[15px] font-semibold text-foreground hover:text-primary"
                >
                  {e.title || t.gallery.untitled}
                </Link>
                <EntryStatusBadge status={e.status} className="mt-1 px-2 py-0.5 text-[12px]" />
                {e.rejection_reason && (e.status === "rejected" || e.status === "disqualified") ? (
                  <p className="mt-1 text-[13px] text-muted-foreground">
                    {t.action.reason.replace("{reason}", e.rejection_reason)}
                  </p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </div>
    ) : null,
    reason === "contest_instagram_required" ? (
      <div key="instagram">
        <p className="mb-3 text-[15px] text-foreground">{t.action.instagramRequired}</p>
        <InstagramHandleForm initial={me.instagram_handle} source="contest" required />
      </div>
    ) : null,
    me.can_submit ? (
      <Link
        key="submit"
        to={lang === "en" ? "/en/contests/$slug/submit" : "/contests/$slug/submit"}
        params={{ slug: c.slug }}
        className="inline-flex h-12 w-full items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
      >
        {t.action.participate}
      </Link>
    ) : null,
    showReason ? (
      <p key="reason" className="text-[15px] text-muted-foreground">
        {submitReasonText(reason, lang)}
      </p>
    ) : null,
    c.voting_open ? (
      <div key="voting" className="flex flex-col gap-1">
        <p className="text-[15px] text-foreground">{t.action.votingOpen}</p>
        {me.likes_left !== null ? (
          <p className="text-[15px] font-semibold text-primary">
            {t.action.likesLeft.replace("{count}", String(me.likes_left))}
          </p>
        ) : null}
      </div>
    ) : null,
  ].filter(Boolean);

  if (blocks.length === 0) return <aside className="hidden lg:block" />;
  return (
    <aside className="order-first lg:sticky lg:top-28 lg:order-none">
      <Panel className="flex flex-col gap-5">{blocks}</Panel>
    </aside>
  );
}

/* ---------------- Winners ---------------- */

function Winners({ winners, slug }: { winners: ContestEntry[]; slug: string }) {
  const t = useT().contests.winners;
  const places = winners.filter((w) => w.place !== null).sort((a, b) => a.place! - b.place!);
  const [first, ...rest] = places;
  const audience = winners.find((w) => w.is_audience_award);
  return (
    <section className="mt-8">
      <h2 className="h2-display flex items-center gap-2 text-foreground">
        <Trophy className="h-7 w-7 text-rating" />
        {t.title}
      </h2>
      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {first ? (
          <WinnerCard entry={first} slug={slug} label={t.place.replace("{n}", "1")} large />
        ) : null}
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
          {rest.map((w) => (
            <WinnerCard
              key={w.id}
              entry={w}
              slug={slug}
              label={t.place.replace("{n}", String(w.place))}
            />
          ))}
          {audience ? <WinnerCard entry={audience} slug={slug} label={t.audience} /> : null}
        </div>
      </div>
    </section>
  );
}

function WinnerCard({
  entry: e,
  slug,
  label,
  large = false,
}: {
  entry: ContestEntry;
  slug: string;
  label: string;
  large?: boolean;
}) {
  const lang = useLang();
  const t = useT().contests;
  return (
    <article className="group relative flex flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]">
      {/* The 1st place fills the height of the column beside it. */}
      <Link
        to={
          lang === "en" ? "/en/contests/$slug/entries/$entryId" : "/contests/$slug/entries/$entryId"
        }
        params={{ slug, entryId: e.id }}
        className={cn("block", large && "flex-1")}
      >
        <div
          className={cn(
            "overflow-hidden bg-muted",
            large ? "aspect-[4/3] lg:aspect-auto lg:h-full lg:min-h-[360px]" : "aspect-[16/9]",
          )}
        >
          <ContestImage
            url={entryPhoto(e)}
            alt={e.title ?? ""}
            sizes={large ? "(min-width: 1024px) 720px, 100vw" : "(min-width: 1024px) 440px, 100vw"}
            className="h-full w-full transition-transform duration-300 group-hover:scale-[1.02]"
          />
        </div>
        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-rating px-3 py-1 text-[13px] font-bold text-foreground shadow-sm">
          <Trophy className="h-3.5 w-3.5" />
          {label}
        </span>
      </Link>
      <div className="flex items-center gap-3 p-4">
        <AuthorAvatar name={e.author.name} url={e.author.avatar_url} />
        <div className="min-w-0">
          <p
            className={cn(
              "truncate font-bold text-foreground",
              large ? "text-[18px]" : "text-[16px]",
            )}
          >
            {e.title || t.gallery.untitled}
          </p>
          <p className="flex min-w-0 gap-2 text-[14px] text-muted-foreground">
            <span className="truncate">{e.author.name}</span>
            {e.instagram_handle ? <InstagramHandle handle={e.instagram_handle} /> : null}
          </p>
        </div>
      </div>
    </article>
  );
}

/* ---------------- Gallery ---------------- */

function Gallery({ contest: c }: { contest: ContestDetails }) {
  const lang = useLang();
  const t = useT().contests.gallery;
  const [sort, setSort] = useState<ContestSort>("random");
  const [seed, setSeed] = useState(0);
  useEffect(() => setSeed(gallerySeed(c.id)), [c.id]);
  const entries = useContestEntries(c.id, sort, seed, lang);
  const list = useMemo(() => entries.data?.pages.flatMap((p) => p.entries) ?? [], [entries.data]);
  const sorts: ContestSort[] = c.counts_visible ? ["random", "popular", "new"] : ["random", "new"];

  return (
    <section className="mt-12" aria-labelledby="contest-gallery">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h2 id="contest-gallery" className="h2-display text-foreground">
          {t.title}
          {entries.data ? (
            <span className="ml-2 text-[18px] font-semibold text-muted-foreground">
              {formatNumberIn(lang, entries.data.pages[0]?.total ?? 0)}
            </span>
          ) : null}
        </h2>
        <label className="flex items-center gap-2 text-[15px] text-muted-foreground">
          {t.sort}
          <Select value={sort} onValueChange={(v) => setSort(v as ContestSort)}>
            <SelectTrigger
              className="h-11 w-44 rounded-[12px] bg-card text-[15px]"
              aria-label={t.sort}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {sorts.map((s) => (
                <SelectItem key={s} value={s} className="text-[15px]">
                  {t.sorts[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>

      <div className="mt-6">
        {entries.isPending ? (
          <CardGridSkeleton
            count={8}
            className="grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4"
          />
        ) : entries.isError ? (
          <ErrorBlock onRetry={() => void entries.refetch()} />
        ) : list.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-border bg-card p-8">
            <h3 className="h3-display text-foreground">{t.emptyTitle}</h3>
            <p className="mt-2 text-[15px] text-muted-foreground">{t.emptyText}</p>
          </div>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5 lg:grid-cols-4">
              {list.map((e, i) => (
                <li key={e.id}>
                  <EntryCard
                    entry={e}
                    slug={c.slug}
                    votingOpen={c.voting_open}
                    sort={sort}
                    seed={seed}
                    eager={i < 4}
                  />
                </li>
              ))}
            </ul>
            {entries.hasNextPage ? (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  onClick={() => void entries.fetchNextPage()}
                  disabled={entries.isFetchingNextPage}
                  className="inline-flex h-12 items-center rounded-[12px] border border-border bg-card px-6 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
                >
                  {t.more}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

function EntryCard({
  entry: e,
  slug,
  votingOpen,
  sort,
  seed,
  eager,
}: {
  entry: ContestEntry;
  slug: string;
  votingOpen: boolean;
  sort: ContestSort;
  seed: number;
  eager: boolean;
}) {
  const lang = useLang();
  const t = useT().contests;
  const title = e.title || t.gallery.untitled;
  return (
    <article className="group flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]">
      <Link
        to={
          lang === "en" ? "/en/contests/$slug/entries/$entryId" : "/contests/$slug/entries/$entryId"
        }
        params={{ slug, entryId: e.id }}
        search={{ sort, seed }}
        className="relative block aspect-[4/5] overflow-hidden bg-muted"
      >
        <ContestImage
          url={entryPhoto(e)}
          alt={t.entry.photoAlt.replace("{title}", title).replace("{author}", e.author.name ?? "")}
          sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
          widths={[400, 800]}
          eager={eager}
          className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1.5">
          {e.is_pinned ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[12px] font-semibold text-primary-foreground shadow-sm">
              <Pin className="h-3 w-3" />
              {t.gallery.pinned}
            </span>
          ) : null}
          {e.place !== null ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-rating px-2.5 py-1 text-[12px] font-bold text-foreground shadow-sm">
              <Trophy className="h-3 w-3" />
              {t.winners.place.replace("{n}", String(e.place))}
            </span>
          ) : null}
        </div>
      </Link>
      <div className="flex flex-1 flex-col gap-2 p-3 md:p-4">
        <p className="line-clamp-1 text-[15px] font-bold text-foreground">{title}</p>
        <div className="flex min-w-0 items-center gap-2">
          <AuthorAvatar name={e.author.name} url={e.author.avatar_url} className="h-7 w-7" />
          <div className="min-w-0 text-[13px] leading-tight">
            <p className="truncate font-semibold text-foreground">{e.author.name}</p>
            {e.instagram_handle ? (
              <InstagramHandle handle={e.instagram_handle} className="block" />
            ) : null}
          </div>
        </div>
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <LikeButton entry={e} votingOpen={votingOpen} />
          {e.counted_comments_count !== null ? (
            <span className="inline-flex items-center gap-1 text-[14px] text-muted-foreground">
              <MessageCircle className="h-4 w-4" aria-hidden />
              <span aria-hidden>{formatNumberIn(lang, e.counted_comments_count)}</span>
              <span className="sr-only">
                {t.gallery.comments.replace("{count}", String(e.counted_comments_count))}
              </span>
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}
