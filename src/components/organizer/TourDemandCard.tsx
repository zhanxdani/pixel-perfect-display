import { Search } from "lucide-react";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { useTourDemand, type TourDemandRow } from "@/lib/tourDemand";
import { plural } from "@/lib/tours";

const t = staffTexts.organizer.home.demand;
const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat("ru-RU", { month: "long" }).format(new Date(Date.UTC(2026, i, 15))),
);

/** «Бюджет до 15 000 сом · 2–3 дня · Лошади · июль». */
function describe(r: TourDemandRow): string {
  return [
    r.category_name ?? t.anyKind,
    r.duration ? ru.catalog.durationChips[r.duration] : null,
    r.price_max ? t.upTo.replace("{price}", r.price_max.toLocaleString("ru-RU")) : null,
    r.format ? t.formats[r.format] : null,
    r.month ? MONTHS[r.month - 1] : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * «Что ищут туристы» (docs/kochkor-helper.md, «Запрос, если тура нет»): what
 * travellers asked the ram for and did not find, the last 60 days. Nothing
 * until there is at least one request.
 */
export function TourDemandCard({ limit = 5 }: { limit?: number }) {
  const demand = useTourDemand(60);
  const rows = demand.data ?? [];
  if (!rows.length) return null;
  return (
    <section
      className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
      data-testid="tour-demand"
    >
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-secondary text-primary">
          <Search className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h2 className="text-[18px] font-bold text-foreground">{t.title}</h2>
          <p className="text-[14px] text-muted-foreground">{t.text}</p>
        </div>
      </div>
      <ul className="mt-4 divide-y divide-border">
        {rows.slice(0, limit).map((r) => (
          <li
            key={[r.category_id, r.duration, r.price_max, r.format, r.month].join("|")}
            className="flex items-center justify-between gap-4 py-2.5 text-[15px]"
          >
            <span className="min-w-0 text-foreground">{describe(r)}</span>
            <span className="shrink-0 font-semibold tabular-nums text-primary">
              {r.requests} {plural(r.requests, "запрос", "запроса", "запросов")}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
