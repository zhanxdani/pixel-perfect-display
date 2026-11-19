import { CircleCheck, Flag, Star } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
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
import { count, formatDateIn, formatRatingIn, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  SHOP_REPORT_REASONS,
  SHOP_REVIEW_MAX,
  SHOP_REVIEW_MIN,
  shopErrorMessage,
  useReportShopReview,
  useSubmitShopReview,
  useUpdateShopReview,
  type ShopReportReason,
  type ShopReview,
} from "@/lib/shop";
import { cn } from "@/lib/utils";

/*
 * The rating of a shop in «Всё для туристов» (docs/shop.md, «Рейтинг и
 * отзывы»): «★ 4,8» on cards and pages («Новый продавец» while there are no
 * reviews), the reviews with the shop's answers, the window where a traveller
 * rates the shop after «Выдано», and a report on a review — like a tour's.
 */

const REVIEW_UNIT = {
  ru: ["отзыв", "отзыва", "отзывов"],
  en: ["review", "reviews"],
  ky: "пикир",
} as const;

/** «★ 4,8» with «(12)» or «· 12 отзывов»; «Новый продавец» for a shop nobody rated yet. */
export function ShopRating({
  rating,
  reviews,
  words = false,
  className,
}: {
  rating: number | null | undefined;
  reviews: number | null | undefined;
  /** «· 12 отзывов» instead of «(12)». */
  words?: boolean;
  className?: string;
}) {
  const lang = useLang();
  const t = useT().shop.reviews;
  const n = Number(reviews ?? 0);
  if (n <= 0) {
    return (
      <span data-testid="shop-rating" className={className}>
        {t.newSeller}
      </span>
    );
  }
  const value = formatRatingIn(lang, Number(rating ?? 0));
  return (
    <span
      data-testid="shop-rating"
      className={cn("inline-flex items-center gap-1", className)}
      aria-label={t.ratingAria.replace("{rating}", value)}
    >
      <Star className="h-[1em] w-[1em] shrink-0 fill-rating text-rating" aria-hidden />
      <span className="font-semibold text-foreground">{value}</span>
      <span>{words ? `· ${count(lang, n, REVIEW_UNIT)}` : `(${n})`}</span>
    </span>
  );
}

/** One review: the stars, who and when, the thing, the text, the shop's answer. */
export function ShopReviewCard({
  review: r,
  action,
  children,
}: {
  review: ShopReview;
  /** A button by the date: «Пожаловаться». */
  action?: ReactNode;
  /** Under the review: the shop's «Ответить». */
  children?: ReactNode;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.shop.reviews;
  return (
    <article
      data-testid="shop-review"
      className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Stars value={r.rating} />
          <span className="text-[15px] font-semibold text-foreground">
            {r.author || t.anonymous}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <time dateTime={r.created_at} className="text-[14px] text-muted-foreground">
            {formatDateIn(lang, r.created_at)}
          </time>
          {action}
        </div>
      </header>
      <p className="mt-2 text-[13px] text-muted-foreground">
        {t.about.replace("{title}", r.item_title)}
      </p>
      {r.text ? (
        <p
          lang={r.lang}
          dir="auto"
          className="mt-3 wrap-anywhere whitespace-pre-line text-[15px] text-foreground"
        >
          {r.text}
        </p>
      ) : null}
      {r.reply ? (
        <div className="mt-4 rounded-[12px] bg-secondary px-4 py-3" data-testid="shop-review-reply">
          <p className="text-[13px] font-semibold text-primary">{t.reply}</p>
          <p
            dir="auto"
            className="mt-1 wrap-anywhere whitespace-pre-line text-[15px] text-foreground"
          >
            {r.reply}
          </p>
        </div>
      ) : null}
      {children}
    </article>
  );
}

/** «Пожаловаться» by a review: a flag that fills once the report is sent. */
export function ShopReportButton({
  reported,
  onClick,
}: {
  reported: boolean;
  onClick: () => void;
}) {
  const t = useT().shop.reviews;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={reported}
      aria-label={reported ? t.reported : t.report}
      title={reported ? t.reported : t.report}
      className="flex h-10 w-10 items-center justify-center rounded-[8px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-destructive disabled:text-destructive/60"
    >
      <Flag className={reported ? "h-4 w-4 fill-current" : "h-4 w-4"} />
    </button>
  );
}

/**
 * The reviews of a shop on its page: the rating, the list, and — for a
 * signed-in visitor — a report on a review.
 */
export function ShopSellerReviews({
  rating,
  total,
  reviews,
}: {
  rating: number | null | undefined;
  /** How many reviews the shop has: the list holds the newest hundred. */
  total: number | null | undefined;
  reviews: ShopReview[];
}) {
  const t = useT().shop.reviews;
  const { user } = useAuth();
  const [reporting, setReporting] = useState<string | null>(null);
  /** Reported in this visit: the flag stays filled. */
  const [reported, setReported] = useState<ReadonlySet<string>>(new Set());
  return (
    <section className="mt-10" aria-labelledby="shop-reviews-title" data-testid="shop-reviews">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 id="shop-reviews-title" className="h2-display text-foreground">
          {t.title}
        </h2>
        <ShopRating
          rating={rating}
          reviews={total ?? reviews.length}
          words
          className="text-[17px] text-muted-foreground"
        />
      </div>
      <div className="mt-6">
        {reviews.length ? (
          <ul className="flex flex-col gap-4">
            {reviews.map((r) => (
              <li key={r.id}>
                <ShopReviewCard
                  review={r}
                  action={
                    user ? (
                      <ShopReportButton
                        reported={reported.has(r.id)}
                        onClick={() => setReporting(r.id)}
                      />
                    ) : null
                  }
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-8 text-[16px] text-muted-foreground">
            {t.empty}
          </p>
        )}
      </div>
      <ShopReportDialog
        reviewId={reporting}
        onClose={() => setReporting(null)}
        onSent={(id) => setReported((s) => new Set(s).add(id))}
      />
    </section>
  );
}

const textareaClass =
  "w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";

export type ShopReviewTarget =
  { mode: "create"; request: string } | { mode: "edit"; id: string; rating: number; text: string };

/** A traveller rates the shop: stars, and a text if they wish. */
export function ShopReviewDialog({
  open,
  onOpenChange,
  target,
  about,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: ShopReviewTarget;
  /** «Спальник −10° · Перевал». */
  about: string;
}) {
  const lang = useLang();
  const t = useT().shop.reviews;
  const create = useSubmitShopReview();
  const update = useUpdateShopReview();
  const initialRating = target.mode === "edit" ? target.rating : 0;
  const initialText = target.mode === "edit" ? target.text : "";
  const [rating, setRating] = useState(initialRating);
  const [text, setText] = useState(initialText);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  // What was done: once a review is sent, the request has one, and the target
  // turns into «edit» while the thanks are still on the screen.
  const [done, setDone] = useState<ShopReviewTarget["mode"] | null>(null);

  useEffect(() => {
    if (!open) return;
    setRating(initialRating);
    setText(initialText);
    setError(null);
    setTouched(false);
    setDone(null);
    // Reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const length = text.trim().length;
  // No text at all is fine; a text must be a real one.
  const textOk = length === 0 || (length >= SHOP_REVIEW_MIN && length <= SHOP_REVIEW_MAX);
  const pending = create.isPending || update.isPending;
  const range = (s: string) =>
    s.replace("{min}", String(SHOP_REVIEW_MIN)).replace("{max}", String(SHOP_REVIEW_MAX));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setError(null);
    if (!rating) return setError(t.ratingRequired);
    if (!textOk) return setError(range(t.textRange));
    try {
      if (target.mode === "create") {
        await create.mutateAsync({ request: target.request, rating, text, lang });
      } else {
        await update.mutateAsync({ id: target.id, rating, text });
      }
      setDone(target.mode);
    } catch (err) {
      // Shown in the dialog itself: a toast over it could not be dismissed.
      setError(shopErrorMessage(err, lang));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !pending && onOpenChange(v)}>
      <DialogContent className="max-h-[92dvh] max-w-[520px] overflow-y-auto rounded-[16px]">
        {done ? (
          <div className="flex flex-col items-center gap-4 py-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-success/12 text-success">
              <CircleCheck className="h-7 w-7" />
            </span>
            <DialogHeader className="items-center space-y-2 text-center">
              <DialogTitle className="text-[22px]">
                {done === "create" ? t.thanks : t.saved}
              </DialogTitle>
              <DialogDescription className={done === "create" ? "text-[15px]" : "sr-only"}>
                {done === "create" ? t.thanksText : t.saved}
              </DialogDescription>
            </DialogHeader>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="mt-2 inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              {t.close}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            <DialogHeader className="text-left">
              <DialogTitle className="text-[20px]">
                {target.mode === "create" ? t.dialogTitle : t.editTitle}
              </DialogTitle>
              <DialogDescription className="text-[15px]">{about}</DialogDescription>
            </DialogHeader>

            <StarRatingInput
              value={rating}
              onChange={(v) => {
                setRating(v);
                setError(null);
              }}
              invalid={touched && !rating}
            />

            <label className="flex flex-col gap-2">
              <span className="text-[15px] font-semibold text-foreground">{t.text}</span>
              <textarea
                rows={5}
                maxLength={SHOP_REVIEW_MAX}
                value={text}
                placeholder={t.textPlaceholder}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(null);
                }}
                aria-invalid={touched && !textOk}
                className={textareaClass}
              />
              <span className="flex justify-between gap-3 text-[13px]">
                <span className="text-muted-foreground">{range(t.textOptional)}</span>
                <span className={cn(textOk ? "text-muted-foreground" : "text-destructive")}>
                  {length} / {SHOP_REVIEW_MAX}
                </span>
              </span>
            </label>

            {error ? <FormAlert>{error}</FormAlert> : null}
            <SubmitButton loading={pending}>
              {target.mode === "create" ? t.submit : t.save}
            </SubmitButton>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A report on a review: a reason, and a comment («other» needs one). */
export function ShopReportDialog({
  reviewId,
  onClose,
  onSent,
}: {
  reviewId: string | null;
  onClose: () => void;
  onSent?: (id: string) => void;
}) {
  const lang = useLang();
  const t = useT().shop.reviews;
  const report = useReportShopReview();
  const [reason, setReason] = useState<ShopReportReason | null>(null);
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
      onSent?.(reviewId);
      setDone(true);
    } catch (err) {
      setError(shopErrorMessage(err, lang));
    }
  };

  return (
    <Dialog open={!!reviewId} onOpenChange={(v) => !v && !report.isPending && onClose()}>
      <DialogContent className="max-w-[440px] rounded-[16px]">
        {done ? (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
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
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <DialogHeader className="text-left">
              <DialogTitle className="text-[20px]">{t.reportTitle}</DialogTitle>
              <DialogDescription className="text-[15px]">{t.reportText}</DialogDescription>
            </DialogHeader>
            <div role="radiogroup" className="flex flex-col gap-2">
              {SHOP_REPORT_REASONS.map((r) => (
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
            <SubmitButton loading={report.isPending}>{t.reportSubmit}</SubmitButton>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
