import { X } from "lucide-react";
import { useCabinetT } from "@/i18n/cabinet";
import { MONTHS, monthsText, normalizeMonths } from "@/lib/season";
import { cn } from "@/lib/utils";

/**
 * «Лучший сезон» in the tour editor (docs/tour-wizard.md): 12 month buttons,
 * none ticked — the tour page shows the default of its kind (`fallback`,
 * src/lib/season.ts). Saved by set_tour_season, not moderated.
 */
export function SeasonPicker({
  value,
  onChange,
  fallback,
}: {
  value: number[];
  onChange: (months: number[]) => void;
  /** The default months of the tour's kind. */
  fallback: number[];
}) {
  const dict = useCabinetT();
  const t = dict.tourEditor.season;
  const names = dict.tourPage.weather.months;
  const toggle = (m: number) =>
    onChange(normalizeMonths(value.includes(m) ? value.filter((v) => v !== m) : [...value, m]));
  return (
    <fieldset className="flex flex-col gap-2" data-testid="season-picker">
      <legend className="mb-2 text-[15px] font-semibold text-foreground">
        {t.label} <span className="font-normal text-muted-foreground">({t.optional})</span>
      </legend>
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
        {MONTHS.map((m) => {
          const on = value.includes(m);
          return (
            <button
              key={m}
              type="button"
              aria-pressed={on}
              aria-label={dict.tourPage.weather.monthsLong[m - 1]}
              onClick={() => toggle(m)}
              className={cn(
                "press h-10 rounded-[10px] border text-[14px] font-semibold transition-colors",
                on
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input bg-card text-foreground hover:bg-secondary",
              )}
            >
              {names[m - 1]}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">
          {value.length
            ? t.chosen.replace("{n}", String(value.length)) + ` · ${monthsText(value, names)}`
            : t.hint.replace("{months}", monthsText(fallback, names))}
        </p>
        {value.length ? (
          <button
            type="button"
            onClick={() => onChange([])}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[13px] font-semibold text-primary hover:bg-secondary"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
            {t.clear}
          </button>
        ) : null}
      </div>
    </fieldset>
  );
}
