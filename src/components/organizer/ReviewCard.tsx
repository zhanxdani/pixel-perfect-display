import { Reply, Star } from "lucide-react";
import { useState } from "react";
import { ReplyForm } from "@/components/reviews/ReplyForm";
import { dictionary, useLang } from "@/i18n";
import ru from "@/i18n/ru";
import type { OrganizerReview } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const t = ru.cabinet.organizer.reviews;
const dateFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

export function Stars({ value, className }: { value: number; className?: string }) {
  const lang = useLang();
  return (
    <span
      className={cn("inline-flex gap-0.5", className)}
      aria-label={dictionary(lang).home.liveFeed.rating.replace("{rating}", String(value))}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={cn("h-4 w-4", i <= value ? "fill-rating text-rating" : "text-border")}
        />
      ))}
    </span>
  );
}

export function ReviewCard({
  review,
  replyable = false,
}: {
  review: OrganizerReview;
  /** Show «Ответить» when the review has no reply yet. */
  replyable?: boolean;
}) {
  const [replying, setReplying] = useState(false);
  return (
    <article className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <Stars value={review.rating} />
          <span className="text-[15px] font-semibold text-foreground">
            {review.author_name || t.anonymous}
          </span>
        </div>
        <time dateTime={review.created_at} className="text-[14px] text-muted-foreground">
          {dateFormat.format(new Date(review.created_at))}
        </time>
      </header>
      <p className="mt-1 text-[14px] text-muted-foreground">{review.tour_title}</p>
      {review.text ? (
        <p className="mt-3 whitespace-pre-line text-[15px] text-foreground">{review.text}</p>
      ) : null}
      {review.organizer_reply ? (
        <div className="mt-4 rounded-[12px] bg-secondary px-4 py-3">
          <p className="text-[13px] font-semibold text-primary">{t.reply}</p>
          <p className="mt-1 whitespace-pre-line text-[15px] text-foreground">
            {review.organizer_reply}
          </p>
        </div>
      ) : replyable ? (
        replying ? (
          <ReplyForm reviewId={review.id} onDone={() => setReplying(false)} />
        ) : (
          <button
            type="button"
            onClick={() => setReplying(true)}
            className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[14px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary"
          >
            <Reply className="h-4 w-4" />
            {ru.reviews.replyAction}
          </button>
        )
      ) : null}
    </article>
  );
}
