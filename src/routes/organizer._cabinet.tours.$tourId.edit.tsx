import { createFileRoute, Link } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { TourEditor, TourEditorHeader } from "@/components/tours/TourEditor";
import { TourTranslationEditor } from "@/components/tours/TourTranslationEditor";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { useCabinetT } from "@/i18n/cabinet";
import { tourErrorMessage, useEditableTour } from "@/lib/tours";
import { translationTargets } from "@/lib/translations";
import { cn } from "@/lib/utils";
import { LANGS, type Lang } from "@/types/i18n";
import { noindex } from "@/lib/seo";
import type { WizardStep } from "@/lib/ramTips";

const STEPS: readonly WizardStep[] = ["start", "main", "photos", "price", "program", "contact"];

/**
 * tab=translation&lang=ky: the Kyrgyz version; without lang — the first translation.
 * telegram=connect: «Подключите Telegram» opens (the tour was saved on its way to moderation).
 * step=price: the step (tab) of the form to open (docs/tour-wizard.md).
 */
type Search = {
  submitError?: string;
  tab?: "translation";
  lang?: Lang;
  telegram?: "connect";
  step?: WizardStep;
};

export const Route = createFileRoute("/organizer/_cabinet/tours/$tourId/edit")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...(typeof search["submitError"] === "string" ? { submitError: search["submitError"] } : {}),
    ...(search["tab"] === "translation" ? { tab: "translation" as const } : {}),
    ...(LANGS.includes(search["lang"] as Lang) ? { lang: search["lang"] as Lang } : {}),
    ...(search["telegram"] === "connect" ? { telegram: "connect" as const } : {}),
    ...(STEPS.includes(search["step"] as WizardStep) ? { step: search["step"] as WizardStep } : {}),
  }),
  head: () => ({
    meta: [{ title: `${dictionary("ru").tourEditor.editTitle} — Tourricon` }, noindex()],
  }),
  component: EditTourPage,
});

function EditTourPage() {
  const t = useCabinetT().tourEditor;
  const { tourId } = Route.useParams();
  const { submitError, tab, lang, telegram, step } = Route.useSearch();
  const navigate = Route.useNavigate();
  const tour = useEditableTour(tourId);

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

  const { status } = tour.data;
  // A tab per translation: English and Kyrgyz for a Russian tour.
  const targets = translationTargets(tour.data.original_language);
  const active: "original" | Lang =
    tab === "translation" ? (lang && targets.includes(lang) ? lang : targets[0]!) : "original";
  const tabs: { id: "original" | Lang; label: string }[] = [
    { id: "original", label: t.originalTab },
    ...targets.map((l) => ({ id: l, label: t.versionNames[l] })),
  ];
  const select = (id: "original" | Lang) =>
    void navigate({
      search: (prev) => {
        const { tab: _tab, lang: _lang, submitError: _err, telegram: _tg, ...rest } = prev;
        return id === "original" ? rest : { ...rest, tab: "translation" as const, lang: id };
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
          initialStep={step}
          initialError={submitError ? tourErrorMessage({ hint: submitError }) : undefined}
          openTelegram={telegram === "connect"}
          // The address forgets it, so a reload does not open the window again.
          onTelegramClose={
            telegram
              ? () =>
                  void navigate({
                    search: ({ telegram: _tg, ...rest }) => rest,
                    replace: true,
                    resetScroll: false,
                  })
              : undefined
          }
        />
      </div>
      {targets.map((l) => (
        <div
          key={l}
          role="tabpanel"
          id={`tour-panel-${l}`}
          aria-labelledby={`tour-tab-${l}`}
          hidden={active !== l}
        >
          <TourTranslationEditor key={tourId} tourId={tourId} lang={l} status={status} />
        </div>
      ))}
    </div>
  );
}
