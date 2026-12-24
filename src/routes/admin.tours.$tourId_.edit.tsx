import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { TourStatusBadge } from "@/components/admin/AdminUi";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { TourEditor } from "@/components/tours/TourEditor";
import staffTexts from "@/i18n/staffTexts";
import { useAdminTour, useCanEditTours } from "@/lib/admin";
import { staffHead } from "@/lib/seo";
import { useEditableTour } from "@/lib/tours";

/**
 * A moderator or an admin edits an organizer's tour — everything but the
 * price (docs/moderators.md, «Правка тура модератором»). from=queue: opened
 * from the moderation queue, «К туру» goes back there.
 */
type Search = { from?: "queue" };

export const Route = createFileRoute("/admin/tours/$tourId_/edit")({
  validateSearch: (search: Record<string, unknown>): Search =>
    search["from"] === "queue" ? { from: "queue" } : {},
  head: staffHead((s) => `${s.tourModerator.title} — Tourricon`),
  component: AdminEditTourPage,
});

const t = staffTexts.tourModerator;

function AdminEditTourPage() {
  const { tourId } = Route.useParams();
  const { from } = Route.useSearch();
  const tour = useEditableTour(tourId);
  const admin = useAdminTour(tourId);
  const canEdit = useCanEditTours();

  const back =
    from === "queue" ? (
      <BackLink to="/admin/moderation/$tourId" tourId={tourId} />
    ) : (
      <BackLink to="/admin/tours/$tourId" tourId={tourId} />
    );

  if (tour.isPending || admin.isPending || canEdit.loading) return <LoadingBlock />;
  if (tour.isError || admin.isError) {
    return (
      <ErrorBlock
        onRetry={() => {
          void tour.refetch();
          void admin.refetch();
        }}
      />
    );
  }
  if (!tour.data || !admin.data || admin.data.status === "deleted") {
    return (
      <div>
        {back}
        <h1 className="mt-4 text-[24px] font-bold text-foreground">
          {staffTexts.admin.tour.notFound}
        </h1>
        <p className="mt-2 text-[15px] text-muted-foreground">
          {staffTexts.admin.tour.notFoundText}
        </p>
      </div>
    );
  }

  const a = admin.data;
  return (
    <div className="flex flex-col gap-6">
      <div>
        {back}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <TourStatusBadge status={a.status} />
          {a.page.organizer ? (
            <span className="text-[14px] text-muted-foreground">
              {staffTexts.admin.tour.organizer.replace("{name}", a.page.organizer.display_name)}
            </span>
          ) : null}
        </div>
        <h1 className="h2-display mt-2 text-foreground">{t.title}</h1>
        <p className="mt-1 text-[15px] text-muted-foreground">{a.page.title}</p>
      </div>
      {!canEdit.allowed ? (
        // The admin has not given this moderator the right (docs/moderators.md, «Право править туры»).
        <p
          className="rounded-[12px] border border-border bg-card px-4 py-3 text-[15px] text-foreground"
          data-testid="tour-edit-no-right"
        >
          {t.noRight}
        </p>
      ) : a.status === "draft" ? (
        <p className="rounded-[12px] border border-border bg-card px-4 py-3 text-[15px] text-foreground">
          {t.draftNote}
        </p>
      ) : (
        // Keyed so the form re-initialises when another tour is opened.
        <TourEditor key={tour.data.id} tour={tour.data} header={false} moderator />
      )}
    </div>
  );
}

function BackLink({
  to,
  tourId,
}: {
  to: "/admin/moderation/$tourId" | "/admin/tours/$tourId";
  tourId: string;
}) {
  return (
    <Link
      to={to}
      params={{ tourId }}
      className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" />
      {t.backToTour}
    </Link>
  );
}
