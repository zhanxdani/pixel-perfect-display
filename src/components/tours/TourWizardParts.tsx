import { Camera, Check, ChevronRight, Copy, Eye, FilePlus2, MapPin, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDurationIn, formatNumberIn, type SiteLang } from "@/i18n";
import { useCabinetLang, useCabinetT } from "@/i18n/cabinet";
import type { OrganizerTour } from "@/lib/organizer";
import type { RamTip, WizardStep } from "@/lib/ramTips";
import { tourTemplates, type TourTemplate } from "@/lib/tourTemplates";
import { useCatalogTours, useCategories, type TourDraft } from "@/lib/tours";
import { cn } from "@/lib/utils";

/**
 * The tour wizard's parts (docs/tour-wizard.md): the steps, the card «Так тур
 * увидят туристы», the ram's tips and the start screen. TourEditor puts them
 * together.
 */
/** «1. Старт · 2. Основное …»: done steps ticked, any step can be opened. */
export function StepPills({
  steps,
  current,
  done,
  onPick,
  numbered = true,
}: {
  steps: readonly WizardStep[];
  current: WizardStep;
  done: (step: WizardStep) => boolean;
  onPick: (step: WizardStep) => void;
  /** false: the tabs of a published tour, no numbers. */
  numbered?: boolean;
}) {
  const t = useCabinetT().tourEditor.wizard;
  return (
    <nav aria-label={t.stepsLabel} className="-mx-1 overflow-x-auto px-1 pb-1">
      <ol className="flex w-max gap-2">
        {steps.map((s, i) => {
          const on = s === current;
          const ok = !on && done(s);
          return (
            <li key={s}>
              <button
                type="button"
                onClick={() => onPick(s)}
                aria-current={on ? "step" : undefined}
                data-testid={`step-${s}`}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : ok
                      ? "border-transparent bg-secondary text-primary hover:bg-secondary/80"
                      : "border-border bg-card text-foreground hover:bg-secondary",
                )}
              >
                {ok ? <Check className="h-4 w-4" aria-hidden /> : null}
                {numbered ? `${i + 1}. ` : ""}
                {t.steps[s]}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** The phone's thin progress bar over the step. */
export function StepBar({ steps, current }: { steps: readonly WizardStep[]; current: WizardStep }) {
  const at = steps.indexOf(current);
  return (
    <div className="flex gap-1.5" aria-hidden>
      {steps.map((s, i) => (
        <span
          key={s}
          className={cn(
            "h-1.5 flex-1 rounded-full",
            i < at ? "bg-success" : i === at ? "bg-primary" : "bg-border",
          )}
        />
      ))}
    </div>
  );
}

export type PreviewData = {
  draft: TourDraft;
  categoryName: string | null;
  placeNames: string[];
};

function previewFacts({ draft, categoryName }: PreviewData, lang: SiteLang) {
  const hours = Number(draft.duration_hours || 0);
  return [categoryName, hours > 0 ? formatDurationIn(lang, hours) : null]
    .filter(Boolean)
    .join(" · ");
}

/** «Так тур увидят туристы»: the catalog card from the form, placeholders until filled. */
export function TourPreviewCard(p: PreviewData) {
  const lang = useCabinetLang();
  const t = useCabinetT().tourEditor.wizard;
  const { draft, placeNames } = p;
  const cover = draft.photos[0];
  const price = Number(draft.price_kgs || 0);
  const max = Number(draft.max_participants || 0);
  const facts = previewFacts(p, lang);
  return (
    <article
      data-testid="tour-preview"
      className="overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]"
    >
      <div className="relative aspect-[16/10] bg-muted">
        {cover ? (
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center gap-2 text-[14px] font-semibold text-muted-foreground">
            <Camera className="h-5 w-5" aria-hidden />
            {t.preview.noPhoto}
          </div>
        )}
        {facts ? (
          <span className="absolute left-3 top-3 rounded-full bg-card px-3 py-1 text-[13px] font-semibold text-foreground shadow-sm">
            {facts}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-1.5 p-4">
        <p
          className={cn(
            "line-clamp-2 text-[17px] font-bold leading-snug",
            draft.title.trim() ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {draft.title.trim() || t.preview.noTitle}
        </p>
        {placeNames.length > 0 ? (
          <p className="flex items-center gap-1.5 text-[14px] text-muted-foreground">
            <MapPin className="h-4 w-4 shrink-0" aria-hidden />
            <span className="truncate">{placeNames.join(" · ")}</span>
          </p>
        ) : null}
        <div className="mt-1 flex items-baseline justify-between gap-3">
          {price > 0 ? (
            <p className="text-[17px] font-bold text-foreground">
              {formatNumberIn(lang, price)}{" "}
              <span className="text-[14px] font-semibold text-muted-foreground">
                {t.preview.perPerson}
              </span>
            </p>
          ) : (
            <p className="text-[14px] font-semibold text-muted-foreground">{t.preview.noPrice}</p>
          )}
          {max > 0 ? (
            <p className="text-[14px] text-muted-foreground">
              {t.preview.group.replace("{n}", String(max))}
            </p>
          ) : null}
        </div>
      </div>
    </article>
  );
}

/** Phones: the tour in one line over the step; «Превью» opens the card. */
export function TourPreviewStrip(p: PreviewData) {
  const lang = useCabinetLang();
  const t = useCabinetT().tourEditor.wizard;
  const [open, setOpen] = useState(false);
  const cover = p.draft.photos[0];
  const price = Number(p.draft.price_kgs || 0);
  const meta = [
    previewFacts({ ...p, categoryName: null }, lang),
    p.placeNames[0],
    price > 0 ? `${formatNumberIn(lang, price)} ${t.preview.perPerson}` : t.preview.priceLater,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex items-center gap-3 rounded-[16px] border border-border bg-card p-3 lg:hidden">
      <span className="flex h-11 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-muted text-muted-foreground">
        {cover ? (
          <img src={cover} alt="" className="h-full w-full object-cover" />
        ) : (
          <Camera className="h-4 w-4" aria-hidden />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14px] font-bold text-foreground">
          {p.draft.title.trim() || t.preview.noTitle}
        </p>
        <p className="truncate text-[12px] text-muted-foreground">{meta}</p>
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-secondary px-3 text-[13px] font-semibold text-primary"
      >
        <Eye className="h-4 w-4" aria-hidden />
        {t.preview.open}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[420px] rounded-[16px]">
          <DialogHeader>
            <DialogTitle className="text-[18px]">{t.preview.title}</DialogTitle>
          </DialogHeader>
          <TourPreviewCard {...p} />
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The ram's face, cut from the 3D picture (the same as the Kochkor helper's). */
export function RamFace({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("block shrink-0 overflow-hidden rounded-full bg-[#FAFBF5]", className)}
      style={{
        backgroundImage: "url(/partners/become-partner-ram-360.webp)",
        backgroundSize: "230%",
        backgroundPosition: "52% 20%",
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}

/**
 * «Барашек подсказывает»: one tip at a time, an answer button fills the
 * field; «Позже» and ✕ put the tip away. Optional — never blocks a step.
 */
export function RamBox({
  tips,
  step,
  onApply,
  onDismiss,
  onClose,
  className,
}: {
  tips: RamTip[];
  step: WizardStep;
  onApply: (tip: RamTip, index: number) => void;
  onDismiss: (tip: RamTip) => void;
  onClose: () => void;
  className?: string;
}) {
  const t = useCabinetT().tourEditor.wizard;
  const [at, setAt] = useState(0);
  const tip = tips[at % Math.max(tips.length, 1)];
  if (!tip) return null;
  const i = at % tips.length;
  return (
    <section
      data-testid="ram-tips"
      aria-label={t.ram.title}
      className={cn(
        "rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)]",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <RamFace className="h-10 w-10" />
        <div className="min-w-0">
          <p className="text-[14px] font-bold text-foreground">{t.ram.title}</p>
          <p className="text-[12px] text-muted-foreground">
            {t.ram.counter
              .replace("{i}", String(i + 1))
              .replace("{n}", String(tips.length))
              .replace("{step}", t.steps[step])}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.ram.close}
          className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-3 text-[14px] text-foreground" data-testid="ram-tip">
        {tip.text}
      </p>
      {tip.actions?.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {tip.actions.map((a, k) => (
            <button
              key={a.label}
              type="button"
              onClick={() => onApply(tip, k)}
              className={cn(
                "inline-flex h-9 items-center rounded-full px-3.5 text-[13px] font-semibold",
                k === 0
                  ? "bg-secondary text-primary hover:bg-secondary/80"
                  : "border border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              {a.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => onDismiss(tip)}
            className="inline-flex h-9 items-center rounded-full border border-border bg-card px-3.5 text-[13px] font-semibold text-foreground hover:bg-secondary"
          >
            {t.ram.later}
          </button>
        </div>
      ) : null}
      <div className="mt-3 flex items-center justify-between gap-3">
        <span className="text-[12px] text-muted-foreground">{t.ram.optional}</span>
        {tips.length > 1 ? (
          <button
            type="button"
            onClick={() => setAt((v) => v + 1)}
            className="inline-flex items-center gap-0.5 text-[13px] font-semibold text-primary hover:underline"
          >
            {t.ram.next}
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        ) : null}
      </div>
    </section>
  );
}

/**
 * How many tours on the site are of a template's kind: the most popular
 * templates go first (docs/tour-wizard.md, «Шаблоны»).
 */
function useTemplatePopularity() {
  const tours = useCatalogTours();
  const categories = useCategories();
  return useMemo(() => {
    const counts = new Map<TourTemplate["id"], number>();
    for (const tpl of tourTemplates("ru")) {
      const category = tpl.categorySlugs
        .map((slug) => categories.data?.find((c) => c.slug === slug))
        .find((c) => !!c);
      counts.set(
        tpl.id,
        category
          ? (tours.data ?? []).filter((x) => x.category_ids.includes(category.id)).length
          : 0,
      );
    }
    return counts;
  }, [tours.data, categories.data]);
}

/**
 * Step 1 «Как начнём?»: «Начать с нуля» first and in colour, then a copy of
 * one of the organizer's latest tours, then the templates, most popular first.
 */
export function StartStep({
  myTours,
  copying,
  onTemplate,
  onCopy,
  onEmpty,
}: {
  myTours: readonly Pick<OrganizerTour, "id" | "title" | "status" | "cover_url">[];
  copying: string | null;
  onTemplate: (tpl: TourTemplate) => void;
  onCopy: (tourId: string) => void;
  onEmpty: () => void;
}) {
  const lang = useCabinetLang();
  const t = useCabinetT().tourEditor.wizard;
  const popularity = useTemplatePopularity();
  const templates = [...tourTemplates(lang)].sort(
    (a, b) => (popularity.get(b.id) ?? 0) - (popularity.get(a.id) ?? 0),
  );
  return (
    <div className="flex flex-col gap-6" data-testid="wizard-start">
      <div>
        <h2 className="h3-display text-foreground">{t.start.title}</h2>
        <p className="mt-1 text-[15px] text-muted-foreground">{t.start.text}</p>
      </div>
      <button
        type="button"
        onClick={onEmpty}
        data-testid="start-empty"
        className="press flex items-center gap-4 rounded-[16px] bg-primary p-5 text-left text-primary-foreground shadow-[var(--shadow-card)] transition-colors duration-150 hover:bg-primary/90"
      >
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[12px] bg-primary-foreground/15">
          <FilePlus2 className="h-6 w-6" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-bold">{t.start.empty}</span>
          <span className="block text-[14px] text-primary-foreground/80">{t.start.emptyHint}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
      </button>
      {myTours.length > 0 ? (
        <div>
          <p className="text-[13px] font-bold uppercase tracking-wide text-muted-foreground">
            {t.start.copy}
          </p>
          <ul className="mt-3 divide-y divide-border overflow-hidden rounded-[14px] border border-border bg-card">
            {myTours.slice(0, 3).map((tour) => (
              <li key={tour.id}>
                <button
                  type="button"
                  onClick={() => onCopy(tour.id)}
                  disabled={!!copying}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-secondary/50 disabled:opacity-60"
                >
                  <span className="h-10 w-13 shrink-0 overflow-hidden rounded-[8px] bg-muted">
                    {tour.cover_url ? (
                      <img src={tour.cover_url} alt="" className="h-full w-full object-cover" />
                    ) : null}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-foreground">
                    {tour.title}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-semibold text-primary">
                    <Copy className="h-4 w-4" aria-hidden />
                    {t.start.copyAction}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <p className="text-[13px] font-bold uppercase tracking-wide text-muted-foreground">
          {t.start.templates}
        </p>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {templates.map((tpl) => {
            const n = popularity.get(tpl.id) ?? 0;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onTemplate(tpl)}
                data-testid={`template-${tpl.id}`}
                className="flex flex-col items-start gap-1 rounded-[14px] border border-border bg-card p-4 text-left transition-colors duration-150 hover:border-primary hover:bg-secondary/50"
              >
                <span className="text-[26px] leading-none" aria-hidden>
                  {tpl.emoji}
                </span>
                <span className="mt-1 text-[15px] font-bold text-foreground">{tpl.title}</span>
                <span className="text-[13px] text-muted-foreground">{tpl.hint}</span>
                {n > 0 ? (
                  <span className="mt-1 text-[12px] font-semibold text-primary">
                    {t.start.onSite.replace("{n}", String(n))}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
