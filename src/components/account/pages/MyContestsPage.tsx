import { Link } from "@tanstack/react-router";
import { Award, Heart, Trophy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { SectionTitle } from "@/components/account/EmptyState";
import { ContestImage, EntryStatusBadge, entryPhoto } from "@/components/contests/ContestBits";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { contestErrorMessage, useMyContestEntries, useWithdrawEntry } from "@/lib/contests";
import type { MyContestEntry } from "@/types/contests";
import { formatDateIn, useLang, useT } from "@/i18n";

/** Withdrawing is open while the entry is in play and voting has not closed. */
function canWithdraw(e: MyContestEntry) {
  return (
    (e.status === "pending" || e.status === "approved") &&
    !["judging", "finished", "cancelled"].includes(e.contest.status) &&
    (!e.contest.voting_close_at || Date.now() < new Date(e.contest.voting_close_at).getTime())
  );
}

/** «Мои конкурсы» / My contests: /account/contests and /en/account/contests. */
export function MyContestsPage() {
  const lang = useLang();
  const t = useT().contests.cabinet;
  const entries = useMyContestEntries(lang);
  const withdraw = useWithdrawEntry();
  const [confirm, setConfirm] = useState<MyContestEntry | null>(null);

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        {entries.isPending ? (
          <ListSkeleton />
        ) : entries.isError ? (
          <ErrorBlock onRetry={() => void entries.refetch()} />
        ) : (entries.data ?? []).length === 0 ? (
          <div className="flex flex-col items-start gap-5 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
            <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
              <Trophy className="h-6 w-6" />
            </span>
            <div>
              <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
              <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
            </div>
            <Link
              to={lang === "en" ? "/en/contests" : "/contests"}
              className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              {t.toContests}
            </Link>
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {entries.data!.map((e) => (
              <li key={e.id}>
                <MyEntry entry={e} onWithdraw={() => setConfirm(e)} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent className="rounded-[16px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{t.withdrawTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.withdrawText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-[12px]">{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-[12px] bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (!confirm) return;
                withdraw.mutate(confirm.id, {
                  onSuccess: () => toast(t.withdrawn),
                  onError: (err) => toast(contestErrorMessage(err, lang)),
                });
              }}
            >
              {t.withdrawConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function MyEntry({ entry: e, onWithdraw }: { entry: MyContestEntry; onWithdraw: () => void }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.contests.cabinet;
  const visible = e.status === "approved";
  return (
    <article className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:flex-row">
      <div className="aspect-[4/5] w-28 shrink-0 overflow-hidden rounded-[12px] bg-muted">
        <ContestImage
          url={entryPhoto(e)}
          alt={e.title ?? dict.contests.gallery.untitled}
          sizes="112px"
          widths={[240, 480]}
          className="h-full w-full"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {visible ? (
              <Link
                to={
                  lang === "en"
                    ? "/en/contests/$slug/entries/$entryId"
                    : "/contests/$slug/entries/$entryId"
                }
                params={{ slug: e.contest.slug, entryId: e.id }}
                className="text-[17px] font-bold text-foreground hover:text-primary"
              >
                {e.title || dict.contests.gallery.untitled}
              </Link>
            ) : (
              <span className="text-[17px] font-bold text-foreground">
                {e.title || dict.contests.gallery.untitled}
              </span>
            )}
            <Link
              to={lang === "en" ? "/en/contests/$slug" : "/contests/$slug"}
              params={{ slug: e.contest.slug }}
              className="mt-0.5 block text-[15px] text-muted-foreground hover:text-primary"
            >
              {e.contest.title}
            </Link>
          </div>
          <time dateTime={e.created_at} className="text-[14px] text-muted-foreground">
            {formatDateIn(lang, e.created_at)}
          </time>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EntryStatusBadge status={e.status} />
          {e.place ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-rating/15 px-2.5 py-0.5 text-[13px] font-semibold text-foreground">
              <Trophy className="h-3.5 w-3.5 text-rating" />
              {t.place.replace("{n}", String(e.place))}
            </span>
          ) : null}
          {e.is_audience_award ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-[13px] font-semibold text-primary">
              <Award className="h-3.5 w-3.5" />
              {dict.contests.winners.audience}
            </span>
          ) : null}
        </div>
        {e.rejection_reason && (e.status === "rejected" || e.status === "disqualified") ? (
          <p className="rounded-[12px] bg-destructive/5 px-4 py-3 text-[15px] text-destructive">
            {t.reason.replace("{reason}", e.rejection_reason)}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-muted-foreground">
          {e.likes_count != null ? (
            <span className="inline-flex items-center gap-1">
              <Heart className="h-4 w-4" />
              {t.likes.replace("{count}", String(e.likes_count))}
            </span>
          ) : null}
          {e.score != null ? (
            <span>{t.score.replace("{score}", String(Math.round(e.score * 10) / 10))}</span>
          ) : null}
        </div>
        {canWithdraw(e) ? (
          <button
            type="button"
            onClick={onWithdraw}
            className="inline-flex h-10 w-fit items-center rounded-[10px] border border-border bg-card px-3 text-[14px] font-semibold text-destructive transition-colors duration-150 hover:bg-destructive/5"
          >
            {t.withdraw}
          </button>
        ) : null}
      </div>
    </article>
  );
}
