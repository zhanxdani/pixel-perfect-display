import { createFileRoute } from "@tanstack/react-router";
import { MessageSquareText } from "lucide-react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ReviewCard } from "@/components/organizer/ReviewCard";
import ru from "@/i18n/ru";
import { useOrganizerReviews } from "@/lib/organizer";
import { ListSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";
import { CabinetHomesTabs } from "@/components/homes/host/CabinetHomesTabs";
import { HostHomeReviews } from "@/components/homes/host/HostHomeReviews";
import { useIsHomeHost } from "@/lib/homes";

export const Route = createFileRoute("/organizer/_cabinet/reviews")({
  // ?tab=homes: the reviews of the nomad homes (docs/nomad-homes.md).
  validateSearch: (search: Record<string, unknown>): { tab?: "homes" } =>
    search["tab"] === "homes" ? { tab: "homes" } : {},
  head: () => ({
    meta: [{ title: `${ru.cabinet.organizer.reviews.title} — Tourricon` }, noindex()],
  }),
  component: ReviewsPage,
});

const t = ru.cabinet.organizer.reviews;

function ReviewsPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // «Дом кочевника» (docs/nomad-homes.md): an approved host sees the tabs «Туры / Дома».
  const isHost = useIsHomeHost();
  const homes = isHost && search.tab === "homes";

  return (
    <div className="flex flex-col gap-6">
      <h1 className="h2-display text-foreground">{t.title}</h1>
      {isHost ? (
        <CabinetHomesTabs
          active={homes ? "homes" : "tours"}
          onSelect={(tab) =>
            void navigate({ search: tab === "homes" ? { tab } : {}, replace: true })
          }
          labels={{ tours: ru.hostHomes.reviews.tabTours, homes: ru.hostHomes.reviews.tabHomes }}
          label={ru.hostHomes.reviews.tabsLabel}
        />
      ) : null}
      {homes ? <HostHomeReviews /> : <TourReviews />}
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
