import { Check, ChevronDown, Flag } from "lucide-react";
import { useState } from "react";
import { Eyebrow } from "@/components/about/Eyebrow";
import { pluralWord, UNITS, useLang, useT } from "@/i18n";
import { monthLabel, periodLabel, type AboutPageData, type AboutRoadmapItem } from "@/lib/about";
import { cn } from "@/lib/utils";

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

type Filter = "done" | "all" | "ahead";

/**
 * «Маршрут»: the eyebrow, title and lead, the promise meter as a dark teal
 * card (from three counted promises on), a Done · All · Ahead filter with
 * counts, and the path up the mountain: cards with the date and a status
 * pill, done ones with a check on a solid line, the one in progress with a
 * pulsing node and a bar, planned ones hollow on a dashed line; the summit
 * closes the path. Items whose plans changed sit folded under the path with
 * their notes. A semantic ordered list; the pulse stops under reduced motion.
 */
export function Roadmap({ data }: { data: AboutPageData }) {
  const lang = useLang();
  const t = useT().about.roadmap;
  const r = data.roadmap;
  const [filter, setFilter] = useState<Filter>("all");
  const path = r.items.filter((i) => i.status !== "changed");
  const changed = r.items.filter((i) => i.status === "changed");
  const counts = {
    done: path.filter((i) => i.status === "done").length,
    all: 0,
    ahead: path.filter((i) => i.status !== "done").length,
  };
  const shown = path.filter((i) =>
    filter === "all" ? true : filter === "done" ? i.status === "done" : i.status !== "done",
  );
  const meter = r.promises && r.promises.total >= 3 ? r.promises : null;

  return (
    <section id="roadmap" className="scroll-mt-32">
      <div className="container-page section-y">
        <Eyebrow>{t.eyebrow}</Eyebrow>
        <h2 className="h2-display mt-2 text-foreground">{r.title ?? t.title}</h2>
        <p className="mt-3 max-w-2xl text-[16px] text-muted-foreground">{r.lead ?? t.lead}</p>

        {meter ? <PromiseMeter kept={meter.kept} total={meter.total} /> : null}

        {path.length > 0 ? (
          <>
            <div
              role="radiogroup"
              aria-label={t.filter.label}
              className="mt-6 grid grid-cols-3 rounded-[14px] bg-secondary p-1"
            >
              {(["done", "all", "ahead"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "h-11 rounded-[11px] px-3 text-[14px] font-semibold transition-colors duration-150",
                    filter === f
                      ? "bg-card text-foreground shadow-[var(--shadow-card)]"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.filter[f]}
                  {f !== "all" ? (
                    <span className="text-muted-foreground"> · {counts[f]}</span>
                  ) : null}
                </button>
              ))}
            </div>

            {shown.length === 0 ? (
              <p className="mt-6 text-[15px] text-muted-foreground">{t.empty}</p>
            ) : (
              <ol className="relative mt-6 flex flex-col">
                {shown.map((item, i) => (
                  <PathItem key={item.id} item={item} next={shown[i + 1]} />
                ))}
                <li className="relative flex gap-3 md:gap-4">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
                    <Flag className="h-4 w-4" />
                  </span>
                  <div className="pt-1">
                    <p className="text-[12px] font-bold uppercase tracking-wide text-muted-foreground">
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
    <div className="mt-6 flex items-center gap-4 rounded-[20px] bg-primary p-4 text-primary-foreground md:p-5">
      <span className="relative shrink-0" aria-hidden>
        <svg viewBox="0 0 64 64" width="76" height="76" className="-rotate-90">
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            className="opacity-25"
          />
          <circle
            cx="32"
            cy="32"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={c * (1 - share)}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[15px] font-bold tabular-nums">
          {kept}/{total}
        </span>
      </span>
      <div className="min-w-0">
        <p className="text-[17px] font-bold leading-tight">
          <span className="sr-only">{sentence}</span>
          <span aria-hidden>{t.meterTitle}</span>
        </p>
        <p className="mt-1 text-[13px] text-primary-foreground/80">{t.meterHint}</p>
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
  const date = done && item.completedOn ? monthLabel(lang, item.completedOn) : period;
  const status =
    active && item.progress !== null
      ? fill(t.inProgressWith, { status: t.status.in_progress, n: item.progress })
      : t.status[item.status];
  return (
    <li className="relative flex gap-3 pb-4 md:gap-4">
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
          "relative z-10 mt-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2",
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
      <div className="min-w-0 flex-1 rounded-[18px] border border-border bg-card p-4 shadow-[var(--shadow-card)]">
        <div className="flex items-start justify-between gap-3">
          <span className="text-[12px] font-bold uppercase tracking-wide text-muted-foreground">
            {date}
          </span>
          <span
            className={cn(
              "shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold",
              done && "bg-success/10 text-success",
              active && "bg-primary/10 text-primary",
              !done && !active && "bg-muted text-muted-foreground",
            )}
          >
            {status}
          </span>
        </div>
        <p className="mt-1.5 text-[17px] font-bold leading-snug text-foreground">{item.title}</p>
        {item.description ? (
          <p className="mt-1 text-[14px] leading-relaxed text-muted-foreground">
            {item.description}
          </p>
        ) : null}
        {active && item.progress !== null ? (
          <div
            role="progressbar"
            aria-valuenow={item.progress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={fill(t.progress, { n: item.progress })}
            className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{ width: `${item.progress}%` }}
            />
          </div>
        ) : null}
        <span className="mt-3 inline-flex rounded-full bg-secondary px-2.5 py-1 text-[12px] font-semibold text-foreground">
          {t.category[item.category]}
        </span>
      </div>
    </li>
  );
}
