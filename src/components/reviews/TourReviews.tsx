import { Flag, Star } from "lucide-react";
import { useState } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import { Stars } from "@/components/organizer/ReviewCard";
import { ReportDialog } from "@/components/reviews/ReportDialog";
import { count, formatDateIn, LOCALES, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useMyReportedReviewIds, useTourReviews, type PublicReview } from "@/lib/reviews";
import { useReviewLeagues, useXpOn } from "@/lib/xp";
import { PersonAvatar } from "@/components/social/SocialBits";
import { LeagueFrameIf } from "@/components/xp/LeagueFrameIf";

const REVIEW_UNIT = {
  ru: ["отзыв", "отзыва", "отзывов"],
  en: ["review", "reviews"],
  ky: "пикир",
} as const;

/** Published reviews of a tour; signed-in visitors can report a review. */
export function TourReviews({
  tourId,
  initial,
}: {
  tourId: string;
  initial?: PublicReview[] | undefined;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.reviews;
  const { user } = useAuth();
  const reviews = useTourReviews(tourId, initial);
  const reported = useMyReportedReviewIds();
  const [reporting, setReporting] = useState<string | null>(null);

  const list = reviews.data ?? [];
  // The authors' leagues (docs/xp.md; flag «battle»): one request for the list.
  const leagues = useReviewLeagues(list.map((r) => r.id));
  // With the flag «battle» every review has the author's initial; the frame comes on it when the league is known.
  const xpOn = useXpOn();
  const avg = list.length ? list.reduce((s, r) => s + r.rating, 0) / list.length : 0;

  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 className="h2-display text-foreground">{t.sectionTitle}</h2>
        {list.length > 0 ? (
          <span className="inline-flex items-center gap-1.5 text-[17px] font-semibold text-foreground">
            <Star className="h-5 w-5 fill-rating text-rating" />
            {avg.toLocaleString(LOCALES[lang], {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}
            <span className="font-normal text-muted-foreground">
              · {count(lang, list.length, REVIEW_UNIT)}
            </span>
          </span>
        ) : null}
      </div>

      <div className="mt-5">
        {reviews.isPending ? (
          <ListSkeleton count={2} thumb={false} />
        ) : reviews.isError ? (
          <ErrorBlock onRetry={() => void reviews.refetch()} />
        ) : list.length === 0 ? (
          <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-6 text-[15px] text-muted-foreground">
            {t.sectionEmpty}
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {list.map((r) => {
              const alreadyReported = reported.data?.has(r.id) ?? false;
              return (
                <li key={r.id}>
                  <article className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
                    <header className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        {xpOn ? (
                          <LeagueFrameIf league={leagues[r.id]} size={32}>
                            <PersonAvatar
                              person={{ name: r.author_name || t.anonymous }}
                              className="h-8 w-8 shrink-0"
                              textClassName="text-[11px]"
                              oneLetter
                            />
                          </LeagueFrameIf>
                        ) : null}
                        <Stars value={r.rating} />
                        <span className="text-[15px] font-semibold text-foreground">
                          {r.author_name || t.anonymous}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <time dateTime={r.created_at} className="text-[14px] text-muted-foreground">
                          {formatDateIn(lang, r.created_at)}
                        </time>
                        {user ? (
                          <button
                            type="button"
                            onClick={() => setReporting(r.id)}
                            disabled={alreadyReported}
                            aria-label={alreadyReported ? t.reported : t.report}
                            title={alreadyReported ? t.reported : t.report}
                            className="flex h-10 w-10 items-center justify-center rounded-[8px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-destructive disabled:text-destructive/60"
                          >
                            <Flag
                              className={alreadyReported ? "h-4 w-4 fill-current" : "h-4 w-4"}
                            />
                          </button>
                        ) : null}
                      </div>
                    </header>
                    {r.text ? (
                      <p
                        lang={r.language}
                        // Arabic and Hebrew reviews (Umrah tours) read right to left.
                        dir="auto"
                        className="mt-3 wrap-anywhere whitespace-pre-line text-[15px] text-foreground"
                      >
                        {r.text}
                      </p>
                    ) : null}
                    {/* Reviews are never translated: say so when the page is in another language. */}
                    {r.text && r.language && r.language !== lang ? (
                      <p className="mt-2 text-[13px] text-muted-foreground">
                        {t.inLanguage.replace("{lang}", dict.langNames[r.language])}
                      </p>
                    ) : null}
                    {r.organizer_reply ? (
                      <div className="mt-4 rounded-[12px] bg-secondary px-4 py-3">
                        <p className="text-[13px] font-semibold text-primary">{t.reply}</p>
                        <p
                          dir="auto"
                          className="mt-1 wrap-anywhere whitespace-pre-line text-[15px] text-foreground"
                        >
                          {r.organizer_reply}
                        </p>
                      </div>
                    ) : null}
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <ReportDialog reviewId={reporting} onClose={() => setReporting(null)} />
    </section>
  );
}
