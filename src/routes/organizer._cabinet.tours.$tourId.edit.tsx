import { createFileRoute, Link } from "@tanstack/react-router";
import { TourEditor } from "@/components/tours/TourEditor";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { tourErrorMessage, useEditableTour } from "@/lib/tours";

export const Route = createFileRoute("/organizer/_cabinet/tours/$tourId/edit")({
  validateSearch: (search: Record<string, unknown>): { submitError?: string } =>
    typeof search["submitError"] === "string" ? { submitError: search["submitError"] } : {},
  head: () => ({
    meta: [
      { title: `${ru.tourEditor.editTitle} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EditTourPage,
});

function EditTourPage() {
  const { tourId } = Route.useParams();
  const { submitError } = Route.useSearch();
  const tour = useEditableTour(tourId);

  if (tour.isPending) return <LoadingBlock />;
  if (tour.isError) return <ErrorBlock onRetry={() => void tour.refetch()} />;
  if (!tour.data) {
    return (
      <div>
        <h1 className="h2-display text-foreground">{ru.tourEditor.notFound}</h1>
        <Link
          to="/organizer/tours"
          className="mt-4 inline-block font-semibold text-primary hover:underline"
        >
          {ru.tourEditor.back}
        </Link>
      </div>
    );
  }
  // Keyed so the form re-initialises when another tour is opened.
  return (
    <TourEditor
      key={tour.data.id}
      tour={tour.data}
      initialError={submitError ? tourErrorMessage({ hint: submitError }) : undefined}
    />
  );
}
