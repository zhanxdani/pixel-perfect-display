import { ChevronDown, ChevronLeft, ChevronRight, ImageOff, Search } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import ru from "@/i18n/ru";
import type { AdminTourStatus, UserStatus } from "@/lib/admin";
import { cn } from "@/lib/utils";

/* Dense building blocks for the admin panel: same tokens as the site,
   smaller type and tighter spacing; tables on a computer, cards on a phone. */

export function AdminPageHeader({
  title,
  count,
  children,
}: {
  title: string;
  count?: number | undefined;
  children?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
      <h1 className="flex min-w-0 items-baseline gap-2 text-[24px] font-bold leading-tight text-foreground md:text-[26px] [overflow-wrap:anywhere]">
        {title}
        {count !== undefined ? (
          <span className="text-[16px] font-semibold tabular-nums text-muted-foreground">
            {count}
          </span>
        ) : null}
      </h1>
      {children}
    </div>
  );
}

const fieldClass =
  "h-11 w-full rounded-[10px] border border-input lg:h-10 bg-card text-[14px] text-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

/** Search input that reports its value after the user stops typing. */
export function SearchField({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  const [text, setText] = useState(value);
  const latest = useRef(onChange);
  latest.current = onChange;

  // Follow outside changes (e.g. "reset filters"), but keep what is being typed.
  useEffect(() => setText((current) => (current.trim() === value ? current : value)), [value]);

  useEffect(() => {
    if (text.trim() === value) return;
    const id = setTimeout(() => latest.current(text.trim()), 300);
    return () => clearTimeout(id);
  }, [text, value]);

  return (
    <label className={cn("relative block", className)}>
      <span className="sr-only">{placeholder}</span>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        className={cn(fieldClass, "pl-9 pr-3 placeholder:text-muted-foreground")}
      />
    </label>
  );
}

export function SelectField<V extends string>({
  label,
  value,
  onChange,
  options,
  allLabel,
  className,
}: {
  label: string;
  value: V | undefined;
  onChange: (value: V | undefined) => void;
  options: readonly { value: V; label: string }[];
  allLabel: string;
  className?: string;
}) {
  return (
    <label className={cn("relative block", className)}>
      <span className="sr-only">{label}</span>
      <select
        value={value ?? ""}
        onChange={(e) => onChange((e.target.value || undefined) as V | undefined)}
        className={cn(fieldClass, "appearance-none pl-3 pr-9", value ? "font-semibold" : "")}
      >
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
    </label>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center gap-2">{children}</div>;
}

/* ---------------- Table ---------------- */

export const table = {
  wrap: "relative overflow-x-auto rounded-[12px] border border-border bg-card shadow-[var(--shadow-card)]",
  // admin-table: on a phone each row becomes a card (styles.css, useTableCards).
  table: "admin-table w-full border-collapse text-left text-[14px]",
  th: "whitespace-nowrap border-b border-border bg-muted/60 px-3 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground",
  td: "border-b border-border px-3 py-2.5 align-middle",
  row: "transition-colors duration-150 last:[&>td]:border-b-0 hover:bg-muted/40",
};

/**
 * Tables as cards on a phone (styles.css, «.admin-cards»): each cell gets its
 * column's header as data-label, so a card reads «Статус: Активен». Watches
 * the panel's content and labels new rows as they arrive.
 */
export function useTableCards(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const label = () => {
      for (const tbl of Array.from(root.querySelectorAll<HTMLTableElement>("table.admin-table"))) {
        const head = tbl.tHead?.rows[0];
        if (!head) continue;
        const labels: string[] = [];
        for (const th of Array.from(head.cells)) {
          // A header that is only for screen readers (the actions' column) shows no label.
          const hidden = Array.from(th.querySelectorAll(".sr-only")).reduce(
            (n, el) => n + (el.textContent ?? "").length,
            0,
          );
          const text = (th.textContent ?? "").trim();
          const visible = text.length - hidden > 0 ? text : "";
          for (let k = 0; k < th.colSpan; k++) labels.push(visible);
        }
        for (const body of Array.from(tbl.tBodies)) {
          for (const row of Array.from(body.rows)) {
            let col = 0;
            for (const td of Array.from(row.cells)) {
              const value = td.colSpan > 1 ? "" : (labels[col] ?? "");
              if (td.getAttribute("data-label") !== value) td.setAttribute("data-label", value);
              col += td.colSpan;
            }
          }
        }
      }
    };
    label();
    const observer = new MutationObserver(label);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [ref]);
}

export function TableMessage({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-3 py-10 text-center text-[14px] text-muted-foreground">
        {children}
      </td>
    </tr>
  );
}

export function Pager({
  page,
  total,
  pageSize,
  rows,
  onPage,
}: {
  page: number;
  total: number;
  pageSize: number;
  rows: number;
  onPage: (page: number) => void;
}) {
  const from = (page - 1) * pageSize + 1;
  const to = from + rows - 1;
  const t = ru.admin.table;
  if (rows === 0 || (page === 1 && total <= pageSize)) return null;
  return (
    <div className="mt-3 flex items-center justify-end gap-2 text-[14px] text-muted-foreground">
      <span className="tabular-nums">
        {t.shown
          .replace("{from}", String(from))
          .replace("{to}", String(to))
          .replace("{total}", String(total))}
      </span>
      <button
        type="button"
        onClick={() => onPage(page - 1)}
        disabled={page <= 1}
        aria-label={t.prev}
        className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-border bg-card lg:h-10 lg:w-10 text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-40"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => onPage(page + 1)}
        disabled={to >= total}
        aria-label={t.next}
        className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-border bg-card lg:h-10 lg:w-10 text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-40"
      >
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

export function Thumb({ url }: { url: string | null }) {
  return (
    <span className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-muted text-muted-foreground">
      {url ? (
        <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <ImageOff className="h-4 w-4" />
      )}
    </span>
  );
}

/* ---------------- Badges ---------------- */

const badge =
  "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold";

const tourStatusStyles: Record<AdminTourStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  pending_review: "bg-warning/15 text-warning",
  published: "bg-success/12 text-success",
  rejected: "bg-destructive/10 text-destructive",
  hidden: "bg-muted text-muted-foreground",
  deleted: "bg-destructive/10 text-destructive",
};

export function TourStatusBadge({ status }: { status: AdminTourStatus }) {
  return (
    <span className={cn(badge, tourStatusStyles[status])}>
      {ru.admin.tourStatuses[status] ?? status}
    </span>
  );
}

export function UserStatusBadge({ status }: { status: UserStatus }) {
  return (
    <span
      className={cn(
        badge,
        status === "blocked" ? "bg-destructive/10 text-destructive" : "bg-success/12 text-success",
      )}
    >
      {ru.admin.userStatuses[status] ?? status}
    </span>
  );
}

export function Tag({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "muted" | "warning" | "destructive" | "success";
}) {
  return (
    <span
      className={cn(
        badge,
        tone === "warning"
          ? "bg-warning/15 text-warning"
          : tone === "destructive"
            ? "bg-destructive/10 text-destructive"
            : tone === "success"
              ? "bg-success/12 text-success"
              : "bg-muted text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

export function DateField({
  label,
  value,
  onChange,
  className,
  min,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  className?: string;
  /** The earliest date that can be picked (YYYY-MM-DD). */
  min?: string | undefined;
}) {
  return (
    <label className={cn("flex items-center gap-2 text-[14px] text-muted-foreground", className)}>
      <span className="whitespace-nowrap">{label}</span>
      <input
        type="date"
        value={value ?? ""}
        min={min}
        onChange={(e) => onChange(e.target.value || undefined)}
        className={cn(fieldClass, "w-[150px] px-3", value ? "font-semibold" : "")}
      />
    </label>
  );
}

/** Segmented tabs above a table. */
export function Tabs<V extends string>({
  value,
  onChange,
  items,
}: {
  value: V;
  onChange: (value: V) => void;
  items: readonly { value: V; label: string; count?: number | undefined }[];
}) {
  return (
    <div
      role="tablist"
      className="mb-4 inline-flex max-w-full overflow-x-auto rounded-[12px] border border-border bg-card p-1"
    >
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.value)}
            className={cn(
              "inline-flex h-11 shrink-0 items-center gap-2 rounded-[8px] px-3 lg:h-8 text-[14px] font-medium transition-colors duration-150",
              active
                ? "bg-secondary font-semibold text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.label}
            {item.count ? (
              <span className="text-[13px] tabular-nums opacity-80">{item.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export const dialogField =
  "w-full rounded-[10px] border border-input bg-card px-3 py-2 text-[15px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

export const dialogButton =
  "inline-flex h-11 items-center justify-center gap-2 rounded-[10px] px-4 text-[14px] lg:h-10 font-semibold transition-colors duration-150 disabled:opacity-60";

export const rowButton =
  "inline-flex h-11 min-w-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-2 lg:h-8 lg:min-w-0 text-[13px] font-semibold transition-colors duration-150 disabled:opacity-40";
