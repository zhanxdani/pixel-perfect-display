import { ArrowRight } from "lucide-react";
import { useCabinetT } from "@/i18n/cabinet";
import type { WizardStep } from "@/lib/ramTips";
import { REJECTION_TARGET, type RejectionCode } from "@/lib/tourRejection";

/**
 * «Тур не прошёл модерацию» in the organizer's form (docs/moderators.md,
 * «Причины отказа»): each reason the moderator ticked with its hint and a
 * button to the step (or the translation tab) where it is fixed, then the
 * moderator's note. In the form's language (tourEditor.rejection).
 */
export function RejectionNotice({
  codes,
  reason,
  onStep,
  onTranslation,
}: {
  codes: RejectionCode[];
  reason: string | null;
  onStep: (step: WizardStep) => void;
  onTranslation: () => void;
}) {
  const t = useCabinetT().tourEditor;
  const r = t.rejection;
  return (
    <section
      role="alert"
      aria-labelledby="tour-rejection-title"
      data-testid="tour-rejection"
      className="flex flex-col gap-3 rounded-[12px] border border-destructive/30 bg-destructive/5 px-4 py-3 text-[15px] text-foreground"
    >
      <h2 id="tour-rejection-title" className="font-semibold text-destructive">
        {r.title}
      </h2>
      <ul className="flex flex-col gap-3">
        {codes.map((code) => {
          const target = REJECTION_TARGET[code];
          return (
            <li key={code} className="flex flex-col gap-1" data-testid={`rejection-${code}`}>
              <span className="font-semibold">{r.reasons[code].title}</span>
              <span className="text-[14px] text-muted-foreground">{r.reasons[code].hint}</span>
              {target ? (
                <button
                  type="button"
                  onClick={() => (target === "translation" ? onTranslation() : onStep(target))}
                  className="inline-flex w-fit items-center gap-1 text-[14px] font-semibold text-primary hover:underline"
                >
                  {target === "translation"
                    ? r.goToTranslation
                    : r.goTo.replace("{step}", t.wizard.steps[target])}
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {reason ? <p className="text-[14px]">{r.note.replace("{reason}", reason)}</p> : null}
      <p className="text-[14px] text-muted-foreground">{r.again}</p>
    </section>
  );
}
