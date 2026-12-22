import { CircleCheck, Flag } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { Stars } from "@/components/organizer/ReviewCard";
import { StarRatingInput } from "@/components/reviews/StarRatingInput";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { count, formatDateIn, formatRatingIn, UNITS, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  guestHomeErrorMessage,
  HOME_REPORT_REASONS,
  homeReviewTextValid,
  useReportHomeReview,
  useSubmitHomeReview,
  useUpdateHomeReview,
  type HomeReportReason,
  type HomeReviewPublic,
  type NomadHome,
} from "@/lib/nomadHomes";
import { monthLabel } from "@/lib/social";
import { cn } from "@/lib/utils";

/*
 * Reviews of a home (docs/nomad-homes.md, «Отзывы»): on its page with the
 * host's replies and «Пожаловаться»; the guest writes one in «Мои поездки»
 * after the stay (HomeReviewDialog).
 */

const SHOWN = 5;

export function HomeReviews({ home }: { home: NomadHome }) {
  const lang = useLang();
  const t = useT().homes.reviews;
  const { user } = useAuth();
  const [all, setAll] = useState(false);
  const [reporting, setReporting] = useState<string | null>(null);
  const [reported, setReported] = useState<Set<string>>(() => new Set());
  const reviews = all ? home.reviews : home.reviews.slice(0, SHOWN);
  return (
    <section data-testid="home-reviews">
      <h2 className="flex flex-wrap items-baseline gap-x-3 text-[20px] font-bold text-foreground">
        {t.title}
        {home.rating_count > 0 && home.rating_avg != null ? (
          <span className="text-[16px] font-semibold text-muted-foreground">
            ★ {formatRatingIn(lang, home.rating_avg)} ·{" "}
            {count(lang, home.rating_count, UNITS.review)}
          </span>
        ) : null}
      </h2>
      {home.reviews.length === 0 ? (
        <p className="mt-3 text-[15px] text-muted-foreground">{t.none}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-4">
          {reviews.map((r) => (
            <li key={r.id}>
              <HomeReviewCard
                review={r}
                // The host replies in the cabinet; others may report a review.
                onReport={user && !home.own ? () => setReporting(r.id) : undefined}
                reported={reported.has(r.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {!all && home.reviews.length > SHOWN ? (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-4 inline-flex h-11 items-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground hover:bg-secondary"
        >
          {t.more}
        </button>
      ) : null}
      <HomeReportDialog
        reviewId={reporting}
        onClose={() => setReporting(null)}
        onSent={(id) => setReported((s) => new Set(s).add(id))}
      />
    </section>
  );
}

function HomeReviewCard({
  review: r,
  onReport,
  reported,
}: {
  review: HomeReviewPublic;
  onReport?: (() => void) | undefined;
  reported: boolean;
}) {
  const lang = useLang();
  const t = useT().homes.reviews;
  return (
    <article
      data-testid="home-review"
      className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Stars value={r.rating} />
          <span className="text-[15px] font-semibold text-foreground">{r.author}</span>
        </div>
        <div className="flex items-center gap-2">
          <time dateTime={r.created_at} className="text-[14px] text-muted-foreground">
            {formatDateIn(lang, r.created_at)}
          </time>
          {onReport ? (
            <button
              type="button"
              onClick={onReport}
              disabled={reported}
              aria-label={reported ? t.reported : t.report}
              title={reported ? t.reported : t.report}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-60"
            >
              <Flag className={cn("h-4 w-4", reported && "fill-current")} />
            </button>
          ) : null}
        </div>
      </header>
      <p className="mt-1.5 text-[13px] text-muted-foreground">
        {t.stay
          .replace("{nights}", count(lang, r.nights, UNITS.night))
          .replace("{month}", monthLabel(r.stay_month, lang))}
      </p>
      {r.text ? (
        <p
          dir="auto"
          className="mt-3 wrap-anywhere whitespace-pre-line text-[15px] text-foreground"
        >
          {r.text}
        </p>
      ) : null}
      {r.reply ? (
        <div className="mt-4 rounded-[12px] bg-secondary px-4 py-3" data-testid="home-review-reply">
          <p className="text-[13px] font-semibold text-primary">{t.reply}</p>
          <p
            dir="auto"
            className="mt-1 wrap-anywhere whitespace-pre-line text-[15px] text-foreground"
          >
            {r.reply}
          </p>
        </div>
      ) : null}
    </article>
  );
}

const textareaClass =
  "w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";

function HomeReportDialog({
  reviewId,
  onClose,
  onSent,
}: {
  reviewId: string | null;
  onClose: () => void;
  onSent: (id: string) => void;
}) {
  const lang = useLang();
  const t = useT().homes.reviews;
  const report = useReportHomeReview();
  const [reason, setReason] = useState<HomeReportReason | null>(null);
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!reviewId) return;
    setReason(null);
    setComment("");
    setError(null);
    setDone(false);
  }, [reviewId]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewId) return;
    setError(null);
    if (!reason) return setError(t.reportReasonRequired);
    if (reason === "other" && !comment.trim()) return setError(t.reportCommentRequired);
    try {
      await report.mutateAsync({ id: reviewId, reason, comment });
      onSent(reviewId);
      setDone(true);
    } catch (err) {
      setError(guestHomeErrorMessage(err, lang));
    }
  };

  return (
    <Dialog open={!!reviewId} onOpenChange={(v) => !v && !report.isPending && onClose()}>
      <DialogContent className="max-w-[440px] rounded-[16px]">
        {done ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center" role="status">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-success/12 text-success">
              <CircleCheck className="h-6 w-6" />
            </span>
            <DialogHeader className="items-center text-center">
              <DialogTitle className="text-[20px]">{t.reportThanks}</DialogTitle>
              <DialogDescription className="sr-only">{t.reportThanks}</DialogDescription>
            </DialogHeader>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground"
            >
              {t.close}
            </button>
          </div>
        ) : (
          <form
            onSubmit={submit}
            noValidate
            className="flex flex-col gap-4"
            data-testid="home-report-form"
          >
            <DialogHeader className="text-left">
              <DialogTitle className="text-[20px]">{t.reportTitle}</DialogTitle>
              <DialogDescription className="text-[15px]">{t.reportText}</DialogDescription>
            </DialogHeader>
            <div role="radiogroup" aria-label={t.reportTitle} className="flex flex-col gap-2">
              {HOME_REPORT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  role="radio"
                  aria-checked={reason === r}
                  onClick={() => setReason(r)}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-[12px] border px-4 py-2 text-left text-[15px] transition-colors duration-150",
                    reason === r
                      ? "border-primary bg-secondary font-semibold text-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary/50",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
                      reason === r ? "border-primary" : "border-input",
                    )}
                  >
                    {reason === r ? <span className="h-2 w-2 rounded-full bg-primary" /> : null}
                  </span>
                  {t.reportReasons[r]}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">{t.reportComment}</span>
              <textarea
                rows={3}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className={textareaClass}
              />
            </label>
            {error ? <FormAlert>{error}</FormAlert> : null}
            <SubmitButton loading={report.isPending}>{t.reportSend}</SubmitButton>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What the guest's dialog does: a new review of a stay, or a change to one. */
export type HomeReviewTarget =
  { mode: "create"; request: string } | { mode: "edit"; id: string; rating: number; text: string };

/** «Отзыв о доме» from «Мои поездки»: the stars and an optional text. */
export function HomeReviewDialog({
  open,
  onOpenChange,
  target,
  about,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: HomeReviewTarget;
  /** The home's title. */
  about: string;
}) {
  const lang = useLang();
  const t = useT().homes.reviewDialog;
  const create = useSubmitHomeReview();
  const update = useUpdateHomeReview();
  const initialRating = target.mode === "edit" ? target.rating : 0;
  const initialText = target.mode === "edit" ? target.text : "";
  const [rating, setRating] = useState(initialRating);
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRating(initialRating);
    setText(initialText);
    setError(null);
    setTouched(false);
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pending = create.isPending || update.isPending;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (!rating) return setError(t.ratingRequired);
    if (!homeReviewTextValid(text)) return setError(t.textLength);
    try {
      if (target.mode === "create") {
        await create.mutateAsync({ request: target.request, rating, text, lang });
        toast.success(t.sent);
      } else {
        await update.mutateAsync({ id: target.id, rating, text });
        toast.success(t.saved);
      }
      onOpenChange(false);
    } catch (err) {
      // Shown in the dialog itself: a toast over it could not be dismissed.
      setError(guestHomeErrorMessage(err, lang));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="max-w-[480px] rounded-[16px]">
        <form
          onSubmit={submit}
          noValidate
          className="flex flex-col gap-4"
          data-testid="home-review-form"
        >
          <DialogHeader className="text-left">
            <DialogTitle className="text-[20px]">
              {target.mode === "edit" ? t.editTitle : t.title}
            </DialogTitle>
            <DialogDescription className="text-[15px]">{about}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">{t.rating}</span>
            <StarRatingInput value={rating} onChange={setRating} invalid={touched && !rating} />
          </div>
          <label className="flex flex-col gap-2">
            <span className="text-[15px] font-semibold text-foreground">{t.text}</span>
            <textarea
              rows={5}
              maxLength={2000}
              value={text}
              placeholder={t.placeholder}
              aria-invalid={touched && !homeReviewTextValid(text)}
              onChange={(e) => setText(e.target.value)}
              className={textareaClass}
            />
            <span className="text-[13px] text-muted-foreground">{t.hint}</span>
          </label>
          {error ? <FormAlert>{error}</FormAlert> : null}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={pending}
              className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground hover:bg-secondary"
            >
              {t.cancel}
            </button>
            <SubmitButton loading={pending}>
              {target.mode === "edit" ? t.save : t.send}
            </SubmitButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
