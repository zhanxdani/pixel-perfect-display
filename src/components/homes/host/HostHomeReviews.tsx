import { Loader2, MessageSquareText, Star } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/auth/AuthForm";
import { panelClass, textareaClass } from "@/components/homes/host/styles";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import ru from "@/i18n/ru";
import { formatBookingDate } from "@/lib/booking";
import {
  HOME_LIMITS,
  homeErrorMessage,
  nightsRu,
  useHostHomeReviews,
  useReplyHomeReview,
  type HostHomeReview,
} from "@/lib/homes";
import { cn } from "@/lib/utils";

const t = ru.hostHomes.reviews;
const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

/**
 * «Отзывы» → «Дома» (/organizer/reviews?tab=homes, docs/nomad-homes.md,
 * «Отзывы»): the guests' reviews of the host's homes; the host answers each
 * once.
 */
export function HostHomeReviews() {
  const reviews = useHostHomeReviews(true);
  if (reviews.isPending) return <ListSkeleton thumb={false} />;
  if (reviews.isError) return <ErrorBlock onRetry={() => void reviews.refetch()} />;
  if (reviews.data.length === 0) {
    return (
      <div className={cn(panelClass, "flex flex-col items-start gap-4")}>
        <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
          <MessageSquareText className="h-6 w-6" aria-hidden />
        </span>
        <div>
          <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
          <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
        </div>
      </div>
    );
  }
  return (
    <ul className="flex flex-col gap-4" data-testid="home-reviews">
      {reviews.data.map((r) => (
        <li key={r.id}>
          <ReviewCard review={r} />
        </li>
      ))}
    </ul>
  );
}

function ReviewCard({ review: r }: { review: HostHomeReview }) {
  const reply = useReplyHomeReview();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const send = () => {
    setError(null);
    const value = text.trim();
    if (!value) {
      setError(ru.hostHomes.errors.homes_invalid_reply);
      return;
    }
    reply.mutate(
      { id: r.id, reply: value },
      {
        onSuccess: () => {
          setOpen(false);
          toast.success(t.replySent);
        },
        onError: (err) => setError(homeErrorMessage(err)),
      },
    );
  };

  return (
    <article
      data-testid="home-review"
      className={cn(
        panelClass,
        "flex flex-col gap-3 md:p-6",
        r.status === "hidden" && "opacity-70",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[16px] font-bold text-foreground">{r.author}</span>
          <span className="inline-flex items-center gap-0.5" aria-label={`${r.rating} / 5`}>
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
        <span className="text-[13px] text-muted-foreground">
          {dateFormat.format(new Date(r.created_at))}
        </span>
      </div>
      <p className="text-[14px] text-muted-foreground">
        {r.home_title} ·{" "}
        {t.stay
          .replace("{date}", formatBookingDate(r.check_in))
          .replace("{nights}", nightsRu(r.nights))}
      </p>
      {r.status === "hidden" ? (
        <p className="text-[13px] font-semibold text-destructive">{t.hidden}</p>
      ) : null}
      <p className="whitespace-pre-line text-[15px] text-foreground">
        {r.text ?? <span className="text-muted-foreground">{t.noText}</span>}
      </p>

      {r.reply ? (
        <div className="rounded-[12px] bg-secondary px-4 py-3">
          <p className="text-[13px] font-semibold text-muted-foreground">{t.yourReply}</p>
          <p className="mt-1 whitespace-pre-line text-[15px] text-foreground">{r.reply}</p>
        </div>
      ) : open ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={`reply-${r.id}`} className="text-[15px] font-semibold text-foreground">
            {t.replyLabel}
          </label>
          <textarea
            id={`reply-${r.id}`}
            rows={3}
            autoFocus
            value={text}
            maxLength={HOME_LIMITS.replyMax}
            placeholder={t.replyPlaceholder}
            className={textareaClass}
            onChange={(e) => setText(e.target.value)}
          />
          {error ? <FormAlert>{error}</FormAlert> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={send}
              disabled={reply.isPending}
              className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {reply.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {t.replySend}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="inline-flex h-10 items-center rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground hover:bg-secondary"
            >
              {t.replyCancel}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="self-start text-[14px] font-semibold text-primary hover:underline"
        >
          {t.reply}
        </button>
      )}
    </article>
  );
}
