import { createFileRoute, Link } from "@tanstack/react-router";
import { TourEditor, TourEditorHeader } from "@/components/tours/TourEditor";
import { TourTranslationEditor } from "@/components/tours/TourTranslationEditor";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import { tourErrorMessage, useEditableTour } from "@/lib/tours";
import { useTourTranslation } from "@/lib/translations";
import { cn } from "@/lib/utils";

type Search = { submitError?: string; tab?: "translation" };

export const Route = createFileRoute("/organizer/_cabinet/tours/$tourId/edit")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search["submitError"] === "string" ? { submitError: search["submitError"] } : {}),
    ...(search["tab"] === "translation" ? { tab: "translation" as const } : {}),
  }),
  head: () => ({
    meta: [
      { title: `${ru.tourEditor.editTitle} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EditTourPage,
});

const t = ru.tourEditor;

function EditTourPage() {
  const { tourId } = Route.useParams();
  const { submitError, tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const tour = useEditableTour(tourId);
  const translation = useTourTranslation(tourId);

  if (tour.isPending) return <LoadingBlock />;
  if (tour.isError) return <ErrorBlock onRetry={() => void tour.refetch()} />;
  if (!tour.data) {
    return (
      <div>
        <h1 className="h2-display text-foreground">{t.notFound}</h1>
        <Link
          to="/organizer/tours"
          className="mt-4 inline-block font-semibold text-primary hover:underline"
        >
          {t.back}
        </Link>
      </div>
    );
  }

  const active = tab === "translation" ? "translation" : "original";
  const target = translation.data?.lang ?? "en";
  const tabs = [
    { id: "original", label: t.originalTab },
    { id: "translation", label: t.versionNames[target] },
  ] as const;
  const select = (id: "original" | "translation") =>
    void navigate({
      search: (prev) => {
        const { tab: _tab, submitError: _err, ...rest } = prev;
        return id === "translation" ? { ...rest, tab: "translation" as const } : rest;
      },
      replace: true,
    });

  // Both panels stay mounted, so unsaved changes survive switching tabs.
  return (
    <div className="flex flex-col gap-6">
      <TourEditorHeader title={t.editTitle} />
      <div
        role="tablist"
        aria-label={t.tabsLabel}
        className="flex w-fit gap-1 rounded-[12px] border border-border bg-card p-1"
      >
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            id={`tour-tab-${x.id}`}
            aria-selected={active === x.id}
            aria-controls={`tour-panel-${x.id}`}
            onClick={() => select(x.id)}
            className={cn(
              "min-h-10 rounded-[10px] px-3 py-1.5 text-[14px] font-semibold leading-tight transition-colors duration-150 sm:px-4 sm:text-[15px]",
              active === x.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            {x.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id="tour-panel-original"
        aria-labelledby="tour-tab-original"
        hidden={active !== "original"}
      >
        {/* Keyed so the form re-initialises when another tour is opened. */}
        <TourEditor
          key={tour.data.id}
          tour={tour.data}
          header={false}
          initialError={submitError ? tourErrorMessage({ hint: submitError }) : undefined}
        />
      </div>
      <div
        role="tabpanel"
        id="tour-panel-translation"
        aria-labelledby="tour-tab-translation"
        hidden={active !== "translation"}
      >
        <TourTranslationEditor key={tour.data.id} tourId={tour.data.id} status={tour.data.status} />
      </div>
    </div>
  );
}
