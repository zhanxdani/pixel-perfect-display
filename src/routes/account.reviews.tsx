import { createFileRoute, Link } from "@tanstack/react-router";
import { ImageOff, MessageSquareText, Pencil } from "lucide-react";
import { useState } from "react";
import { EmptyState, SectionTitle } from "@/components/account/EmptyState";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Stars } from "@/components/organizer/ReviewCard";
import { ReviewDialog } from "@/components/reviews/ReviewDialog";
import ru from "@/i18n/ru";
import { EDIT_WINDOW_DAYS, canEditReview, useMyReviews, type MyReview } from "@/lib/reviews";
import { ListSkeleton } from "@/components/Skeletons";

const t = ru.cabinet.account.reviews;
const r = ru.reviews;

export const Route = createFileRoute("/account/reviews")({
  head: () => ({
    meta: [{ title: `${t.title} — Tourricon` }, { name: "robots", content: "noindex" }],
  }),
  component: MyReviewsPage,
});

const longDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
});

function MyReviewsPage() {
  const reviews = useMyReviews();
  const [editing, setEditing] = useState<MyReview | null>(null);

  return (
    <div>
      <SectionTitle>{t.title}</SectionTitle>
      <div className="mt-8">
        {reviews.isPending ? (
          <ListSkeleton thumb={false} />
        ) : reviews.isError ? (
          <ErrorBlock onRetry={() => void reviews.refetch()} />
        ) : reviews.data.length === 0 ? (
          <EmptyState icon={MessageSquareText} title={t.emptyTitle} text={t.emptyText} />
        ) : (
          <ul className="flex flex-col gap-4">
            {reviews.data.map((review) => (
              <li key={review.id}>
                <ReviewItem review={review} onEdit={() => setEditing(review)} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {editing ? (
        <ReviewDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          target={{
            mode: "edit",
            reviewId: editing.id,
            rating: editing.rating,
            text: editing.text ?? "",
          }}
          tour={editing.tour}
        />
      ) : null}
    </div>
  );
}

function ReviewItem({ review, onEdit }: { review: MyReview; onEdit: () => void }) {
  const editable = canEditReview(review);
  const editUntil = new Date(new Date(review.created_at).getTime() + EDIT_WINDOW_DAYS * 86_400_000);

  return (
    <article className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:flex-row">
      <div className="h-20 w-28 shrink-0 overflow-hidden rounded-[12px] bg-muted">
        {review.tour?.cover_url ? (
          <img
            src={review.tour.cover_url}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <ImageOff className="h-5 w-5" />
          </div>
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          {review.tour ? (
            <Link
              to="/tours/$slug"
              params={{ slug: review.tour.slug }}
              className="text-[17px] font-bold text-foreground hover:text-primary"
            >
              {review.tour.title}
            </Link>
          ) : (
            <span className="text-[17px] font-bold text-muted-foreground">
              {ru.booking.tourUnavailable}
            </span>
          )}
          <time dateTime={review.created_at} className="text-[14px] text-muted-foreground">
            {longDate.format(new Date(review.created_at))}
          </time>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Stars value={review.rating} />
          {review.status === "hidden" ? (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[12px] font-semibold text-muted-foreground">
              {r.hidden}
            </span>
          ) : null}
        </div>
        {review.text ? (
          <p className="whitespace-pre-line text-[15px] text-foreground">{review.text}</p>
        ) : null}
        {review.organizer_reply ? (
          <div className="rounded-[12px] bg-secondary px-4 py-3">
            <p className="text-[13px] font-semibold text-primary">{r.reply}</p>
            <p className="mt-1 whitespace-pre-line text-[15px] text-foreground">
              {review.organizer_reply}
            </p>
          </div>
        ) : null}
        {editable ? (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[14px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary"
            >
              <Pencil className="h-4 w-4" />
              {r.edit}
            </button>
            <span className="text-[13px] text-muted-foreground">
              {r.editUntil.replace("{date}", longDate.format(editUntil))}
            </span>
          </div>
        ) : null}
      </div>
    </article>
  );
}
