import { createFileRoute } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Minus } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { AdminPageHeader, table, TableMessage } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { TrendChart, type TrendPoint } from "@/components/charts/TrendChart";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import {
  change,
  FUNNEL_WEEKS,
  funnelPeriods,
  per100,
  useAdminFunnel,
  type FunnelGroup,
  type FunnelRow,
  type FunnelWeeks,
} from "@/lib/funnel";
import { staffHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.funnel;

export const Route = createFileRoute("/admin/funnel")({
  head: staffHead((s) => `${s.admin.funnel.title} — Tourricon`),
  component: FunnelPage,
});

const num = new Intl.NumberFormat("ru-RU");
const dec = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0, signDisplay: "always" });
const dayMonth = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});
const dayMonthShort = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const fullDate = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const longDate = (day: string) => fullDate.format(asDate(day)).replace(/\s?г\.$/, "");

/** «3,5 ч», under an hour «40 мин». */
function hoursText(h: number | null): string {
  if (h === null) return t.kpi.none;
  if (h < 1) return fill(t.kpi.minutes, { n: Math.round(h * 60) });
  return fill(t.kpi.hours, { n: dec.format(h) });
}

const GROUPS: readonly FunnelGroup[] = ["week", "category", "organizer", "region"];

/**
 * /admin/funnel (docs/funnel.md): five numbers of the period against the one
 * before, the weeks on two charts and a table by the chosen grouping.
 * Admins only (src/lib/staff.ts; the database checks it too).
 */
function FunnelPage() {
  const [weeks, setWeeks] = useState<FunnelWeeks>(12);
  const [group, setGroup] = useState<FunnelGroup>("week");
  const periods = useMemo(() => funnelPeriods(weeks), [weeks]);

  const total = useAdminFunnel(periods.current, "total");
  const before = useAdminFunnel(periods.previous, "total");
  const byWeek = useAdminFunnel(periods.current, "week");
  const byGroup = useAdminFunnel(periods.current, group);

  const queries = [total, before, byWeek];
  const failed = queries.find((q) => q.isError);

  return (
    <div>
      <AdminPageHeader title={t.title} />
      <p className="mb-5 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>

      <div className="mb-2 flex flex-wrap items-start gap-x-4">
        <div aria-label={t.period} role="group" className="min-w-0 max-w-full">
          <SegmentedTabs
            value={String(weeks)}
            onChange={(v) => setWeeks(Number(v) as FunnelWeeks)}
            items={FUNNEL_WEEKS.map((w) => ({ value: String(w), label: fill(t.weeks, { n: w }) }))}
          />
        </div>
        <div aria-label={t.group} role="group" className="min-w-0 max-w-full">
          <SegmentedTabs
            value={group}
            onChange={setGroup}
            items={GROUPS.map((g) => ({ value: g, label: t.groups[g] }))}
          />
        </div>
      </div>
      <p className="mb-5 text-[13px] text-muted-foreground" data-testid="funnel-period">
        {fill(t.range, { from: longDate(periods.current.from), to: longDate(periods.current.to) })}
        {" · "}
        {fill(t.compared, {
          from: longDate(periods.previous.from),
          to: longDate(periods.previous.to),
        })}
      </p>

      {failed ? (
        <ErrorBlock onRetry={() => queries.forEach((q) => void q.refetch())} />
      ) : (
        <div className="flex flex-col gap-8">
          <Kpis now={total.data?.[0]} before={before.data?.[0]} weeks={weeks} />
          <WeekCharts rows={byWeek.data} />
          <section aria-labelledby="funnel-table">
            <h2 id="funnel-table" className="mb-3 text-[18px] font-bold text-foreground">
              {t.groups[group]}
            </h2>
            {byGroup.isPending ? (
              <TableSkeleton cols={8} />
            ) : byGroup.isError || !byGroup.data ? (
              <ErrorBlock onRetry={() => void byGroup.refetch()} />
            ) : (
              <FunnelTable key={group} group={group} rows={byGroup.data} />
            )}
          </section>
          <p className="max-w-3xl text-[13px] text-muted-foreground">{t.notes}</p>
        </div>
      )}
    </div>
  );
}

/* ---------------- the five numbers ---------------- */

function Kpis({
  now,
  before,
  weeks,
}: {
  now: FunnelRow | undefined;
  before: FunnelRow | undefined;
  weeks: number;
}) {
  if (!now || !before) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-busy="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-[132px] animate-pulse rounded-[12px] bg-muted" />
        ))}
      </div>
    );
  }
  const note = (text: string, part: number, whole: number) => {
    const v = per100(part, whole);
    return v === null ? null : fill(text, { n: dec.format(v) });
  };
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="funnel-kpis" key={weeks}>
      <Kpi
        id="views"
        label={t.kpi.views}
        value={num.format(now.views)}
        note={t.kpi.viewsNote}
        delta={<Delta now={now.views} before={before.views} />}
      />
      <Kpi
        id="bookings"
        label={t.kpi.bookings}
        value={num.format(now.bookings)}
        note={note(t.kpi.bookingsNote, now.bookings, now.views)}
        delta={<Delta now={now.bookings} before={before.bookings} />}
      />
      <Kpi
        id="accepted"
        label={t.kpi.accepted}
        value={num.format(now.accepted)}
        note={note(t.kpi.acceptedNote, now.accepted, now.bookings)}
        delta={<Delta now={now.accepted} before={before.accepted} />}
      />
      <Kpi
        id="completed"
        label={t.kpi.completed}
        value={num.format(now.completed)}
        note={note(t.kpi.completedNote, now.completed, now.accepted)}
        delta={<Delta now={now.completed} before={before.completed} />}
      />
      <Kpi
        id="response"
        label={t.kpi.response}
        value={hoursText(now.response_hours)}
        note={
          now.answered > 0
            ? fill(t.kpi.responseNote, {
                n: num.format(now.answered),
                total: num.format(now.bookings),
              })
            : t.kpi.noAnswers
        }
        delta={<ResponseDelta now={now.response_hours} before={before.response_hours} />}
      />
    </div>
  );
}

function Kpi({
  id,
  label,
  value,
  note,
  delta,
}: {
  id: string;
  label: string;
  value: string;
  note: string | null;
  delta: ReactNode;
}) {
  return (
    <div
      className="flex flex-col gap-1 rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
      data-testid={`funnel-kpi-${id}`}
    >
      <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
      <span className="text-[26px] font-bold leading-tight tabular-nums text-foreground" data-value>
        {value}
      </span>
      {note ? <span className="text-[12px] text-muted-foreground">{note}</span> : null}
      <span className="mt-auto pt-1">{delta}</span>
    </div>
  );
}

const deltaClass = "inline-flex items-center gap-1 text-[12px] font-semibold tabular-nums";

/** Up is good for counts: green ↑, red ↓, with the words for screen readers. */
function Delta({ now, before }: { now: number; before: number }) {
  const c = change(now, before);
  if (c === null) {
    return <span className="text-[12px] text-muted-foreground">{t.kpi.noBefore}</span>;
  }
  const text = `${pct.format(c)}%`;
  if (Math.round(c) === 0) {
    return (
      <span className={cn(deltaClass, "text-muted-foreground")} title={t.kpi.same}>
        <Minus className="h-3.5 w-3.5" aria-hidden="true" />
        <span className="sr-only">{t.kpi.same}</span>
        <span aria-hidden="true">{text}</span>
      </span>
    );
  }
  const up = c > 0;
  const label = fill(up ? t.kpi.up : t.kpi.down, { n: text });
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className={cn(deltaClass, up ? "text-success" : "text-destructive")} title={label}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">{text}</span>
    </span>
  );
}

/** For the answer time less is better: faster is green. */
function ResponseDelta({ now, before }: { now: number | null; before: number | null }) {
  if (now === null || before === null || before === 0) {
    return <span className="text-[12px] text-muted-foreground">{t.kpi.noBefore}</span>;
  }
  const diff = now - before;
  if (Math.abs(diff) < 0.05) {
    return <span className={cn(deltaClass, "text-muted-foreground")}>{t.kpi.same}</span>;
  }
  const faster = diff < 0;
  const text = hoursText(Math.abs(diff));
  const label = fill(faster ? t.kpi.faster : t.kpi.slower, { n: text });
  const Icon = faster ? ArrowDown : ArrowUp;
  return (
    <span className={cn(deltaClass, faster ? "text-success" : "text-destructive")} title={label}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">
        {faster ? "−" : "+"}
        {text}
      </span>
    </span>
  );
}

/* ---------------- weeks ---------------- */

type TrafficKey = "views" | "clicks" | "whatsapp";
type BookingKey = "bookings" | "accepted" | "completed";

function WeekCharts({ rows }: { rows: FunnelRow[] | undefined }) {
  if (!rows) {
    return (
      <div className="grid gap-4 md:grid-cols-2" aria-busy="true">
        <div className="h-[290px] animate-pulse rounded-[12px] bg-muted" />
        <div className="h-[290px] animate-pulse rounded-[12px] bg-muted" />
      </div>
    );
  }
  const point = (r: FunnelRow) => ({
    x: dayMonthShort.format(asDate(r.group_key)).replace(".", ""),
    tip: fill(t.charts.weekOf, { date: dayMonth.format(asDate(r.group_key)) }),
  });
  const traffic: TrendPoint<TrafficKey>[] = rows.map((r) => ({
    ...point(r),
    views: r.views,
    clicks: r.clicks,
    whatsapp: r.whatsapp,
  }));
  const bookings: TrendPoint<BookingKey>[] = rows.map((r) => ({
    ...point(r),
    bookings: r.bookings,
    accepted: r.accepted,
    completed: r.completed,
  }));
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <TrendChart
        title={t.charts.traffic}
        testId="funnel-chart-traffic"
        data={traffic}
        series={[
          { key: "views", label: t.table.views },
          { key: "clicks", label: t.table.clicks },
          { key: "whatsapp", label: t.table.whatsapp },
        ]}
      />
      <TrendChart
        title={t.charts.bookings}
        testId="funnel-chart-bookings"
        data={bookings}
        series={[
          { key: "bookings", label: t.table.bookings },
          { key: "accepted", label: t.kpi.accepted },
          { key: "completed", label: t.table.completed },
        ]}
      />
    </div>
  );
}

/* ---------------- the table ---------------- */

type SortKey =
  | "group"
  | "views"
  | "clicks"
  | "whatsapp"
  | "bookings"
  | "bookingsPer100"
  | "accepted"
  | "acceptedPer100"
  | "completed"
  | "rejected"
  | "cancelled"
  | "response";

const COLUMNS: readonly { key: Exclude<SortKey, "group">; label: string }[] = [
  { key: "views", label: t.table.views },
  { key: "clicks", label: t.table.clicks },
  { key: "whatsapp", label: t.table.whatsapp },
  { key: "bookings", label: t.table.bookings },
  { key: "bookingsPer100", label: t.table.bookingsPer100 },
  { key: "accepted", label: t.table.accepted },
  { key: "acceptedPer100", label: t.table.acceptedPer100 },
  { key: "completed", label: t.table.completed },
  { key: "rejected", label: t.table.rejected },
  { key: "cancelled", label: t.table.cancelled },
  { key: "response", label: t.table.response },
];

/** The number a column sorts by; null sorts last. */
function sortValue(r: FunnelRow, key: SortKey): number | string | null {
  switch (key) {
    case "group":
      return r.group_key === "none" || r.group_key === "multi"
        ? `я${r.group_label}`
        : r.group_label;
    case "bookingsPer100":
      return per100(r.bookings, r.views);
    case "acceptedPer100":
      return per100(r.accepted, r.bookings);
    case "response":
      return r.response_hours;
    default:
      return r[key];
  }
}

function cell(r: FunnelRow, key: Exclude<SortKey, "group">): string {
  const v = sortValue(r, key);
  if (key === "response") return hoursText(r.response_hours);
  if (v === null) return t.kpi.none;
  if (key === "bookingsPer100" || key === "acceptedPer100") return dec.format(v as number);
  return num.format(v as number);
}

function FunnelTable({ group, rows }: { group: FunnelGroup; rows: FunnelRow[] }) {
  // Weeks read from the newest; the other groups from the most bookings.
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>(
    group === "week" ? { key: "group", desc: true } : { key: "bookings", desc: true },
  );
  const sorted = useMemo(() => {
    const out = [...rows];
    out.sort((a, b) => {
      const va = sortValue(a, sort.key);
      const vb = sortValue(b, sort.key);
      if (va === vb) return a.group_label.localeCompare(b.group_label, "ru");
      if (va === null) return 1;
      if (vb === null) return -1;
      const d =
        typeof va === "string" && typeof vb === "string"
          ? va.localeCompare(vb, "ru")
          : (va as number) - (vb as number);
      return sort.desc ? -d : d;
    });
    return out;
  }, [rows, sort]);

  const label = (r: FunnelRow) =>
    group === "week"
      ? fill(t.charts.weekOf, { date: dayMonth.format(asDate(r.group_key)) })
      : r.group_label;

  const header = (key: SortKey, text: string, right: boolean) => {
    const active = sort.key === key;
    const Icon = active && !sort.desc ? ChevronUp : ChevronDown;
    return (
      <th
        key={key}
        className={cn(table.th, right && "text-right")}
        aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}
      >
        <button
          type="button"
          onClick={() =>
            setSort((s) =>
              s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "group" },
            )
          }
          className={cn(
            "inline-flex items-center gap-1 uppercase hover:text-foreground",
            active && "text-foreground",
          )}
          title={fill(t.table.sortBy, { column: text })}
        >
          {text}
          <Icon className={cn("h-3.5 w-3.5", !active && "opacity-30")} aria-hidden="true" />
        </button>
      </th>
    );
  };

  const empty = rows.every((r) => r.views === 0 && r.bookings === 0);
  return (
    <div className={table.wrap}>
      <table className={table.table} data-testid="funnel-table">
        <thead>
          <tr>
            {header("group", t.table.group[group], false)}
            {COLUMNS.map((c) => header(c.key, c.label, true))}
          </tr>
        </thead>
        <tbody>
          {empty ? (
            <TableMessage colSpan={COLUMNS.length + 1}>{t.table.empty}</TableMessage>
          ) : (
            sorted.map((r) => (
              <tr key={r.group_key} className={table.row} data-testid="funnel-row">
                <td className={cn(table.td, "max-w-[260px] font-medium text-foreground")}>
                  {label(r)}
                </td>
                {COLUMNS.map((c) => (
                  <td key={c.key} className={cn(table.td, "text-right tabular-nums")}>
                    {cell(r, c.key)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
