import { Check, ChevronDown, Flag } from "lucide-react";
import { useState } from "react";
import { pluralWord, UNITS, useLang, useT } from "@/i18n";
import { monthLabel, periodLabel, type AboutPageData, type AboutRoadmapItem } from "@/lib/about";
import { cn } from "@/lib/utils";

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

type Filter = "done" | "all" | "ahead";

/**
 * «Маршрут»: the title and lead, the promise meter (from three counted
 * promises on), a Done · All · Ahead filter and the path up the mountain:
 * done items with a check and a date, the one in progress with a pulsing
 * node and a bar, planned items hollow with their period; the summit line at
 * the top. Items whose plans changed sit folded under the path with their
 * notes. A semantic ordered list; the pulse stops under reduced motion.
 */
export function Roadmap({ data }: { data: AboutPageData }) {
  const lang = useLang();
  const t = useT().about.roadmap;
  const r = data.roadmap;
  const [filter, setFilter] = useState<Filter>("all");
  const path = r.items.filter((i) => i.status !== "changed");
  const changed = r.items.filter((i) => i.status === "changed");
  const shown = path.filter((i) =>
    filter === "all" ? true : filter === "done" ? i.status === "done" : i.status !== "done",
  );
  const meter = r.promises && r.promises.total >= 3 ? r.promises : null;

  return (
    <section id="roadmap" className="scroll-mt-32">
      <div className="container-page section-y">
        <h2 className="h2-display text-foreground">{r.title ?? t.title}</h2>
        <p className="mt-3 max-w-2xl text-[16px] text-muted-foreground">{r.lead ?? t.lead}</p>

        {meter ? <PromiseMeter kept={meter.kept} total={meter.total} /> : null}

        {path.length > 0 ? (
          <>
            <div
              role="radiogroup"
              aria-label={t.filter.label}
              className="mt-8 inline-flex rounded-full border border-border bg-card p-1"
            >
              {(["done", "all", "ahead"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "h-10 rounded-full px-4 text-[14px] font-semibold transition-colors duration-150",
                    filter === f
                      ? "bg-primary text-primary-foreground"
                      : "text-foreground hover:bg-secondary",
                  )}
                >
                  {t.filter[f]}
                </button>
              ))}
            </div>

            {shown.length === 0 ? (
              <p className="mt-6 text-[15px] text-muted-foreground">{t.empty}</p>
            ) : (
              <ol className="relative mt-8 flex flex-col">
                {shown.map((item, i) => (
                  <PathItem key={item.id} item={item} next={shown[i + 1]} />
                ))}
                <li className="relative flex gap-4 pt-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
                    <Flag className="h-4 w-4" />
                  </span>
                  <div className="pt-1.5">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {t.summitLabel}
                    </p>
                    <p className="text-[17px] font-bold text-foreground">{r.summit ?? t.summit}</p>
                  </div>
                </li>
              </ol>
            )}
          </>
        ) : null}

        {changed.length > 0 ? (
          <details className="mt-8 rounded-[16px] border border-border bg-card">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[15px] font-semibold text-foreground [&::-webkit-details-marker]:hidden">
              {fill(t.changedTitle, { n: changed.length })}
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </summary>
            <ul className="flex flex-col divide-y divide-border border-t border-border">
              {changed.map((item) => (
                <li key={item.id} className="px-4 py-3">
                  <p className="text-[15px] font-semibold text-foreground">{item.title}</p>
                  {item.targetDate && item.targetPrecision ? (
                    <p className="text-[13px] text-muted-foreground">
                      {fill(t.changedWas, {
                        period: periodLabel(lang, item.targetDate, item.targetPrecision),
                      })}
                    </p>
                  ) : null}
                  {item.changeNote ? (
                    <p className="mt-1 text-[14px] text-foreground">{item.changeNote}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </section>
  );
}

function PromiseMeter({ kept, total }: { kept: number; total: number }) {
  const lang = useLang();
  const t = useT().about.roadmap;
  const share = total ? kept / total : 0;
  const r = 26;
  const c = 2 * Math.PI * r;
  const sentence = fill(t.meter, { kept, total, word: pluralWord(lang, total, UNITS.promise) });
  return (
    <div className="mt-8 flex items-center gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5">
      <svg
        viewBox="0 0 64 64"
        width="72"
        height="72"
        role="img"
        aria-label={sentence}
        className="shrink-0 -rotate-90"
      >
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="7"
          className="text-border"
        />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - share)}
          className="text-primary"
        />
      </svg>
      <div className="min-w-0">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
          {t.meterTitle}
        </p>
        <p className="text-[17px] font-bold leading-tight text-foreground">{sentence}</p>
        <p className="mt-1 text-[13px] text-muted-foreground">{t.meterHint}</p>
      </div>
    </div>
  );
}

function PathItem({ item, next }: { item: AboutRoadmapItem; next: AboutRoadmapItem | undefined }) {
  const lang = useLang();
  const t = useT().about.roadmap;
  const done = item.status === "done";
  const active = item.status === "in_progress";
  // The line below a node is solid while the next item is done, dashed ahead.
  const solid = done && next?.status === "done";
  const period =
    item.targetDate && item.targetPrecision
      ? periodLabel(lang, item.targetDate, item.targetPrecision)
      : null;
  return (
    <li className="relative flex gap-4 pb-8">
      {/* The line down to the next node; after the last item it leads to the summit. */}
      <span
        aria-hidden
        className={cn(
          "absolute bottom-0 left-[17px] top-9 w-0.5",
          solid ? "bg-primary" : "border-l-2 border-dashed border-border",
        )}
      />
      <span
        className={cn(
          "relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2",
          done && "border-primary bg-primary text-primary-foreground",
          active && "border-primary bg-card text-primary",
          !done && !active && "border-border bg-card",
        )}
      >
        {done ? <Check className="h-4 w-4" /> : null}
        {active ? (
          <>
            <span className="h-3 w-3 rounded-full bg-primary" />
            <span
              aria-hidden
              className="absolute inset-0 rounded-full bg-primary/30 motion-safe:animate-ping"
            />
          </>
        ) : null}
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] font-semibold">
          <span
            className={cn(
              "rounded-full px-2 py-0.5",
              done && "bg-primary/10 text-primary",
              active && "bg-warning/15 text-foreground",
              !done && !active && "bg-muted text-muted-foreground",
            )}
          >
            {t.status[item.status]}
          </span>
          <span className="rounded-full bg-secondary px-2 py-0.5 text-foreground">
            {t.category[item.category]}
          </span>
          <span className="text-muted-foreground">
            {done && item.completedOn
              ? fill(t.doneOn, { date: monthLabel(lang, item.completedOn) })
              : period
                ? fill(t.due, { period })
                : null}
          </span>
        </div>
        <p className="mt-1.5 text-[17px] font-bold leading-snug text-foreground">{item.title}</p>
        {item.description ? (
          <p className="mt-1 text-[15px] text-muted-foreground">{item.description}</p>
        ) : null}
        {active && item.progress !== null ? (
          <div className="mt-3 max-w-xs">
            <div
              role="progressbar"
              aria-valuenow={item.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={fill(t.progress, { n: item.progress })}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${item.progress}%` }}
              />
            </div>
            <p className="mt-1 text-[12px] font-semibold text-muted-foreground">
              {fill(t.progress, { n: item.progress })}
            </p>
          </div>
        ) : null}
      </div>
    </li>
  );
}
