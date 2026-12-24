import { Loader2, MessageSquareText, Star } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/auth/AuthForm";
import { EmptyPanel } from "@/components/hotels/cabinet/fields";
import { nightsRu } from "@/components/hotels/cabinet/words";
import { HotelReviewReport } from "@/components/hotels/HotelReviewReport";
import {
  panelClass,
  primaryButtonClass,
  secondaryButtonClass,
  textareaClass,
} from "@/components/hotels/styles";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import { formatBookingDate } from "@/lib/booking";
import {
  HOTEL_LIMITS,
  hotelErrorMessage,
  useHostHotelReviews,
  useReplyHotelReview,
  type HostHotelReview,
} from "@/lib/hotelCabinet";
import { cn } from "@/lib/utils";

const t = staffTexts.hotelCabinet.reviews;
const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** «Отзывы» (docs/hotels-plan.md, О3): the owner answers each review once. */
export function HotelReviews({ canReply }: { canReply: boolean }) {
  const reviews = useHostHotelReviews(true);
  if (reviews.isPending) return <ListSkeleton thumb={false} />;
  if (!reviews.data) return <ErrorBlock onRetry={() => void reviews.refetch()} />;
  if (!reviews.data.length)
    return <EmptyPanel icon={MessageSquareText} title={t.emptyTitle} text={t.emptyText} />;
  return (
    <ul className="flex flex-col gap-4">
      {reviews.data.map((r) => (
        <li key={r.id}>
          <ReviewCard review={r} canReply={canReply} />
        </li>
      ))}
    </ul>
  );
}

function ReviewCard({ review: r, canReply }: { review: HostHotelReview; canReply: boolean }) {
  const reply = useReplyHotelReview();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = () => {
    const value = text.trim();
    setError(value ? null : t.replyRequired);
    if (!value) return;
    reply.mutate(
      { id: r.id, reply: value },
      {
        onSuccess: () => {
          setOpen(false);
          toast.success(t.sent);
        },
        onError: (e) => setError(hotelErrorMessage(e)),
      },
    );
  };

  return (
    <article
      data-testid="hotel-review"
      className={cn(panelClass, "flex flex-col gap-3", r.status === "hidden" && "opacity-70")}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="break-words text-[16px] font-bold text-foreground">{r.author}</span>
          <span
            role="img"
            className="inline-flex items-center gap-0.5"
            aria-label={`${r.rating} / 5`}
          >
            {[1, 2, 3, 4, 5].map((n) => (
              <Star
                key={n}
                aria-hidden
                className={cn(
                  "h-4 w-4",
                  n <= r.rating ? "fill-rating text-rating" : "text-muted-foreground/40",
                )}
              />
            ))}
          </span>
        </div>
        <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
          {dateFormat.format(new Date(r.created_at))}
          {r.status === "published" ? <HotelReviewReport reviewId={r.id} /> : null}
        </span>
      </div>
      <p className="break-words text-[14px] text-muted-foreground">
        {r.hotel_title} · {r.unit_title} · {formatBookingDate(r.check_in)}, {nightsRu(r.nights)}
      </p>
      {r.status === "hidden" ? (
        <p className="text-[13px] font-semibold text-destructive">{t.hidden}</p>
      ) : null}
      <p
        className={cn(
          "whitespace-pre-line break-words text-[15px]",
          r.text ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {r.text ?? t.noText}
      </p>

      {r.reply ? (
        <div className="rounded-[12px] bg-secondary px-4 py-3">
          <p className="text-[13px] font-semibold text-muted-foreground">{t.yourReply}</p>
          <p className="mt-1 whitespace-pre-line break-words text-[15px] text-foreground">
            {r.reply}
          </p>
        </div>
      ) : !canReply ? null : open ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`reply-${r.id}`} className="text-[15px] font-semibold text-foreground">
            {t.replyLabel}
          </label>
          <textarea
            id={`reply-${r.id}`}
            rows={3}
            autoFocus
            value={text}
            maxLength={HOTEL_LIMITS.replyMax}
            placeholder={t.replyPlaceholder}
            className={textareaClass}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-[14px] text-muted-foreground">{t.replyHint}</p>
          {error ? <FormAlert>{error}</FormAlert> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={send}
              disabled={reply.isPending}
              className={primaryButtonClass}
            >
              {reply.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {t.send}
            </button>
            <button type="button" onClick={() => setOpen(false)} className={secondaryButtonClass}>
              {t.cancel}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex min-h-11 items-center self-start text-[15px] font-semibold text-primary hover:underline lg:min-h-0"
        >
          {t.reply}
        </button>
      )}
    </article>
  );
}
