import { createFileRoute } from "@tanstack/react-router";
import { MessageSquareText } from "lucide-react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ReviewCard } from "@/components/organizer/ReviewCard";
import ru from "@/i18n/ru";
import { useOrganizerReviews } from "@/lib/organizer";
import { ListSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/organizer/_cabinet/reviews")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.organizer.reviews.title} — Tourricon` }, noindex()],
  }),
  component: ReviewsPage,
});

const t = ru.cabinet.organizer.reviews;

function ReviewsPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="h2-display text-foreground">{t.title}</h1>
      <TourReviews />
    </div>
  );
}

function TourReviews() {
  const reviews = useOrganizerReviews(200);
  return (
    <>
      {reviews.isPending ? (
        <ListSkeleton thumb={false} />
      ) : reviews.isError ? (
        <ErrorBlock onRetry={() => void reviews.refetch()} />
      ) : reviews.data.length === 0 ? (
        <div className="flex flex-col items-start gap-4 rounded-[16px] border border-border bg-card p-8 shadow-[var(--shadow-card)] md:p-10">
          <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
            <MessageSquareText className="h-6 w-6" />
          </span>
          <div>
            <h2 className="h2-display text-foreground">{t.emptyTitle}</h2>
            <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{t.emptyText}</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {reviews.data.map((r) => (
            <ReviewCard key={r.id} review={r} replyable />
          ))}
        </div>
      )}
    </>
  );
}
