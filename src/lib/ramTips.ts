import { dictionary, type Dict } from "@/i18n";
import type { TourDraft } from "@/lib/tours";
import { tourQuality, type QualityHintId } from "@/lib/tourQuality";

/**
 * The ram's tips in the tour wizard (docs/tour-wizard.md): plain rules over
 * the form, one step at a time — the same hints as «Проверка перед
 * модерацией» where they fit the step, and questions whose answer fills a
 * field («Опыт не нужен» → «Требования»). No AI, nothing leaves the page.
 */
export type WizardStep = "start" | "main" | "photos" | "price" | "program" | "contact";

export type RamAction = { label: string; apply: (d: TourDraft) => TourDraft };
export type RamTip = { id: string; text: string; actions?: RamAction[] };

/** Which «Проверка перед модерацией» hints belong to which step. */
const QUALITY_STEP: Record<QualityHintId, WizardStep> = {
  testTitle: "main",
  dayTitle: "main",
  titleCaps: "main",
  noPlaces: "main",
  fewPhotos: "photos",
  morePhotos: "photos",
  lowPrice: "price",
  noShort: "program",
  shortDescription: "program",
  noProgram: "program",
  noIncluded: "program",
  noBring: "program",
};

const addLine = (text: string, line: string) =>
  text.split("\n").some((l) => l.trim() === line)
    ? text
    : [text.trim(), line].filter(Boolean).join("\n");

export function ramTips(
  step: WizardStep,
  d: TourDraft,
  ctx: { horse: boolean; abroad: boolean; whatsapp: boolean; dict?: Dict },
): RamTip[] {
  // The editor's language (src/i18n/cabinet.ts): the answers go into the tour in it too.
  const t = (ctx.dict ?? dictionary("ru")).tourEditor.wizard.ram;
  const q = (ctx.dict ?? dictionary("ru")).tourEditor.quality.hints;
  const tips: RamTip[] = [];
  const hours = Number(d.duration_hours || 0);
  const days = hours > 24 ? Math.ceil(hours / 24) : 1;

  if (step === "main" && ctx.horse && !d.requirements.trim()) {
    tips.push({
      id: "horseExperience",
      text: t.horseExperience,
      actions: [
        {
          label: t.noExperience,
          apply: (x) => ({ ...x, requirements: addLine(x.requirements, t.noExperience) }),
        },
        {
          label: t.needExperience,
          apply: (x) => ({ ...x, requirements: addLine(x.requirements, t.needExperience) }),
        },
      ],
    });
  }
  if (step === "program" && hours > 24 && d.days.length < days) {
    tips.push({
      id: "fillDays",
      text: t.fillDays.replace("{n}", String(days)),
      actions: [
        {
          label: t.addDays,
          apply: (x) => ({
            ...x,
            days: [
              ...x.days,
              ...Array.from({ length: days - x.days.length }, () => ({
                title: "",
                description: "",
              })),
            ],
          }),
        },
      ],
    });
  }
  if (step === "price" && d.format === "group" && !d.max_participants.trim()) {
    tips.push({ id: "groupSize", text: t.groupSize });
  }
  if (step === "contact" && !ctx.whatsapp) {
    tips.push({ id: "whatsapp", text: t.whatsapp });
  }

  for (const h of tourQuality(d, { abroad: ctx.abroad })) {
    if (QUALITY_STEP[h.id] === step) tips.push({ id: h.id, text: q[h.id] });
  }
  if (tips.length === 0 && step !== "start") tips.push({ id: `ok-${step}`, text: t.ok });
  return tips;
}
